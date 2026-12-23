using Rok1n.Core.Thermal;
using System.Collections.Concurrent;
using System.Diagnostics;
using Rok1n.Core.Alerts;
using Rok1n.Core.Energy;
using Rok1n.Core.Health;
using Rok1n.Core.History;
using Rok1n.Core.Models;
using Rok1n.Core.Sensors;
using Rok1n.Core.Sessions;
using Rok1n.Core.Util;

namespace Rok1n.Core.Engine;

public sealed record ClientState(bool Visible, bool WantsReadings, bool IsOverlay);

/// <summary>
/// Zentrale Abfrageschleife. Adaptives Intervall:
///  • sichtbares Dashboard  → ActiveIntervalMs
///  • kein sichtbarer Client → BackgroundIntervalMs (nur Historie/Alerts)
///  • Low-Performance-Modus  → mindestens 2 s
/// Sensoren mit teuren Abfragen (Prozesse, Sensorliste) werden nur bei Bedarf gelesen.
/// </summary>
public sealed class MonitorEngine : IDisposable
{
    private readonly ISensorSource _source;
    private readonly Func<Rok1nSettings> _settings;
    private readonly HistoryStore? _history;
    private readonly HealthScoreCalculator _health = new();
    private SensorValidator _validator = new();
    /// <summary>Messabstand, ab dem eine Pause (Standby) angenommen wird.</summary>
    public const double GapSeconds = 60;
    public int GapsDetected { get; private set; }
    public IReadOnlyDictionary<string, (double last, double max)>? SourceTimings => _source.Timings;
    /// <summary>Dauer der letzten vollständigen Messung inkl. Auswertung (ms) und Maximum seit Start.</summary>
    public double LastTickMs => _lastSampleMs;
    public double MaxTickMs { get; private set; }
    private readonly SessionTracker _sessions;
    private readonly ConcurrentDictionary<string, ClientState> _clients = new();
    private readonly SensorStatsTracker _stats = new();
    private readonly Dictionary<string, (double ema, DateTimeOffset lastEvent)> _spike = new();
    private readonly Process _self = Process.GetCurrentProcess();
    private readonly CancellationTokenSource _cts = new();
    private readonly ManualResetEventSlim _wake = new(false);
    private Thread? _thread;
    private long _seq;
    private int _tick;
    private DateTimeOffset _lastStatic = DateTimeOffset.MinValue;
    private DateTimeOffset _lastTick = DateTimeOffset.MinValue;
    private TimeSpan _lastCpuTime; private DateTimeOffset _lastCpuSample = DateTimeOffset.UtcNow;
    private ProcessInfo? _lastProcesses;
    private IReadOnlyList<SensorReading> _lastReadings = [];
    private double _lastSampleMs;

    public AlertEngine Alerts { get; } = new();
    /// <summary>Expertenmodus Lüfter (nur gesetzt, wenn die Quelle steuerbare Anschlüsse hat und die Desktop-App einen Wächter stellt).</summary>
    public Rok1n.Core.Fans.FanControlService? Fans { get; set; }
    public Rok1n.Core.Fans.IFanHardware? FanHardware => _source.FanHardware;
    public SystemSnapshot? Latest { get; private set; }
    public bool IsDemo => _source.IsDemo;
    public string SourceName => _source.Name;
    public event EventHandler<SystemSnapshot>? SnapshotReady;
    public event EventHandler<SessionRecord>? SessionEnded { add => _sessions.SessionEnded += value; remove => _sessions.SessionEnded -= value; }

    /// <summary>Zeitquelle (für Tests austauschbar).</summary>
    public Func<DateTimeOffset> Clock { get; set; } = () => DateTimeOffset.UtcNow;

    public MonitorEngine(ISensorSource source, Func<Rok1nSettings> settings, HistoryStore? history)
    {
        _source = source; _settings = settings; _history = history;
        _sessions = new SessionTracker(history, settings().Gaming);
        _source.HardwareChanged += (_, _) => { _lastStatic = DateTimeOffset.MinValue; Wake(); };
    }

