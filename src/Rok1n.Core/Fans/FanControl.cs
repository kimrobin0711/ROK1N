using Rok1n.Core.Models;
using Rok1n.Core.Util;

namespace Rok1n.Core.Fans;

/// <summary>
/// Expertenmodus „Lüfter“ – die einzige Stelle, an der RØK1N Hardware verändert.
/// Gesteuert werden nur Lüfter- und Pumpenanschlüsse des Mainboards. Spannungen, Takt, BIOS und Power Limits bleiben tabu.
///
/// Sicherungen (alle hier, nicht in der Oberfläche):
///  • Untergrenzen je Anschluss: Pumpe 50 %, CPU-Lüfter 20 %, Gehäuselüfter 20 %.
///  • Kurven müssen steigen und spätestens bei der CPU-Warnschwelle 100 % erreichen, sonst werden sie abgelehnt.
///  • Notfall: erreicht CPU, GPU oder GPU-Hotspot die Warnschwelle, laufen alle gesteuerten Lüfter auf 100 %
///    (Ende erst 5 °C darunter).
///  • Fehlt die Temperatur einer Kurve oder kommen keine Messwerte, übernimmt für diesen Anschluss wieder das BIOS.
///  • Beenden, Standby, Fehler beim Schreiben → alle Anschlüsse zurück an das BIOS.
///  • Eine Markierungsdatei zeigt einem Wächterprozess, dass gesteuert wird: endet RØK1N unerwartet, setzt er das BIOS zurück.
///  • Neue Kurven laufen zuerst 60 s im Testlauf und werden ohne Bestätigung verworfen.
/// </summary>
public enum FanKind { Cpu, Pump, Case }

public sealed class FanCurvePoint
{
    public double T { get; set; }
    public double P { get; set; }
}

public sealed class FanCurve
{
    /// <summary>Kennung des Anschlusses (bei LibreHardwareMonitor der Identifier des Control-Sensors).</summary>
    public string ChannelId { get; set; } = "";
    /// <summary>Temperaturquelle: "cpu", "gpu" oder "max" (höherer Wert von CPU und GPU).</summary>
    public string Source { get; set; } = "cpu";
    public List<FanCurvePoint> Points { get; set; } = [];
    public FanCurve Clone() => new() { ChannelId = ChannelId, Source = Source, Points = Points.Select(p => new FanCurvePoint { T = p.T, P = p.P }).ToList() };
}

public sealed class FanExpertSettings
{
    public bool Enabled { get; set; }
    public DateTimeOffset? AcknowledgedAt { get; set; }
    /// <summary>Bestätigte Kurven sind aktiv (auch nach einem Neustart von RØK1N).</summary>
    public bool Active { get; set; }
    public List<FanCurve> Curves { get; set; } = [];
}

public sealed record FanChannel(string Id, string Name, FanKind Kind, double? Rpm, double? Percent);

/// <summary>Zugriff auf die steuerbaren Anschlüsse. Wird nur vom Messthread der Engine aufgerufen.</summary>
public interface IFanHardware
{
    IReadOnlyList<FanChannel> Channels();
    void Set(string id, double percent);
    void Release(string id);
    void ReleaseAll();
}

public static class FanRules
{
    public const double PumpMin = 50, CpuMin = 20, CaseMin = 20;
    public static readonly TimeSpan TestDuration = TimeSpan.FromSeconds(60);
    public const double EmergencyHysteresis = 5;

    public static FanKind KindOf(string name) =>
        name.Contains("pump", StringComparison.OrdinalIgnoreCase) || name.Contains("pumpe", StringComparison.OrdinalIgnoreCase) || name.Contains("aio", StringComparison.OrdinalIgnoreCase) ? FanKind.Pump
        : name.Contains("cpu", StringComparison.OrdinalIgnoreCase) ? FanKind.Cpu : FanKind.Case;

    public static double MinPercent(FanKind k) => k switch { FanKind.Pump => PumpMin, FanKind.Cpu => CpuMin, _ => CaseMin };

