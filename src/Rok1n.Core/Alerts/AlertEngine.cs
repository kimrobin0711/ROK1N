using Rok1n.Core.Models;
using Rok1n.Core.Sensors;
using static Rok1n.Core.Util.MathUtil;

namespace Rok1n.Core.Alerts;

public sealed record AlertCandidate(AlertSeverity Severity, string Title, string Message, double? Value, double? Threshold, bool Heuristic, string? Component, string? Instance = null);

public sealed record AlertContext(SensorFrame Frame, ThresholdSettings T, PowerInfo? Power, bool GameActive)
{
    public IReadOnlyList<SensorFlag> Flags { get; init; } = [];
}

/// <summary>
/// Regelbasiertes Warnsystem. Eine Regel muss <see cref="ThresholdSettings.SustainSeconds"/> lang zutreffen,
/// bevor ein Alarm erscheint (keine Fehlalarme durch kurze Spitzen). Regeln setzen Hysterese über
/// den Parameter "wasActive" um, damit Alarme nicht flackern.
/// Heuristische Regeln liefern ausdrücklich nur Hinweise, keine Diagnosen.
/// </summary>
public sealed class AlertEngine
{
    public delegate IEnumerable<AlertCandidate> Rule(AlertContext ctx, Func<string, bool> wasActive);

    private sealed class State { public DateTimeOffset FirstSeen; public DateTimeOffset LastSeen; public bool Active; public AlertCandidate? Last; }

    private readonly Dictionary<string, Rule> _rules = new();
    private readonly Dictionary<string, State> _state = new();
    private readonly LinkedList<Alert> _history = new();
    private readonly object _lock = new();
    private readonly TimeSpan _clearGrace = TimeSpan.FromSeconds(4);

    public event EventHandler<Alert>? AlertRaised;

    public AlertEngine() { RegisterDefaults(); }

    public void Register(string key, Rule rule) => _rules[key] = rule;

    public IReadOnlyList<Alert> History { get { lock (_lock) return _history.ToList(); } }

    public IReadOnlyList<Alert> Evaluate(AlertContext ctx, DateTimeOffset now)
    {
        var active = new List<Alert>();
        var raised = new List<Alert>();
        lock (_lock)
        {
            var seen = new HashSet<string>();
            foreach (var (ruleKey, rule) in _rules)
            {
                IEnumerable<AlertCandidate> results;
                try { results = rule(ctx, inst => _state.TryGetValue(Key(ruleKey, inst), out var s) && s.Active).ToList(); }
                catch { continue; }
                foreach (var c in results)
                {
                    var key = Key(ruleKey, c.Instance);
                    seen.Add(key);
                    if (!_state.TryGetValue(key, out var st)) _state[key] = st = new State { FirstSeen = now };
                    st.LastSeen = now; st.Last = c;
                    var sustain = c.Severity == AlertSeverity.Critical ? Math.Max(2, ctx.T.SustainSeconds / 2) : ctx.T.SustainSeconds;
                    if (!st.Active && (now - st.FirstSeen).TotalSeconds >= sustain)
                    {
                        st.Active = true;
                        var a = ToAlert(ruleKey, key, c, st.FirstSeen);
                        raised.Add(a);
                        _history.AddFirst(a);
                        while (_history.Count > 300) _history.RemoveLast();
                    }
                    if (st.Active) active.Add(ToAlert(ruleKey, key, c, st.FirstSeen));
                }
            }
            foreach (var k in _state.Keys.ToList())
            {
                if (seen.Contains(k)) continue;
                var st = _state[k];
                if (!st.Active || now - st.LastSeen > _clearGrace) _state.Remove(k);
                else if (st.Last is { } last) active.Add(ToAlert(k.Split('|')[0], k, last, st.FirstSeen));
            }
        }
        foreach (var a in raised) AlertRaised?.Invoke(this, a);
        return active.OrderByDescending(a => a.Severity).ThenBy(a => a.Since).ToList();
    }

    private static string Key(string rule, string? inst) => inst is null ? rule : $"{rule}|{inst}";

    private static Alert ToAlert(string rule, string key, AlertCandidate c, DateTimeOffset since) => new()
    {
        Id = key, RuleKey = rule, Severity = c.Severity, Title = c.Title, Message = c.Message,
        IsHeuristic = c.Heuristic, Value = c.Value, Threshold = c.Threshold, Since = since, Component = c.Component
    };

    private static IEnumerable<AlertCandidate> TempRule(double? v, double warn, double crit, bool wasActive, string comp, string label)
    {
        if (v is not { } x) yield break;
        var hyst = wasActive ? 3 : 0;
        if (x >= crit - hyst)
            yield return new(AlertSeverity.Critical, $"{label} kritisch", $"{label} liegt bei {x:0} °C (Grenze {crit:0} °C).", x, crit, false, comp);
        else if (x >= warn - hyst)
            yield return new(AlertSeverity.Warning, $"{label} ungewöhnlich hoch", $"{label} liegt bei {x:0} °C (Warnschwelle {warn:0} °C).", x, warn, false, comp);
    }