    // Diagnose für die Startanzeige und /api/status
    public string Stage { get; private set; } = "Wird gestartet";
    public string? LastError { get; private set; }
    public DateTimeOffset? LastErrorAt { get; private set; }
    public int ConsecutiveErrors { get; private set; }

    /// <summary>
    /// Startet die Messung im Hintergrund. Die Initialisierung der Sensorquellen läuft ebenfalls dort,
    /// damit Webserver und Oberfläche sofort erreichbar sind und den Fortschritt anzeigen können.
    /// </summary>
    public void Start()
    {
        _lastCpuTime = _self.TotalProcessorTime;
        _thread = new Thread(Loop) { IsBackground = true, Name = "Rok1n.Monitor", Priority = ThreadPriority.BelowNormal };
        _thread.Start();
    }

    public string CurrentStage => _source.InitStage is { } s ? $"Initialisiere {s}" : Stage;

    public void SetClient(string id, ClientState? state)
    {
        if (state is null) _clients.TryRemove(id, out _); else _clients[id] = state;
        Wake();
    }

    public int ClientCount => _clients.Count;
    public IReadOnlyList<SensorReading> Readings => _lastReadings;
    public void ResetStats() => _stats.Reset();
    public void Wake() => _wake.Set();

    public int CurrentIntervalMs()
    {
        var s = _settings().Polling;
        var anyVisible = _clients.Values.Any(c => c.Visible);
        var ms = anyVisible ? (_sessions.IsGaming ? s.GamingIntervalMs : s.ActiveIntervalMs) : s.BackgroundIntervalMs;
        if (s.LowPerformanceMode) ms = Math.Max(ms, 2000);
        // Gesteuerte Lüfter brauchen frische Temperaturen – unabhängig davon, ob ein Fenster offen ist
        if (Fans?.Controlling == true) ms = Math.Min(ms, 1000);
        return Math.Clamp(ms, 250, 60000);
    }

    private void Loop()
    {
        Stage = "Sensorquellen werden initialisiert";
        var init = Stopwatch.StartNew();
        try { _source.Initialize(_settings()); Log.Info($"Initialisierung abgeschlossen in {init.Elapsed.TotalSeconds:0.0} s ({_source.Name})"); }
        catch (Exception ex) { LastError = "Initialisierung: " + ex.Message; LastErrorAt = DateTimeOffset.UtcNow; Log.Error("Initialisierung fehlgeschlagen", ex); }
        Stage = "Erste Messung läuft";
        while (!_cts.IsCancellationRequested)
        {
            var sw = Stopwatch.StartNew(); var started = DateTime.UtcNow;
            try
            {
                Tick();
                if (ConsecutiveErrors > 0) Log.Info($"Messung läuft wieder (nach {ConsecutiveErrors} Fehlversuchen)");
                ConsecutiveErrors = 0; Stage = "Messung aktiv";
                if (sw.Elapsed.TotalSeconds > 5 && !PowerEvents.SpannedSleep(started)) Log.Warn($"Messung dauerte {sw.Elapsed.TotalSeconds:0.0} s");
            }
            catch (Exception ex)
            {
                ConsecutiveErrors++; LastError = $"{ex.GetType().Name}: {ex.Message}"; LastErrorAt = DateTimeOffset.UtcNow;
                Stage = "Messung fehlgeschlagen – neuer Versuch";
                Log.Error("Messung fehlgeschlagen", ex, "tick");
            }
            _lastSampleMs = sw.Elapsed.TotalMilliseconds;
            if (_lastSampleMs > MaxTickMs && !PowerEvents.SpannedSleep(started)) MaxTickMs = _lastSampleMs;
            var wait = Math.Max(50, CurrentIntervalMs() - (int)sw.ElapsedMilliseconds);
            _wake.Reset();
            _wake.Wait(wait);
            if (_cts.IsCancellationRequested) break;
        }
    }

