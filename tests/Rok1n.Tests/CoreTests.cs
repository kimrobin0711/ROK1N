using Rok1n.Core.Alerts;
using Rok1n.Core.Demo;
using Rok1n.Core.Energy;
using Rok1n.Core.Health;
using Rok1n.Core.History;
using Rok1n.Core.Models;
using Rok1n.Core.Sensors;
using Rok1n.Core.Sessions;

namespace Rok1n.Tests;

public class HealthScoreTests
{
    private readonly HealthScoreCalculator _calc = new();
    private readonly ThresholdSettings _t = new();

    [Fact]
    public void Missing_sensors_are_not_penalized()
    {
        var r = _calc.Calculate(new SensorFrame(), _t);
        // Kein Abzug – aber ohne wichtige Sensoren auch keine Bestnote
        Assert.Equal(89, r.Score);
        Assert.Equal("STABIL", r.Grade);
        Assert.NotNull(r.CapReason);
        Assert.Equal(0, r.Coverage!.Present);
        Assert.Equal(0, r.EvaluatedFactors);
        Assert.All(r.Factors, f => { Assert.False(f.Evaluated); Assert.Equal(0, f.Penalty); Assert.Contains("nicht gewertet", f.Detail); });
    }

    [Fact]
    public void Cool_system_scores_100()
    {
        var f = new SensorFrame
        {
            Cpu = new CpuInfo { PackageTemp = 45, Load = 10 }, Gpus = [new GpuInfo { Id = "g", Temp = 40, HotspotTemp = 50 }], Memory = new MemoryInfo { Load = 40 },
            Storage = [new StorageInfo { Id = "d", HealthPercent = 99, Temp = 35 }]
        };
        var r = _calc.Calculate(f, _t);
        Assert.Equal(100, r.Score);
        Assert.Equal("OPTIMAL", r.Grade);
        Assert.Null(r.CapReason);
    }

    [Fact]
    public void Hot_cpu_is_penalized_and_critical_beyond_limit()
    {
        var warm = _calc.Calculate(new SensorFrame { Cpu = new CpuInfo { PackageTemp = 90 } }, _t);
        var over = _calc.Calculate(new SensorFrame { Cpu = new CpuInfo { PackageTemp = 99 } }, _t);
        Assert.InRange(warm.Score, 76, 92);
        Assert.Equal(65, over.Score); // 35 Punkte Abzug oberhalb der kritischen Grenze
        Assert.True(over.Score < warm.Score);
    }

    [Fact]
    public void Low_disk_space_and_bad_smart_reduce_score()
    {
        var f = new SensorFrame { Storage = [new StorageInfo { Id = "d", CapacityGb = 1000, FreeGb = 30, HealthStatus = "Bad" }] };
        var r = _calc.Calculate(f, _t);
        Assert.Equal(100 - 12 - 20, r.Score);
    }
}

public class AlertEngineTests
{
    private static AlertContext Ctx(double cpuTemp, ThresholdSettings? t = null, bool game = false, double? gpuLoad = null, double? thread = null) =>
        new(new SensorFrame
        {
            Cpu = new CpuInfo { PackageTemp = cpuTemp, ThreadLoads = thread is null ? [] : [thread] },
            Gpus = gpuLoad is null ? [] : [new GpuInfo { Id = "g", Load = gpuLoad }]
        }, t ?? new ThresholdSettings { SustainSeconds = 8 }, null, game);

    [Fact]
    public void Alert_requires_sustained_condition()
    {
        var e = new AlertEngine(); var t0 = DateTimeOffset.UtcNow;
        Assert.Empty(e.Evaluate(Ctx(88), t0));
        Assert.Empty(e.Evaluate(Ctx(88), t0.AddSeconds(4)));
        var a = e.Evaluate(Ctx(88), t0.AddSeconds(9));
        Assert.Single(a);
        Assert.Equal(AlertSeverity.Warning, a[0].Severity);
        Assert.False(a[0].IsHeuristic);
    }