    private void RegisterDefaults()
    {
        Register("cpu_temp", (c, was) =>
        {
            var v = c.Frame.Cpu?.PackageTemp ?? Max(c.Frame.Cpu?.Cores.Select(x => x.Temp) ?? []);
            return TempRule(v, c.T.CpuTempWarn, c.T.CpuTempCritical, was(null!), "cpu", "CPU-Temperatur");
        });
        Register("gpu_temp", (c, was) => c.Frame.Gpus.SelectMany(g =>
            TempRule(g.Temp, c.T.GpuTempWarn, c.T.GpuTempCritical, was(g.Id), "gpu", "GPU-Temperatur")
                .Select(a => a with { Instance = g.Id })));
        Register("gpu_hotspot", (c, was) => c.Frame.Gpus.SelectMany(g =>
            TempRule(g.HotspotTemp, c.T.GpuHotspotWarn, c.T.GpuHotspotCritical, was(g.Id), "gpu", "GPU-Hotspot")
                .Select(a => a with { Instance = g.Id })));
        Register("storage_temp", (c, was) => c.Frame.Storage.SelectMany(s =>
            TempRule(s.Temp, s.WarnTempLimit ?? c.T.StorageTempWarn, s.CriticalTempLimit ?? c.T.StorageTempCritical, was(s.Id), "storage", $"Laufwerk {s.Model ?? s.Name}")
                .Select(a => a with { Instance = s.Id })));
        Register("vram_temp", (c, was) => c.Frame.Gpus.SelectMany(g =>
            TempRule(g.MemoryTemp, c.T.VramTempWarn, c.T.VramTempCritical, was(g.Id), "gpu", "Grafikspeicher")
                .Select(a => a with { Instance = g.Id })));
        Register("ram_temp", (c, was) => c.Flags.Any(x => x.Key == "ram:temp") ? [] :
            TempRule(c.Frame.Memory?.Temp, c.T.RamTempWarn, c.T.RamTempCritical, was(null!), "ram", "RAM-Modul"));
        Register("vrm_temp", (c, was) => TempRule(Max(Rok1n.Core.Sensors.SensorValidator.Trusted(c.Frame.Board?.VrmTemps ?? []).Select(v => v.Value)),
            c.T.VrmTempWarn, c.T.VrmTempCritical, was(null!), "board", "Spannungswandler (VRM)"));
        Register("chipset_temp", (c, was) => TempRule(Max(Rok1n.Core.Sensors.SensorValidator.Trusted(c.Frame.Board?.Temps ?? [])
                .Where(v => Rok1n.Core.Sensors.SensorMapping.IsChipsetName(v.Name)).Select(v => v.Value)),
            c.T.ChipsetTempWarn, c.T.ChipsetTempCritical, was(null!), "board", "Chipsatz"));

        // PCIe-Link unter Last unter dem Maximum (Leerlauf-Absenkung ist normal und wird ignoriert).
        // Hinweis, keine Diagnose: Ursache kann Steckplatz, Riser, BIOS-Einstellung oder Sitz der Karte sein.
        Register("pcie_link", (c, _) => c.Frame.Gpus
            .Where(g => g.Pcie is { Generation: { } gen, Width: { } w } p
                && (p.MaxWidth is { } mw && w < mw || p.MaxGeneration is { } mg && gen < mg)
                && g.Load >= 50 && (g.CoreClock ?? 0) >= 1200 && g.Power is { } pw && pw >= Math.Max(40, (g.PowerLimit ?? 200) * 0.3))
            .Select(g => new AlertCandidate(AlertSeverity.Warning, "PCIe-Verbindung unter Last reduziert",
                $"{g.Name ?? "Grafikkarte"} läuft unter Last mit PCIe Gen{g.Pcie!.Generation} x{g.Pcie.Width}, möglich wären Gen{g.Pcie.MaxGeneration} x{g.Pcie.MaxWidth}. Mögliche Ursachen: Steckplatz, Riser-Kabel, BIOS-Einstellung der Lanes oder Sitz der Karte.",
                g.Pcie.Width, g.Pcie.MaxWidth, true, "gpu", g.Id)));

        Register("throttling", (c, _) =>
        {
            var list = new List<AlertCandidate>();
            if (c.Frame.Cpu?.Throttling == true)
                list.Add(new(AlertSeverity.Warning, "CPU Thermal Throttling", "Die CPU meldet eine Taktdrosselung (thermisch oder Power-Limit).", null, null, false, "cpu", "cpu"));
            foreach (var g in c.Frame.Gpus.Where(g => g.Throttling == true))
                list.Add(new(AlertSeverity.Warning, "GPU-Drosselung", $"Die GPU meldet Drosselung: {g.ThrottleReason ?? "Grund unbekannt"}.", null, null, false, "gpu", g.Id));
            return list;
        });

        Register("ram", (c, was) =>
        {
            if (c.Frame.Memory?.Load is not { } l) return [];
            var h = was(null!) ? 2 : 0;
            if (l >= c.T.RamLoadCritical - h) return [new(AlertSeverity.Critical, "Arbeitsspeicher fast voll", $"{l:0}% des RAM belegt. Programme könnten ausgelagert werden.", l, c.T.RamLoadCritical, false, "ram")];
            if (l >= c.T.RamLoadWarn - h) return [new(AlertSeverity.Warning, "Hohe RAM-Auslastung", $"{l:0}% des RAM belegt.", l, c.T.RamLoadWarn, false, "ram")];
            return [];
        });

        Register("disk_free", (c, _) => c.Frame.Storage
            .Where(s => s.CapacityGb > 0 && s.FreeGb is not null)
            .Select(s => (s, pct: s.FreeGb!.Value / s.CapacityGb!.Value * 100))
            .Where(x => x.pct < c.T.DiskFreePercentWarn)
            .Select(x => new AlertCandidate(
                x.pct < c.T.DiskFreePercentCritical ? AlertSeverity.Critical : AlertSeverity.Warning,
                "Wenig freier Speicher", $"{x.s.Model ?? x.s.Name} ({string.Join(", ", x.s.Volumes)}): nur {x.pct:0.#}% frei ({x.s.FreeGb:0.#} GB).",
                x.pct, c.T.DiskFreePercentWarn, false, "storage", x.s.Id)));

        Register("smart", (c, _) => c.Frame.Storage
            .Where(s => s.HealthStatus is "Warning" or "Caution" or "Bad" or "Critical" or "Failed"
                        || s.Smart.Any(a => a.Warning) || s.HealthPercent < 30)
            .Select(s => new AlertCandidate(
                s.HealthStatus is "Bad" or "Critical" or "Failed" ? AlertSeverity.Critical : AlertSeverity.Warning,
                "Auffällige SMART-Werte",
                $"{s.Model ?? s.Name}: {string.Join(", ", s.Smart.Where(a => a.Warning).Select(a => $"{a.Name} = {a.Value}"))} {(s.HealthPercent is { } hp ? $"Restlebensdauer {hp:0}%" : s.HealthStatus)}. Hinweis – Backup empfohlen.",
                s.HealthPercent, null, true, "storage", s.Id)));

        Register("network", (c, was) =>
        {
            var n = c.Frame.Network; var list = new List<AlertCandidate>();
            if (n?.PacketLoss is { } pl && pl >= c.T.PacketLossWarn)
                list.Add(new(AlertSeverity.Warning, "Paketverlust", $"{pl:0.#}% Paketverlust zu {n.PingTarget}.", pl, c.T.PacketLossWarn, false, "network", "loss"));
            if (n?.LatencyMs is { } lat && lat >= c.T.LatencyWarnMs - (was("lat") ? 10 : 0))
                list.Add(new(AlertSeverity.Warning, "Hohe Latenz", $"Ping zu {n.PingTarget}: {lat:0} ms.", lat, c.T.LatencyWarnMs, false, "network", "lat"));
            if (n is not null && n.Adapters.Count > 0 && !n.Adapters.Any(a => a.IsUp))
                list.Add(new(AlertSeverity.Warning, "Keine Netzwerkverbindung", "Kein aktiver Netzwerkadapter gefunden.", null, null, false, "network", "down"));
            return list;
        });

        Register("power", (c, _) =>
            c.Power?.EstimatedTotalW is { } w && w >= c.T.PowerWarnW
                ? [new AlertCandidate(AlertSeverity.Warning, "Hohe Leistungsaufnahme", $"Geschätzter Systemverbrauch {w:0} W (Schwelle {c.T.PowerWarnW:0} W). Schätzung, keine Messung an der Steckdose.", w, c.T.PowerWarnW, true, "power")]
                : []);

        // Heuristik: nur während Spielen, nur Hinweis.
        Register("bottleneck", (c, _) =>
        {
            if (!c.GameActive) return [];
            var gpu = c.Frame.Gpus.FirstOrDefault()?.Load;
            var maxThread = Max(c.Frame.Cpu?.ThreadLoads ?? []);
            if (gpu is null || maxThread is null) return [];
            if (gpu < 75 && maxThread > 92)
                return [new AlertCandidate(AlertSeverity.Info, "Mögliche CPU-Limitierung",
                    $"GPU nur zu {gpu:0}% ausgelastet, während ein CPU-Thread bei {maxThread:0}% liegt. Hinweis, keine gesicherte Diagnose (auch FPS-Limit/V-Sync möglich).",
                    gpu, 75, true, "cpu")];
            if (gpu > 97)
                return [new AlertCandidate(AlertSeverity.Info, "GPU-Limit",
                    $"GPU bei {gpu:0}% – die Grafikkarte bestimmt die FPS. Das ist im Spielbetrieb normal.", gpu, 97, true, "gpu")];
            return [];
        });
    }
}