    /// <summary>Prüft eine Kurve. Leere Liste = in Ordnung.</summary>
    public static List<string> Validate(FanCurve c, FanKind kind, ThresholdSettings th)
    {
        var e = new List<string>();
        if (c.Source is not ("cpu" or "gpu" or "max")) e.Add("Unbekannte Temperaturquelle.");
        var pts = c.Points;
        if (pts.Count is < 2 or > 8) { e.Add("Eine Kurve braucht 2 bis 8 Punkte."); return e; }
        for (int i = 0; i < pts.Count; i++)
        {
            var p = pts[i];
            if (double.IsNaN(p.T) || double.IsNaN(p.P) || p.T is < 20 or > 100 || p.P is < 0 or > 100) e.Add($"Punkt {i + 1}: Temperatur 20–100 °C, Drehzahl 0–100 %.");
            if (i > 0 && p.T <= pts[i - 1].T) e.Add($"Punkt {i + 1}: Temperaturen müssen von links nach rechts steigen.");
            if (i > 0 && p.P < pts[i - 1].P) e.Add($"Punkt {i + 1}: Die Drehzahl darf mit steigender Temperatur nicht sinken.");
        }
        var min = MinPercent(kind);
        if (pts.Min(p => p.P) < min) e.Add($"Mindestens {min:0} % für {(kind == FanKind.Pump ? "Pumpen" : kind == FanKind.Cpu ? "CPU-Lüfter" : "Gehäuselüfter")}.");
        var warn = c.Source == "gpu" ? th.GpuTempWarn : th.CpuTempWarn;
        var full = pts.FirstOrDefault(p => p.P >= 100);
        if (full is null || full.T > warn) e.Add($"Spätestens bei {warn:0} °C (Warnschwelle) muss die Kurve 100 % erreichen.");
        return e.Distinct().ToList();
    }

    /// <summary>Lineare Interpolation zwischen den Punkten; außerhalb gilt der erste bzw. letzte Punkt.</summary>
    public static double Evaluate(FanCurve c, double temp)
    {
        var pts = c.Points;
        if (temp <= pts[0].T) return pts[0].P;
        for (int i = 1; i < pts.Count; i++)
            if (temp <= pts[i].T)
            {
                var a = pts[i - 1]; var b = pts[i];
                return a.P + (b.P - a.P) * (temp - a.T) / (b.T - a.T);
            }
        return pts[^1].P;
    }

    public static double? SourceTemp(string source, SystemSnapshot s)
    {
        var cpu = s.Cpu?.PackageTemp; var gpu = s.Gpus.FirstOrDefault()?.Temp;
        return source switch
        {
            "cpu" => cpu,
            "gpu" => gpu,
            _ => cpu is null && gpu is null ? null : Math.Max(cpu ?? double.MinValue, gpu ?? double.MinValue),
        };
    }
}

/// <summary>Zustand für Oberfläche und Snapshot.</summary>
public sealed record FanControlStatus
{
    public string Mode { get; init; } = "bios";          // bios | active | testing
    public bool Emergency { get; init; }
    public string? EmergencyReason { get; init; }
    public double? TestSecondsLeft { get; init; }
    public IReadOnlyList<FanChannelStatus> Channels { get; init; } = [];
    public string? LastError { get; init; }
}
public sealed record FanChannelStatus(string Id, string Name, string Kind, double? Rpm, double? Target, bool Controlled, string? Note);

public sealed class FanControlService
{
    private readonly IFanHardware _hw;
    private readonly string _markerPath;
    private readonly object _l = new();
    private List<FanCurve> _active = [];      // bestätigte Kurven
    private List<FanCurve>? _test;            // Testlauf
    private DateTimeOffset _testUntil;
    private bool _emergency, _releaseRequested, _suspended;
    private string? _emergencyReason, _lastError;
    private DateTimeOffset _resumeAt = DateTimeOffset.MinValue;
    private readonly Dictionary<string, double> _out = new();
    private readonly Dictionary<string, string> _notes = new();
    private DateTimeOffset _lastTick = DateTimeOffset.MinValue;

    public FanControlService(IFanHardware hw, string markerPath)
    {
        _hw = hw; _markerPath = markerPath;
        // Spur eines unerwarteten Endes: sofort alles an das BIOS zurückgeben
        if (File.Exists(markerPath))
        {
            SafeReleaseAll();
            Log.Warn("Lüftersteuerung: RØK1N wurde beim letzten Mal nicht sauber beendet – alle Lüfter wieder an das BIOS übergeben");
        }
    }