    public SystemSnapshot Tick()
    {
        var settings = _settings();
        var now = Clock();
        _tick++;
        var wantReadings = _clients.Values.Any(c => c.WantsReadings);
        var includeStatic = now - _lastStatic > TimeSpan.FromMinutes(settings.Polling.StaticInfoRefreshMinutes);
        if (includeStatic) _lastStatic = now;
        var procEvery = Math.Max(1, settings.Polling.ProcessScanEvery * (_clients.Values.Any(c => c.Visible) ? 1 : 4));
        var includeProcs = _tick % procEvery == 1 || procEvery == 1;
        var raw = _source.Collect(new CollectOptions(includeProcs, wantReadings, includeStatic));
        var (frame, flags) = _validator.Validate(raw, now);
        var (thresholds, thresholdSources) = ThermalProfiles.Resolve(frame, settings.Thresholds, settings.TemperatureOverrides);

        if (frame.Processes is not null) _lastProcesses = frame.Processes;
        if (frame.Readings.Count > 0)
        {
            _stats.Update(frame.Readings);
            var byId = flags.Where(x => x.ReadingId is not null).GroupBy(x => x.ReadingId!).ToDictionary(g => g.Key, g => g.First());
            _lastReadings = _stats.Apply(frame.Readings).Select(r => byId.TryGetValue(r.Id, out var fl) ? r with { Flag = fl.Level == "statisch" ? "Statisch – nicht bewertet" : "Unbestätigt – nicht bewertet" } : r).ToList();
        }

        var dt = _lastTick == DateTimeOffset.MinValue ? 0 : (now - _lastTick).TotalSeconds;
        if (dt > Math.Max(GapSeconds, CurrentIntervalMs() / 1000.0 * 3))
        {
            // Standby, Ruhezustand oder angehaltener Prozess: nichts über die Lücke hinweg fortschreiben.
            Log.Info($"Messpause von {dt:0} s erkannt (Standby/Ruhezustand?) – Session, Spitzen- und Plausibilitätserkennung neu begonnen");
            _sessions.End(_lastTick);
            _spike.Clear();
            _validator = new SensorValidator();
            GapsDetected++;
            dt = 0;
        }
        _lastTick = now;

        var power = PowerEstimator.Estimate(frame, settings.Energy);
        var session = _sessions.Update(frame, power, now, dt);
        var health = _health.Calculate(frame, thresholds, flags);
        var alerts = Alerts.Evaluate(new AlertContext(frame, thresholds, power, session is not null) { Flags = flags }, now);

        var cpuNow = _self.TotalProcessorTime; var cpuDt = (now - _lastCpuSample).TotalSeconds;
        double? selfCpu = cpuDt > 0 ? (cpuNow - _lastCpuTime).TotalSeconds / cpuDt / Environment.ProcessorCount * 100 : null;
        _lastCpuTime = cpuNow; _lastCpuSample = now;
        _self.Refresh();
        var mode = settings.Polling.LowPerformanceMode ? "low-performance" : _clients.Values.Any(c => c.Visible) ? (session is not null ? "gaming" : "active") : "background";

        var snap = new SystemSnapshot
        {
            SystemId = settings.SystemId, SystemName = settings.SystemName, Timestamp = now, IsDemo = _source.IsDemo,
            Sequence = Interlocked.Increment(ref _seq),
            Cpu = frame.Cpu, Gpus = frame.Gpus, Memory = frame.Memory, Storage = frame.Storage, Board = frame.Board,
            Network = frame.Network, Frames = frame.Frames, Os = frame.Os, Processes = frame.Processes ?? _lastProcesses,
            Power = power, Health = health, Alerts = alerts, ActiveSession = session, Capabilities = frame.Capabilities,
            Thresholds = thresholds, ThresholdSources = thresholdSources, SensorFlags = flags,
            Self = new SelfStats(selfCpu is { } c ? Math.Round(c, 2) : null, Math.Round(_self.WorkingSet64 / 1048576.0, 1),
                Math.Round(GC.GetTotalMemory(false) / 1048576.0, 1), Math.Round(_lastSampleMs, 1), CurrentIntervalMs(), _clients.Count, mode)
        };

        if (_history is not null)
        {
            var metrics = MetricExtractor.Extract(snap);
            _history.Record(now, metrics);
            _history.RecordEnergy(now, dt, power.MeasuredW, power.EstimatedTotalW, session is not null);
            DetectSpikes(now, metrics, thresholds);
        }

        if (Fans is not null)
        {
            try { snap = snap with { FanControl = Fans.Tick(snap, now) }; }
            catch (Exception ex) { Log.Warn("Lüftersteuerung: " + ex.Message, "fan-tick"); }
        }
        Latest = snap;
        SnapshotReady?.Invoke(this, snap);
        return snap;
    }

