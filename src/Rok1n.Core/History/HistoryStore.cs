using Microsoft.Data.Sqlite;
using Rok1n.Core.Models;

namespace Rok1n.Core.History;

public sealed record SeriesPoint(long T, double Avg, double Min, double Max);
public sealed record Series(string Metric, string Label, string Unit, int ResolutionSeconds, IReadOnlyList<SeriesPoint> Points, double? Min, double? Max, double? Avg);
/// <summary>RecordedSeconds/MeasuredSeconds = tatsächlich aufgezeichnete Zeit (null bei Altdaten ohne Zeiterfassung).</summary>
public sealed record EnergyBucket(long T, double MeasuredWh, double EstimatedWh, double GamingWh, double? RecordedSeconds = null, double? MeasuredSeconds = null);
public sealed record SessionRecord(long Id, string Game, string? Executable, long Start, long? End, string Detection,
    double? AvgFps, double? Low1, double? AvgCpuLoad, double? AvgGpuLoad, double? MaxCpuTemp, double? MaxGpuTemp,
    double? AvgPowerW, double? EnergyWh, int Samples)
{
    public double? Low01 { get; init; }
    public long? Frames { get; init; }
}
public sealed record EventRecord(long T, string Kind, string Metric, double Value, string Detail);

/// <summary>
/// Lokale Historie in SQLite mit dreistufiger Aggregation:
///   s5    – 5-Sekunden-Buckets   (Standard: 48 h)
///   s60   – 1-Minuten-Buckets    (Standard: 35 Tage)
///   s3600 – 1-Stunden-Buckets    (Standard: ~2 Jahre)
/// Jeder Bucket speichert Summe, Anzahl, Min und Max, damit Teil-Buckets verlustfrei zusammengeführt werden können.
/// Bei ~28 Kennzahlen ergibt das grob 60 MB für 48 h Feindaten und wenige MB für Minuten/Stunden.
/// </summary>
public sealed class HistoryStore : IDisposable
{
    private static readonly int[] Tiers = [5, 60, 3600];
    private readonly SqliteConnection _db;
    private readonly Dictionary<string, int> _metricIds = new();
    private readonly Dictionary<(int tier, string metric), Acc> _acc = new();
    private readonly List<(int tier, int metric, long t, Acc a)> _pending = new();
    private readonly object _lock = new();
    private readonly HistorySettings _settings;
    private DateTimeOffset _lastFlush = DateTimeOffset.UtcNow;
    private DateTimeOffset _lastPrune = DateTimeOffset.MinValue;

    // Energie wird stündlich integriert.
    private long _energyHour = -1; private double _eMeasured, _eEstimated, _eGaming, _eRecS, _eMeasS;

    private sealed class Acc
    {
        public long T; public double Sum, Min = double.MaxValue, Max = double.MinValue; public int N;
        public void Add(double v) { Sum += v; N++; if (v < Min) Min = v; if (v > Max) Max = v; }
    }

    public string Path { get; }