    public event EventHandler? Activated;
    public string MarkerPath => _markerPath;
    public bool Controlling { get { lock (_l) return (_active.Count > 0 || _test is not null) && !_suspended; } }
    public IReadOnlyList<FanChannel> Channels() { try { return _hw.Channels(); } catch { return []; } }
    public IReadOnlyList<FanCurve>? TestCurves { get { lock (_l) return _test; } }

    /// <summary>Bestätigte Kurven übernehmen (z. B. beim Start, wenn sie gespeichert aktiv sind).</summary>
    public void Apply(IEnumerable<FanCurve> curves)
    {
        lock (_l) { _active = curves.Select(c => c.Clone()).ToList(); _test = null; }
        StartControl();
    }

    public void StartTest(IEnumerable<FanCurve> curves, DateTimeOffset now)
    {
        lock (_l) { _test = curves.Select(c => c.Clone()).ToList(); _testUntil = now + FanRules.TestDuration; }
        Log.Info($"Lüftersteuerung: Testlauf mit {_test.Count} Kurve(n) für {FanRules.TestDuration.TotalSeconds:0} s");
        StartControl();
    }

    /// <summary>Testlauf bestätigen → wird zu den aktiven Kurven. Gibt die übernommenen Kurven zurück.</summary>
    public List<FanCurve>? ConfirmTest()
    {
        lock (_l)
        {
            if (_test is null) return null;
            _active = _test; _test = null;
            Log.Info($"Lüftersteuerung: {_active.Count} Kurve(n) bestätigt und aktiv");
            return _active.Select(c => c.Clone()).ToList();
        }
    }

    public void CancelTest() { lock (_l) { if (_test is null) return; _test = null; _releaseRequested = true; } Log.Info("Lüftersteuerung: Testlauf verworfen"); }

    /// <summary>Alles an das BIOS zurück (wirkt beim nächsten Messschritt, die Engine wird dafür geweckt).</summary>
    public void ReleaseAll(string why)
    {
        lock (_l) { _active = []; _test = null; _releaseRequested = true; }
        Log.Info($"Lüftersteuerung: alle Lüfter an das BIOS zurückgegeben ({why})");
    }

    /// <summary>Standby: sofort freigeben. Nach dem Aufwachen 10 s warten, bis die Sensoren wieder stimmen.</summary>
    public void Suspend() { lock (_l) { _suspended = true; } SafeReleaseAll(); }
    public void Resume(DateTimeOffset now) { lock (_l) { _suspended = false; _resumeAt = now + TimeSpan.FromSeconds(10); } }

    /// <summary>Beenden der App: sofort freigeben, Markierung entfernen (Kurven bleiben in den Einstellungen).</summary>
    public void Shutdown()
    {
        lock (_l) { _active = []; _test = null; }
        SafeReleaseAll();
        Log.Info("Lüftersteuerung: beim Beenden an das BIOS zurückgegeben");
    }

    private void StartControl()
    {
        try { Directory.CreateDirectory(Path.GetDirectoryName(_markerPath)!); File.WriteAllText(_markerPath, DateTimeOffset.Now.ToString("O")); } catch { }
        Activated?.Invoke(this, EventArgs.Empty);
    }

    private void SafeReleaseAll()
    {
        try { _hw.ReleaseAll(); } catch (Exception ex) { Log.Warn("Lüftersteuerung: Freigabe fehlgeschlagen – " + ex.Message, "fan-release"); }
        lock (_l) _out.Clear();
        try { File.Delete(_markerPath); } catch { }
    }