    [Fact]
    public void Short_spike_does_not_alert_and_hysteresis_keeps_alert_stable()
    {
        var e = new AlertEngine(); var t0 = DateTimeOffset.UtcNow;
        e.Evaluate(Ctx(88), t0); e.Evaluate(Ctx(60), t0.AddSeconds(3)); e.Evaluate(Ctx(88), t0.AddSeconds(5));
        Assert.Empty(e.Evaluate(Ctx(88), t0.AddSeconds(9))); // Zähler wurde durch den Abfall zurückgesetzt
        Assert.Single(e.Evaluate(Ctx(88), t0.AddSeconds(14)));
        // 83 °C liegt unter 85, aber innerhalb der 3-°C-Hysterese → Alarm bleibt
        Assert.Single(e.Evaluate(Ctx(83), t0.AddSeconds(15)));
        // Deutlich darunter → nach Karenzzeit verschwunden
        e.Evaluate(Ctx(60), t0.AddSeconds(16));
        Assert.Empty(e.Evaluate(Ctx(60), t0.AddSeconds(25)));
    }

    [Fact]
    public void Raised_event_fires_once_and_history_records_it()
    {
        var e = new AlertEngine(); var t0 = DateTimeOffset.UtcNow; var raised = 0;
        e.AlertRaised += (_, _) => raised++;
        for (int i = 0; i <= 20; i++) e.Evaluate(Ctx(97), t0.AddSeconds(i));
        Assert.Equal(1, raised);
        Assert.Single(e.History);
        Assert.Equal(AlertSeverity.Critical, e.History[0].Severity);
    }

    [Fact]
    public void Bottleneck_hint_only_while_gaming_and_marked_heuristic()
    {
        var e = new AlertEngine(); var t0 = DateTimeOffset.UtcNow;
        for (int i = 0; i <= 10; i++) e.Evaluate(Ctx(60, game: false, gpuLoad: 50, thread: 99), t0.AddSeconds(i));
        Assert.Empty(e.History);
        for (int i = 11; i <= 25; i++) e.Evaluate(Ctx(60, game: true, gpuLoad: 50, thread: 99), t0.AddSeconds(i));
        var a = Assert.Single(e.History);
        Assert.True(a.IsHeuristic);
        Assert.Equal(AlertSeverity.Info, a.Severity);
    }

    [Fact]
    public void Missing_sensor_never_creates_alert()
    {
        var e = new AlertEngine(); var t0 = DateTimeOffset.UtcNow;
        for (int i = 0; i < 30; i++) Assert.Empty(e.Evaluate(new AlertContext(new SensorFrame(), new ThresholdSettings(), null, false), t0.AddSeconds(i)));
    }
}

public class PowerEstimatorTests
{
    [Fact]
    public void No_sensors_means_no_estimate()
    {
        var p = PowerEstimator.Estimate(new SensorFrame(), new EnergySettings());
        Assert.Null(p.EstimatedTotalW);
        Assert.Null(p.MeasuredW);
    }

    [Fact]
    public void Estimate_uses_measured_components_base_and_efficiency()
    {
        var f = new SensorFrame { Cpu = new CpuInfo { Power = 60 }, Gpus = [new GpuInfo { Id = "g", Power = 200 }] };
        var p = PowerEstimator.Estimate(f, new EnergySettings { UnmeasuredBaseW = 40, PsuEfficiency = 0.9 });
        Assert.Equal(260, p.MeasuredW);
        Assert.Equal(Math.Round(300 / 0.9, 1), p.EstimatedTotalW);
        Assert.StartsWith("Schätzung", p.EstimateMethod);
    }

    [Fact]
    public void Battery_discharge_is_a_measurement()
    {
        var f = new SensorFrame { Os = new OsInfo { Battery = new BatteryInfo(50, false, false, null, null, null, 23.5, null) } };
        var p = PowerEstimator.Estimate(f, new EnergySettings());
        Assert.Equal(23.5, p.EstimatedTotalW);
        Assert.Contains("Akku", p.EstimateMethod);
    }
}

