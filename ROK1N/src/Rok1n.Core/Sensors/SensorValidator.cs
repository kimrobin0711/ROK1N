using Rok1n.Core.Models;

namespace Rok1n.Core.Sensors;

/// <summary>
/// Prüft Messwerte auf Plausibilität. Auffällige Werte werden NICHT verworfen, sondern sichtbar gekennzeichnet
/// und aus Health-Score, Warnungen und Wärmebild herausgehalten. Alle Regeln sind bewusst einfach und begründet:
///  • Ausreißer: Ein Mainboard-Eingang ohne eindeutige Rolle (z. B. „PCIe x1“, „Temperature #3“) liegt
///    ≥ 30 °C über dem Median aller übrigen Mainboard-Temperaturen → unbestätigt (Zuordnung stammt aus der generischen
///    Sensorchip-Belegung und kann je nach Board falsch sein; häufig unbelegter oder anders beschalteter Eingang).
///  • Statisch: Wert ändert sich 15 min lang nicht, während sich die CPU-Temperatur um ≥ 4 °C bewegt hat.
///  • Unplausibel: GPU-Hotspot deutlich unter der GPU-Kerntemperatur.
/// </summary>
public sealed class SensorValidator
{
    public const double OutlierDelta = 30, OutlierRelease = 20;
    public static readonly TimeSpan StaticWindow = TimeSpan.FromMinutes(15);

    private readonly HashSet<string> _outliers = new();
    private sealed class Track { public double Value; public DateTimeOffset Since; public double CpuMin = double.MaxValue, CpuMax = double.MinValue; }
    private readonly Dictionary<string, Track> _tracks = new();

    private static readonly string[] KnownRoles = ["CPU", "VRM", "MOS", "PCH", "Chipset", "FCH", "System", "Motherboard", "SoC"];
    public static bool HasKnownRole(string name) => KnownRoles.Any(r => name.Contains(r, StringComparison.OrdinalIgnoreCase));

    public (SensorFrame frame, IReadOnlyList<SensorFlag> flags) Validate(SensorFrame f, DateTimeOffset now)
    {
        var flags = new List<SensorFlag>();
        var cpuT = f.Cpu?.PackageTemp;
        var board = f.Board;
        if (board is not null)
        {
            var all = board.Temps.Concat(board.VrmTemps).Where(v => v.Value is not null).ToList();
            NamedValue Check(NamedValue v, bool vrm)
            {
                if (v.Value is not { } x) return v;
                string? reason = null, level = null;
                var key = "board:" + (v.Id ?? v.Name);
                if (!vrm && !HasKnownRole(v.Name))
                {
                    var others = all.Where(o => !ReferenceEquals(o, v) && o.Name != v.Name).Select(o => o.Value!.Value).OrderBy(o => o).ToList();
                    if (others.Count >= 2)
                    {
                        var median = others[others.Count / 2];
                        var was = _outliers.Contains(key);
                        if (x - median >= (was ? OutlierRelease : OutlierDelta)) { _outliers.Add(key); level = "unbestaetigt"; reason = $"liegt {x - median:0} °C über dem Median der übrigen Mainboard-Sensoren ({median:0} °C). Die Bezeichnung stammt aus der generischen Belegung des Sensorchips und ist für dieses Board nicht bestätigt – vermutlich unbelegter oder anders beschalteter Eingang"; }
                        else _outliers.Remove(key);
                    }
                }
                if (level is null && IsStatic(key, x, cpuT, now)) { level = "statisch"; reason = $"seit über {StaticWindow.TotalMinutes:0} min unverändert, obwohl sich die CPU-Temperatur deutlich bewegt hat"; }
                if (level is null) return v;
                flags.Add(new SensorFlag(key, "Mainboard", v.Name, x, "°C", level, $"{v.Name} {reason}.", v.Id));
                return v with { Flag = level == "unbestaetigt" ? "Unbestätigt – nicht bewertet" : "Statisch – nicht bewertet" };
            }
            board = board with { Temps = board.Temps.Select(v => Check(v, false)).ToList(), VrmTemps = board.VrmTemps.Select(v => Check(v, true)).ToList() };
        }

        var gpus = f.Gpus.Select(g =>
        {
            if (g.HotspotTemp is { } hs && g.Temp is { } t && hs < t - 3)
            {
                flags.Add(new SensorFlag($"gpu:{g.Id}:hotspot", "GPU", "GPU-Hotspot", hs, "°C", "auffaellig", $"Hotspot ({hs:0} °C) liegt unter der Kerntemperatur ({t:0} °C) – physikalisch unplausibel, wird nicht bewertet."));
                return g with { HotspotTemp = null };
            }
            return g;
        }).ToList();

        var mem = f.Memory;
        if (mem?.Temp is { } rt && IsStatic("ram:temp", rt, cpuT, now))
            flags.Add(new SensorFlag("ram:temp", "RAM", "Modultemperatur", rt, "°C", "statisch", $"RAM-Temperatur seit über {StaticWindow.TotalMinutes:0} min unverändert bei {rt:0.#} °C, obwohl sich die CPU-Temperatur bewegt hat – Wert wird angezeigt, aber nicht bewertet."));

        // Aufräumen: Tracks, die lange nicht gesehen wurden
        if (_tracks.Count > 200) _tracks.Clear();
        return (f with { Board = board, Gpus = gpus }, flags);
    }

    private bool IsStatic(string key, double v, double? cpuT, DateTimeOffset now)
    {
        if (!_tracks.TryGetValue(key, out var t) || Math.Abs(t.Value - v) > 0.001)
        {
            _tracks[key] = new Track { Value = v, Since = now };
            return false;
        }
        if (cpuT is { } c) { t.CpuMin = Math.Min(t.CpuMin, c); t.CpuMax = Math.Max(t.CpuMax, c); }
        return now - t.Since >= StaticWindow && t.CpuMax - t.CpuMin >= 4;
    }

    /// <summary>Wert nur verwenden, wenn er nicht gekennzeichnet ist.</summary>
    public static IEnumerable<NamedValue> Trusted(IEnumerable<NamedValue> values) => values.Where(v => v.Flag is null && v.Value is not null);
}