    public HistoryStore(string path, HistorySettings settings)
    {
        Path = path; _settings = settings;
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(System.IO.Path.GetFullPath(path))!);
        try { _db = OpenAndCreate(path); }
        catch (SqliteException ex) when (ex.SqliteErrorCode is 11 or 26) // SQLITE_CORRUPT / SQLITE_NOTADB
        {
            // Beschädigte Datei (z. B. nach Stromausfall) beiseitelegen statt den Start zu verhindern.
            SqliteConnection.ClearAllPools();
            var bak = $"{path}.beschaedigt-{DateTime.Now:yyyyMMdd-HHmmss}";
            foreach (var ext in new[] { "", "-wal", "-shm" }) if (File.Exists(path + ext)) File.Move(path + ext, bak + ext);
            Util.Log.Warn($"Verlaufsdatenbank war beschädigt ({ex.Message}) – gesichert als {System.IO.Path.GetFileName(bak)}, neue Datenbank angelegt");
            RecoveredFrom = bak;
            _db = OpenAndCreate(path);
        }
        // Migrationen (idempotent)
        AddColumn("session", "low01", "REAL");
        AddColumn("session", "frames", "INTEGER");
        AddColumn("energy", "recorded_s", "REAL");
        AddColumn("energy", "measured_s", "REAL");
        // Sessions, die durch Absturz/Abschaltung offen blieben, abschließen (Ende ≈ Start + aufgezeichnete Sekunden).
        Exec("UPDATE session SET end = start + max(samples, 1), detection = detection || ' (unterbrochen)' WHERE end IS NULL;");
        using var cmd = _db.CreateCommand();
        cmd.CommandText = "SELECT id, key FROM metric";
        using var r = cmd.ExecuteReader();
        while (r.Read()) _metricIds[r.GetString(1)] = r.GetInt32(0);
    }


    /// <summary>Gesetzt, wenn beim Start eine beschädigte Datenbank beiseitegelegt wurde.</summary>
    public string? RecoveredFrom { get; }

    private static SqliteConnection OpenAndCreate(string path)
    {
        var db = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString());
        db.Open();
        try
        {
            Exec(db, "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY;");
            Exec(db, """
                CREATE TABLE IF NOT EXISTS metric(id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE);
                CREATE TABLE IF NOT EXISTS s5(m INTEGER NOT NULL, t INTEGER NOT NULL, sum REAL, n INTEGER, mn REAL, mx REAL, PRIMARY KEY(m,t)) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS s60(m INTEGER NOT NULL, t INTEGER NOT NULL, sum REAL, n INTEGER, mn REAL, mx REAL, PRIMARY KEY(m,t)) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS s3600(m INTEGER NOT NULL, t INTEGER NOT NULL, sum REAL, n INTEGER, mn REAL, mx REAL, PRIMARY KEY(m,t)) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS energy(t INTEGER PRIMARY KEY, measured_wh REAL NOT NULL, estimated_wh REAL NOT NULL, gaming_wh REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS session(id INTEGER PRIMARY KEY AUTOINCREMENT, game TEXT NOT NULL, exe TEXT, start INTEGER NOT NULL, end INTEGER,
                    detection TEXT, avg_fps REAL, low1 REAL, avg_cpu_load REAL, avg_gpu_load REAL, max_cpu_temp REAL, max_gpu_temp REAL,
                    avg_power REAL, energy_wh REAL, samples INTEGER NOT NULL DEFAULT 0);
                CREATE TABLE IF NOT EXISTS event(t INTEGER NOT NULL, kind TEXT NOT NULL, metric TEXT NOT NULL, value REAL, detail TEXT);
                CREATE INDEX IF NOT EXISTS ix_event_t ON event(t);
                CREATE INDEX IF NOT EXISTS ix_session_start ON session(start);
                """);
            using var c = db.CreateCommand(); c.CommandText = "SELECT count(*) FROM metric"; c.ExecuteScalar();
            return db;
        }
        catch { db.Dispose(); throw; }
    }

    private static void Exec(SqliteConnection db, string sql) { using var c = db.CreateCommand(); c.CommandText = sql; c.ExecuteNonQuery(); }

    private void Exec(string sql) { using var c = _db.CreateCommand(); c.CommandText = sql; c.ExecuteNonQuery(); }

    private void AddColumn(string table, string column, string type)
    {
        using var c = _db.CreateCommand();
        c.CommandText = $"SELECT count(*) FROM pragma_table_info('{table}') WHERE name = '{column}'";
        if (Convert.ToInt64(c.ExecuteScalar()) == 0) Exec($"ALTER TABLE {table} ADD COLUMN {column} {type}");
    }

    private int MetricId(string key)
    {
        if (_metricIds.TryGetValue(key, out var id)) return id;
        using var c = _db.CreateCommand();
        c.CommandText = "INSERT INTO metric(key) VALUES($k) ON CONFLICT(key) DO UPDATE SET key=key RETURNING id";
        c.Parameters.AddWithValue("$k", key);
        id = Convert.ToInt32(c.ExecuteScalar());
        return _metricIds[key] = id;
    }

    public void Record(DateTimeOffset ts, IReadOnlyDictionary<string, double> values)
    {
        if (!_settings.Enabled) return;
        var unix = ts.ToUnixTimeSeconds();
        lock (_lock)
        {
            foreach (var (k, v) in values)
            {
                foreach (var tier in Tiers)
                {
                    var bucket = unix - unix % tier;
                    if (!_acc.TryGetValue((tier, k), out var a) || a.T != bucket)
                    {
                        if (a is not null && a.N > 0) _pending.Add((tier, MetricId(k), a.T, a));
                        _acc[(tier, k)] = a = new Acc { T = bucket };
                    }
                    a.Add(v);
                }
            }
        }
        if ((ts - _lastFlush).TotalSeconds >= 30) Flush(false);
    }

    /// <summary>Integriert Leistung (W) über dt Sekunden in Wh. Lücken > 15 s werden nicht interpoliert.</summary>
    public void RecordEnergy(DateTimeOffset ts, double dtSeconds, double? measuredW, double? estimatedW, bool gaming)
    {
        if (!_settings.Enabled || dtSeconds <= 0 || dtSeconds > 15) return;
        lock (_lock)
        {
            var hour = ts.ToUnixTimeSeconds() / 3600 * 3600;
            if (_energyHour != hour) { FlushEnergy(); _energyHour = hour; }
            // Unbekannt ≠ 0: Ohne Schätzwert zählt das Intervall nicht als aufgezeichnet.
            if (estimatedW is { } ew)
            {
                var est = ew * dtSeconds / 3600.0;
                _eEstimated += est; _eRecS += dtSeconds;
                if (gaming) _eGaming += est;
            }
            if (measuredW is { } mw) { _eMeasured += mw * dtSeconds / 3600.0; _eMeasS += dtSeconds; }
        }
    }

    private void FlushEnergy()
    {
        if (_energyHour < 0 || (_eRecS == 0 && _eMeasS == 0)) { _eMeasured = _eEstimated = _eGaming = _eRecS = _eMeasS = 0; return; }
        using var c = _db.CreateCommand();
        c.CommandText = """
            INSERT INTO energy(t, measured_wh, estimated_wh, gaming_wh, recorded_s, measured_s) VALUES($t,$m,$e,$g,$rs,$ms)
            ON CONFLICT(t) DO UPDATE SET measured_wh=measured_wh+$m, estimated_wh=estimated_wh+$e, gaming_wh=gaming_wh+$g,
                recorded_s=coalesce(recorded_s,0)+$rs, measured_s=coalesce(measured_s,0)+$ms
            """;
        c.Parameters.AddWithValue("$t", _energyHour); c.Parameters.AddWithValue("$m", _eMeasured);
        c.Parameters.AddWithValue("$e", _eEstimated); c.Parameters.AddWithValue("$g", _eGaming);
        c.Parameters.AddWithValue("$rs", _eRecS); c.Parameters.AddWithValue("$ms", _eMeasS);
        c.ExecuteNonQuery();
        _eMeasured = _eEstimated = _eGaming = _eRecS = _eMeasS = 0;
    }

    /// <summary>Schreibt abgeschlossene Buckets. Bei final=true auch die offenen (z. B. beim Beenden).</summary>
    public void Flush(bool final)
    {
        lock (_lock)
        {
            _lastFlush = DateTimeOffset.UtcNow;
            if (final)
            {
                foreach (var ((tier, k), a) in _acc) if (a.N > 0) _pending.Add((tier, MetricId(k), a.T, a));
                _acc.Clear();
            }
            using var tx = _db.BeginTransaction();
            foreach (var group in _pending.GroupBy(p => p.tier))
            {
                using var c = _db.CreateCommand();
                c.Transaction = tx;
                c.CommandText = $"""
                    INSERT INTO s{group.Key}(m,t,sum,n,mn,mx) VALUES($m,$t,$s,$n,$mn,$mx)
                    ON CONFLICT(m,t) DO UPDATE SET sum=sum+excluded.sum, n=n+excluded.n, mn=min(mn,excluded.mn), mx=max(mx,excluded.mx)
                    """;
                var pm = c.Parameters.Add("$m", SqliteType.Integer); var pt = c.Parameters.Add("$t", SqliteType.Integer);
                var ps = c.Parameters.Add("$s", SqliteType.Real); var pn = c.Parameters.Add("$n", SqliteType.Integer);
                var pmn = c.Parameters.Add("$mn", SqliteType.Real); var pmx = c.Parameters.Add("$mx", SqliteType.Real);
                c.Prepare();
                foreach (var p in group)
                {
                    pm.Value = p.metric; pt.Value = p.t; ps.Value = p.a.Sum; pn.Value = p.a.N; pmn.Value = p.a.Min; pmx.Value = p.a.Max;
                    c.ExecuteNonQuery();
                }
            }
            if (final) FlushEnergy();
            tx.Commit();
            _pending.Clear();
        }
        if (final || DateTimeOffset.UtcNow - _lastPrune > TimeSpan.FromHours(1)) Prune();
    }

    public void Prune()
    {
        _lastPrune = DateTimeOffset.UtcNow;
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        lock (_lock)
        {
            Exec($"DELETE FROM s5 WHERE t < {now - _settings.FineRetentionHours * 3600L};");
            Exec($"DELETE FROM s60 WHERE t < {now - _settings.MinuteRetentionDays * 86400L};");
            Exec($"DELETE FROM s3600 WHERE t < {now - _settings.HourRetentionDays * 86400L};");
            Exec($"DELETE FROM event WHERE t < {now - _settings.HourRetentionDays * 86400L};");
        }
    }

    public static int ChooseResolution(long fromUnix, long toUnix, int maxPoints)
    {
        var span = Math.Max(1, toUnix - fromUnix);
        if (span <= 6 * 3600 && span / 5 <= maxPoints * 4) return 5;
        if (span <= 8 * 86400) return 60;
        return 3600;
    }

    public Series Query(string metric, DateTimeOffset from, DateTimeOffset to, int maxPoints = 600)
    {
        var f = from.ToUnixTimeSeconds(); var t = to.ToUnixTimeSeconds();
        var tier = ChooseResolution(f, t, maxPoints);
        // Feinste Stufe kann durch Retention leer sein → auf gröbere ausweichen.
        if (tier == 5 && f < DateTimeOffset.UtcNow.ToUnixTimeSeconds() - _settings.FineRetentionHours * 3600L) tier = 60;
        var bucket = Math.Max(tier, (int)Math.Ceiling((t - f) / (double)maxPoints / tier) * tier);
        var label = MetricExtractor.Catalog.TryGetValue(metric, out var meta) ? meta : (metric, "");
        lock (_lock)
        {
            Flush(false);
            if (!_metricIds.TryGetValue(metric, out var mid)) return new Series(metric, label.Item1, label.Item2, bucket, [], null, null, null);
            using var c = _db.CreateCommand();
            c.CommandText = $"""
                SELECT (t / {bucket}) * {bucket} AS b, SUM(sum)/SUM(n), MIN(mn), MAX(mx)
                FROM s{tier} WHERE m=$m AND t >= $f AND t <= $t GROUP BY b ORDER BY b
                """;
            c.Parameters.AddWithValue("$m", mid); c.Parameters.AddWithValue("$f", f); c.Parameters.AddWithValue("$t", t);
            var pts = new List<SeriesPoint>();
            using (var r = c.ExecuteReader())
                while (r.Read()) pts.Add(new SeriesPoint(r.GetInt64(0), r.GetDouble(1), r.GetDouble(2), r.GetDouble(3)));
            using var s = _db.CreateCommand();
            s.CommandText = $"SELECT MIN(mn), MAX(mx), SUM(sum)/SUM(n) FROM s{tier} WHERE m=$m AND t >= $f AND t <= $t";
            s.Parameters.AddWithValue("$m", mid); s.Parameters.AddWithValue("$f", f); s.Parameters.AddWithValue("$t", t);
            using var sr = s.ExecuteReader(); sr.Read();
            double? N(int i) => sr.IsDBNull(i) ? null : sr.GetDouble(i);
            return new Series(metric, label.Item1, label.Item2, bucket, pts, N(0), N(1), N(2));
        }
    }

    public IReadOnlyList<EnergyBucket> QueryEnergy(DateTimeOffset from, DateTimeOffset to, int bucketSeconds)
    {
        lock (_lock)
        {
            FlushEnergyPeek(out var pending);
            using var c = _db.CreateCommand();
            c.CommandText = $"""
                SELECT (t / {bucketSeconds}) * {bucketSeconds} AS b, SUM(measured_wh), SUM(estimated_wh), SUM(gaming_wh), SUM(recorded_s), SUM(measured_s)
                FROM energy WHERE t >= $f AND t <= $t GROUP BY b ORDER BY b
                """;
            c.Parameters.AddWithValue("$f", from.ToUnixTimeSeconds()); c.Parameters.AddWithValue("$t", to.ToUnixTimeSeconds());
            var list = new List<EnergyBucket>();
            using var r = c.ExecuteReader();
            while (r.Read()) list.Add(new EnergyBucket(r.GetInt64(0), r.GetDouble(1), r.GetDouble(2), r.GetDouble(3),
                r.IsDBNull(4) ? null : r.GetDouble(4), r.IsDBNull(5) ? null : r.GetDouble(5)));
            // laufende Stunde ergänzen
            if (pending is { } p && p.T >= from.ToUnixTimeSeconds() && p.T <= to.ToUnixTimeSeconds())
            {
                var b = p.T / bucketSeconds * bucketSeconds;
                var i = list.FindIndex(x => x.T == b);
                if (i >= 0) list[i] = list[i] with { MeasuredWh = list[i].MeasuredWh + p.MeasuredWh, EstimatedWh = list[i].EstimatedWh + p.EstimatedWh, GamingWh = list[i].GamingWh + p.GamingWh,
                    RecordedSeconds = (list[i].RecordedSeconds ?? 0) + p.RecordedSeconds, MeasuredSeconds = (list[i].MeasuredSeconds ?? 0) + p.MeasuredSeconds };
                else list.Add(p with { T = b });
            }
            return list;
        }
    }

    private void FlushEnergyPeek(out EnergyBucket? pending) =>
        pending = _energyHour >= 0 && (_eRecS > 0 || _eMeasS > 0) ? new EnergyBucket(_energyHour, _eMeasured, _eEstimated, _eGaming, _eRecS, _eMeasS) : null;

    public long StartSession(string game, string? exe, DateTimeOffset start, string detection)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "INSERT INTO session(game, exe, start, detection) VALUES($g,$e,$s,$d) RETURNING id";
            c.Parameters.AddWithValue("$g", game); c.Parameters.AddWithValue("$e", (object?)exe ?? DBNull.Value);
            c.Parameters.AddWithValue("$s", start.ToUnixTimeSeconds()); c.Parameters.AddWithValue("$d", detection);
            return Convert.ToInt64(c.ExecuteScalar());
        }
    }

    public void UpdateSession(SessionRecord s)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = """
                UPDATE session SET end=$end, avg_fps=$fps, low1=$low, avg_cpu_load=$cl, avg_gpu_load=$gl, max_cpu_temp=$ct,
                max_gpu_temp=$gt, avg_power=$p, energy_wh=$e, samples=$n, low01=$l01, frames=$fr WHERE id=$id
                """;
            c.Parameters.AddWithValue("$id", s.Id);
            c.Parameters.AddWithValue("$end", (object?)s.End ?? DBNull.Value);
            c.Parameters.AddWithValue("$fps", (object?)s.AvgFps ?? DBNull.Value);
            c.Parameters.AddWithValue("$low", (object?)s.Low1 ?? DBNull.Value);
            c.Parameters.AddWithValue("$cl", (object?)s.AvgCpuLoad ?? DBNull.Value);
            c.Parameters.AddWithValue("$gl", (object?)s.AvgGpuLoad ?? DBNull.Value);
            c.Parameters.AddWithValue("$ct", (object?)s.MaxCpuTemp ?? DBNull.Value);
            c.Parameters.AddWithValue("$gt", (object?)s.MaxGpuTemp ?? DBNull.Value);
            c.Parameters.AddWithValue("$p", (object?)s.AvgPowerW ?? DBNull.Value);
            c.Parameters.AddWithValue("$e", (object?)s.EnergyWh ?? DBNull.Value);
            c.Parameters.AddWithValue("$n", s.Samples);
            c.Parameters.AddWithValue("$l01", (object?)s.Low01 ?? DBNull.Value);
            c.Parameters.AddWithValue("$fr", (object?)s.Frames ?? DBNull.Value);
            c.ExecuteNonQuery();
        }
    }

    public void DeleteSession(long id)
    {
        lock (_lock) { using var c = _db.CreateCommand(); c.CommandText = "DELETE FROM session WHERE id=$id"; c.Parameters.AddWithValue("$id", id); c.ExecuteNonQuery(); }
    }

    public IReadOnlyList<SessionRecord> Sessions(int limit = 200, string? game = null)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = $"SELECT id,game,exe,start,end,detection,avg_fps,low1,avg_cpu_load,avg_gpu_load,max_cpu_temp,max_gpu_temp,avg_power,energy_wh,samples,low01,frames FROM session {(game is null ? "" : "WHERE game=$g")} ORDER BY start DESC LIMIT $l";
            c.Parameters.AddWithValue("$l", limit);
            if (game is not null) c.Parameters.AddWithValue("$g", game);
            var list = new List<SessionRecord>();
            using var r = c.ExecuteReader();
            double? D(int i) => r.IsDBNull(i) ? null : r.GetDouble(i);
            while (r.Read())
                list.Add(new SessionRecord(r.GetInt64(0), r.GetString(1), r.IsDBNull(2) ? null : r.GetString(2), r.GetInt64(3),
                    r.IsDBNull(4) ? null : r.GetInt64(4), r.IsDBNull(5) ? "" : r.GetString(5), D(6), D(7), D(8), D(9), D(10), D(11), D(12), D(13), r.GetInt32(14))
                { Low01 = D(15), Frames = r.IsDBNull(16) ? null : r.GetInt64(16) });
            return list;
        }
    }

    public void AddEvent(DateTimeOffset t, string kind, string metric, double value, string detail)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "INSERT INTO event(t,kind,metric,value,detail) VALUES($t,$k,$m,$v,$d)";
            c.Parameters.AddWithValue("$t", t.ToUnixTimeSeconds()); c.Parameters.AddWithValue("$k", kind);
            c.Parameters.AddWithValue("$m", metric); c.Parameters.AddWithValue("$v", value); c.Parameters.AddWithValue("$d", detail);
            c.ExecuteNonQuery();
        }
    }

    public IReadOnlyList<EventRecord> Events(DateTimeOffset from, DateTimeOffset to, int limit = 500)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "SELECT t,kind,metric,value,detail FROM event WHERE t >= $f AND t <= $t ORDER BY t DESC LIMIT $l";
            c.Parameters.AddWithValue("$f", from.ToUnixTimeSeconds()); c.Parameters.AddWithValue("$t", to.ToUnixTimeSeconds()); c.Parameters.AddWithValue("$l", limit);
            var list = new List<EventRecord>();
            using var r = c.ExecuteReader();
            while (r.Read()) list.Add(new EventRecord(r.GetInt64(0), r.GetString(1), r.GetString(2), r.IsDBNull(3) ? 0 : r.GetDouble(3), r.IsDBNull(4) ? "" : r.GetString(4)));
            return list;
        }
    }

    public long DatabaseBytes()
    {
        long size = 0;
        foreach (var p in new[] { Path, Path + "-wal", Path + "-shm" })
            if (File.Exists(p)) size += new FileInfo(p).Length;
        return size;
    }

    public void Dispose()
    {
        try { Flush(true); } catch { /* beim Beenden nicht werfen */ }
        _db.Dispose();
    }
}