public class HistoryStoreTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "rok1n-test-" + Guid.NewGuid().ToString("N"));
    private string Db => Path.Combine(_dir, "h.db");
    public void Dispose() { Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools(); try { Directory.Delete(_dir, true); } catch { } }

    [Fact]
    public void Records_aggregate_into_buckets_with_min_max_avg()
    {
        var now = DateTimeOffset.UtcNow;
        var start = DateTimeOffset.FromUnixTimeSeconds(now.ToUnixTimeSeconds() / 60 * 60 - 600);
        using (var h = new HistoryStore(Db, new HistorySettings()))
        {
            for (int i = 0; i < 120; i++) h.Record(start.AddSeconds(i), new Dictionary<string, double> { ["cpu.temp"] = 40 + i % 10 });
            h.Flush(true);
            var s = h.Query("cpu.temp", start, start.AddSeconds(119), 600);
            Assert.Equal(5, s.ResolutionSeconds);
            Assert.Equal(24, s.Points.Count);
            Assert.Equal(40, s.Min); Assert.Equal(49, s.Max);
            Assert.Equal(44.5, s.Avg!.Value, 3);
            Assert.Equal("°C", s.Unit);
        }
        // Daten überstehen einen Neustart; Minutenstufe vorhanden
        using var h2 = new HistoryStore(Db, new HistorySettings());
        var m = h2.Query("cpu.temp", start, start.AddHours(1), 100);
        Assert.Equal(60, m.ResolutionSeconds);
        Assert.Equal(2, m.Points.Count);
    }

    [Fact]
    public void Partial_buckets_merge_without_loss()
    {
        var t = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 3600 * 3600 - 7200);
        using (var h = new HistoryStore(Db, new HistorySettings())) { h.Record(t, new Dictionary<string, double> { ["gpu.temp"] = 50 }); h.Flush(true); }
        using (var h = new HistoryStore(Db, new HistorySettings())) { h.Record(t.AddSeconds(1), new Dictionary<string, double> { ["gpu.temp"] = 70 }); h.Flush(true); }
        using var h3 = new HistoryStore(Db, new HistorySettings());
        var s = h3.Query("gpu.temp", t.AddSeconds(-1), t.AddDays(10), 10);
        Assert.True(s.ResolutionSeconds >= 3600); // Stundenstufe, für die Anzeige weiter zusammengefasst
        var p = Assert.Single(s.Points);
        Assert.Equal(60, p.Avg); Assert.Equal(50, p.Min); Assert.Equal(70, p.Max);
    }

    [Fact]
    public void Energy_is_integrated_and_gaps_are_not_interpolated()
    {
        using var h = new HistoryStore(Db, new HistorySettings());
        var t = DateTimeOffset.UtcNow;
        for (int i = 0; i < 3600; i++) h.RecordEnergy(t.AddSeconds(i), 1, 200, 400, i < 1800);
        h.RecordEnergy(t.AddSeconds(4000), 3600, 200, 400, false); // Lücke (PC aus) → ignoriert
        h.Flush(true);
        var e = h.QueryEnergy(t.AddHours(-1), t.AddHours(3), 86400 * 7);
        Assert.Equal(400, e.Sum(x => x.EstimatedWh), 3);
        Assert.Equal(200, e.Sum(x => x.MeasuredWh), 3);
        Assert.Equal(200, e.Sum(x => x.GamingWh), 3);
    }

    [Fact]
    public void Resolution_is_chosen_by_range()
    {
        Assert.Equal(5, HistoryStore.ChooseResolution(0, 3600, 600));
        Assert.Equal(60, HistoryStore.ChooseResolution(0, 86400, 600));
        Assert.Equal(3600, HistoryStore.ChooseResolution(0, 30 * 86400, 600));
    }

    [Fact]
    public void Dangling_sessions_are_closed_on_startup()
    {
        long id;
        using (var h = new HistoryStore(Db, new HistorySettings())) id = h.StartSession("Game", "game.exe", DateTimeOffset.UtcNow.AddMinutes(-10), "Test");
        using var h2 = new HistoryStore(Db, new HistorySettings());
        var s = Assert.Single(h2.Sessions());
        Assert.NotNull(s.End);
        Assert.Contains("unterbrochen", s.Detection);
    }
}

public class SessionTrackerTests : IDisposable
{
    private readonly string _db = Path.Combine(Path.GetTempPath(), $"rok1n-sess-{Guid.NewGuid():N}.db");
    public void Dispose() { Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools(); try { File.Delete(_db); } catch { } }

    private static SensorFrame Game(double fps) => new()
    {
        Game = new GameCandidate(42, "game.exe", "Game", "Test", null),
        Frames = new FrameInfo { Available = true, State = "ok", ProcessId = 42, Fps = fps, Low1 = fps * 0.6, NewFrameTimes = Enumerable.Repeat(1000.0 / fps, (int)fps).ToList() },
        Cpu = new CpuInfo { Load = 40, PackageTemp = 70 }, Gpus = [new GpuInfo { Id = "g", Load = 95, Temp = 66 }]
    };