    /// <summary>Temperaturspitze = Wert liegt ≥ 10 °C über dem gleitenden Mittel (~60 s) und nahe der Warnschwelle.</summary>
    private void DetectSpikes(DateTimeOffset now, Dictionary<string, double> m, ThresholdSettings t)
    {
        foreach (var (key, warn) in new[] { ("cpu.temp", t.CpuTempWarn), ("gpu.temp", t.GpuTempWarn), ("gpu.hotspot", t.GpuHotspotWarn), ("storage.temp", t.StorageTempWarn) })
        {
            if (!m.TryGetValue(key, out var v)) continue;
            if (!_spike.TryGetValue(key, out var s)) { _spike[key] = (v, DateTimeOffset.MinValue); continue; }
            var ema = s.ema + (v - s.ema) * 0.03;
            var last = s.lastEvent;
            if (v - s.ema >= 10 && v >= warn - 8 && now - last > TimeSpan.FromMinutes(2))
            {
                _history?.AddEvent(now, "spike", key, v, $"Anstieg von Ø {s.ema:0} °C auf {v:0} °C");
                last = now;
            }
            if (v >= warn && now - last > TimeSpan.FromMinutes(5))
            {
                _history?.AddEvent(now, "threshold", key, v, $"Warnschwelle {warn:0} °C überschritten ({v:0} °C)");
                last = now;
            }
            _spike[key] = (ema, last);
        }
    }

    public void Dispose()
    {
        _cts.Cancel(); _wake.Set();
        _thread?.Join(2000);
        _sessions.End(DateTimeOffset.UtcNow);
        // Beim Beenden gehören alle Lüfter wieder dem BIOS – vor dem Schließen der Sensorquelle
        try { Fans?.Shutdown(); } catch { }
        _source.Dispose();
    }
}

/// <summary>Min/Max/Mittelwert pro Sensor seit Start (oder Reset) für das Hardware Lab.</summary>
public sealed class SensorStatsTracker
{
    private readonly Dictionary<string, (double min, double max, double sum, long n)> _s = new();
    private readonly object _l = new();

    public void Update(IEnumerable<SensorReading> readings)
    {
        lock (_l)
            foreach (var r in readings)
            {
                if (r.Value is not { } v || double.IsNaN(v)) continue;
                _s[r.Id] = _s.TryGetValue(r.Id, out var s) ? (Math.Min(s.min, v), Math.Max(s.max, v), s.sum + v, s.n + 1) : (v, v, v, 1);
            }
    }

    public IReadOnlyList<SensorReading> Apply(IEnumerable<SensorReading> readings)
    {
        lock (_l)
            return readings.Select(r => _s.TryGetValue(r.Id, out var s)
                ? r with { Min = Math.Round(s.min, 3), Max = Math.Round(s.max, 3), Avg = Math.Round(s.sum / s.n, 3) } : r).ToList();
    }

    public void Reset() { lock (_l) _s.Clear(); }
}