    /// <summary>Ein Schritt (Messthread der Engine). Gibt den Zustand für den Snapshot zurück.</summary>
    public FanControlStatus Tick(SystemSnapshot s, DateTimeOffset now)
    {
        List<FanCurve> curves; bool testing; bool release;
        lock (_l)
        {
            if (_test is not null && now >= _testUntil) { _test = null; _releaseRequested = true; Log.Info("Lüftersteuerung: Testlauf abgelaufen ohne Bestätigung – verworfen"); }
            testing = _test is not null;
            curves = _test ?? _active;
            release = _releaseRequested; _releaseRequested = false;
        }
        var channels = Channels();
        var dt = _lastTick == DateTimeOffset.MinValue ? 1 : Math.Clamp((now - _lastTick).TotalSeconds, 0.1, 10);
        _lastTick = now;

        if (release)
        {
            // Erst alles freigeben, danach (falls noch aktive Kurven: Test verworfen) wieder mit diesen weiter
            SafeReleaseAll();
            if (curves.Count > 0) StartControl();
        }
        lock (_l) if (_suspended || now < _resumeAt) return Status(channels, testing, now, curves);
        if (curves.Count == 0) return Status(channels, false, now, curves);

        // Notfall nach den (hardwareabhängigen) Warnschwellen
        var th = s.Thresholds ?? new ThresholdSettings();
        var cpu = s.Cpu?.PackageTemp; var g = s.Gpus.FirstOrDefault();
        string? reason = cpu >= th.CpuTempWarn ? $"CPU {cpu:0} °C ≥ {th.CpuTempWarn:0} °C"
            : g?.Temp >= th.GpuTempWarn ? $"GPU {g.Temp:0} °C ≥ {th.GpuTempWarn:0} °C"
            : g?.HotspotTemp >= th.GpuHotspotWarn ? $"GPU-Hotspot {g.HotspotTemp:0} °C ≥ {th.GpuHotspotWarn:0} °C" : null;
        if (reason is not null && !_emergency) { _emergency = true; _emergencyReason = reason; Log.Warn($"Lüftersteuerung: Notfall – {reason} → alle gesteuerten Lüfter 100 %", "fan-emergency"); }
        else if (_emergency && reason is null && (cpu ?? 0) < th.CpuTempWarn - FanRules.EmergencyHysteresis && (g?.Temp ?? 0) < th.GpuTempWarn - FanRules.EmergencyHysteresis && (g?.HotspotTemp ?? 0) < th.GpuHotspotWarn - FanRules.EmergencyHysteresis)
        { _emergency = false; _emergencyReason = null; Log.Info("Lüftersteuerung: Notfall beendet"); }

        foreach (var c in curves.ToList())
        {
            var ch = channels.FirstOrDefault(x => x.Id == c.ChannelId);
            if (ch is null) { _notes[c.ChannelId] = "Anschluss nicht gefunden"; continue; }
            var temp = FanRules.SourceTemp(c.Source, s);
            if (temp is null)
            {
                // Sensor fehlt → dieser Anschluss gehört wieder dem BIOS
                if (_out.Remove(c.ChannelId)) try { _hw.Release(c.ChannelId); } catch { }
                _notes[c.ChannelId] = "Temperatur fehlt – BIOS steuert";
                continue;
            }
            var target = _emergency ? 100 : Math.Max(FanRules.MinPercent(ch.Kind), FanRules.Evaluate(c, temp.Value));
            // Hoch sofort, runter sanft (höchstens 4 %/s) – kein Pumpen bei kurzen Lastwechseln
            var last = _out.TryGetValue(c.ChannelId, out var l) ? l : target;
            var next = target >= last ? target : Math.Max(target, last - 4 * dt);
            next = Math.Round(Math.Clamp(next, FanRules.MinPercent(ch.Kind), 100), 1);
            try
            {
                _hw.Set(c.ChannelId, next);
                _out[c.ChannelId] = next;
                _notes.Remove(c.ChannelId);
                _lastError = null;
            }
            catch (Exception ex)
            {
                _lastError = $"{ch.Name}: {ex.Message}";
                Log.Warn($"Lüftersteuerung: Schreiben fehlgeschlagen ({ch.Name}) – alle Lüfter zurück an das BIOS: {ex.Message}", "fan-write");
                lock (_l) { _active = []; _test = null; }
                SafeReleaseAll();
                return Status(Channels(), false, now, []);
            }
        }
        return Status(channels, testing, now, curves);
    }

    private FanControlStatus Status(IReadOnlyList<FanChannel> channels, bool testing, DateTimeOffset now, List<FanCurve> curves)
    {
        var mode = testing ? "testing" : curves.Count > 0 && !_suspended ? "active" : "bios";
        return new FanControlStatus
        {
            Mode = mode, Emergency = _emergency && mode != "bios", EmergencyReason = mode != "bios" ? _emergencyReason : null,
            TestSecondsLeft = testing ? Math.Max(0, Math.Round((_testUntil - now).TotalSeconds)) : null,
            LastError = _lastError,
            Channels = channels.Select(c => new FanChannelStatus(c.Id, c.Name, c.Kind.ToString().ToLowerInvariant(), c.Rpm,
                _out.TryGetValue(c.Id, out var o) ? o : null, _out.ContainsKey(c.Id), _notes.GetValueOrDefault(c.Id))).ToList(),
        };
    }
}