    [Fact]
    public void Session_starts_after_debounce_and_is_saved_with_stats()
    {
        using var h = new HistoryStore(_db, new HistorySettings());
        var tr = new SessionTracker(h, new GamingSettings { MinSessionSeconds = 30 });
        var t0 = DateTimeOffset.UtcNow; var power = new PowerInfo { EstimatedTotalW = 360 };
        SessionRecord? ended = null; tr.SessionEnded += (_, r) => ended = r;
        Assert.Null(tr.Update(Game(100), power, t0, 1));
        GameSessionInfo? info = null;
        for (int i = 1; i <= 120; i++) info = tr.Update(Game(100 + i % 2 * 20), power, t0.AddSeconds(i), 1);
        Assert.NotNull(info);
        Assert.Equal("Game", info!.Game);
        for (int i = 121; i <= 140; i++) tr.Update(new SensorFrame(), power, t0.AddSeconds(i), 1);
        Assert.NotNull(ended);
        Assert.Equal(110, ended!.AvgFps!.Value, 0); // Frames / Zeit, nicht Mittel der FPS-Werte
        Assert.True(ended.Frames > 10_000);
        Assert.Equal(100, ended.Low1!.Value, 0);  // P99 der Frametimes = 10 ms (die langsameren 100-FPS-Sekunden)
        Assert.Equal(70, ended.MaxCpuTemp);
        Assert.Single(h.Sessions());
    }

    [Fact]
    public void Short_sessions_are_discarded()
    {
        using var h = new HistoryStore(_db, new HistorySettings());
        var tr = new SessionTracker(h, new GamingSettings { MinSessionSeconds = 120 });
        var t0 = DateTimeOffset.UtcNow;
        for (int i = 0; i < 30; i++) tr.Update(Game(60), new PowerInfo(), t0.AddSeconds(i), 1);
        for (int i = 30; i < 60; i++) tr.Update(new SensorFrame(), new PowerInfo(), t0.AddSeconds(i), 1);
        Assert.Empty(h.Sessions());
    }
}

public class DemoSourceTests
{
    [Fact]
    public void Demo_source_is_clearly_marked()
    {
        using var d = new DemoSensorSource(1);
        Assert.True(d.IsDemo);
        var f = d.Collect(new CollectOptions(true, true, true));
        Assert.Contains(f.Capabilities.Notes, n => n.Contains("DEMO"));
        Assert.NotNull(f.Cpu?.Load);
    }
}

public class EngineResilienceTests
{
    private sealed class BrokenSource : ISensorSource
    {
        public int Calls;
        public string Name => "Kaputt";
        public bool IsDemo => false;
        public event EventHandler<string>? HardwareChanged { add { } remove { } }
        public void Initialize(Rok1nSettings settings) => throw new InvalidOperationException("Treiber fehlt");
        public SensorFrame Collect(CollectOptions options)
        {
            if (Interlocked.Increment(ref Calls) <= 2) throw new TimeoutException("Sensor antwortet nicht");
            return new SensorFrame { Cpu = new CpuInfo { Load = 12 } };
        }
        public void Dispose() { }
    }

    [Fact]
    public void Failing_init_and_measurements_are_reported_and_recover()
    {
        var settings = new Rok1nSettings { Polling = new PollingSettings { ActiveIntervalMs = 250, BackgroundIntervalMs = 1000 } };
        var src = new BrokenSource();
        using var engine = new Rok1n.Core.Engine.MonitorEngine(src, () => settings, null);
        engine.SetClient("t", new Rok1n.Core.Engine.ClientState(true, false, false));
        engine.Start();
        var until = DateTime.UtcNow.AddSeconds(10);
        while (engine.Latest is null && DateTime.UtcNow < until) Thread.Sleep(50);
        Assert.NotNull(engine.Latest);                       // Messung läuft trotz Fehlern an
        Assert.Equal(12, engine.Latest!.Cpu?.Load);
        Assert.Contains("TimeoutException", engine.LastError);   // letzter Fehler bleibt sichtbar
        Assert.Equal(0, engine.ConsecutiveErrors);
        Assert.Equal("Messung aktiv", engine.CurrentStage);
    }
}
