using Rok1n.Core.Fans;

namespace Rok1n.Core.Demo;

/// <summary>Simulierte Lüfteranschlüsse für den Demo-Modus (keine Hardware). Drehzahl folgt der Vorgabe bzw. einer BIOS-Kurve.</summary>
public sealed class DemoFanHardware : IFanHardware
{
    private static readonly (string id, string name, double maxRpm)[] Defs =
    [
        ("/demo/control/0", "CPU Fan", 1800), ("/demo/control/1", "Pump Fan", 3200),
        ("/demo/control/2", "System Fan #1", 1400), ("/demo/control/3", "System Fan #2", 1400),
    ];
    private readonly Dictionary<string, double> _set = new();
    private readonly object _l = new();
    public Func<double> CpuTemp { get; set; } = () => 45;

    public IReadOnlyList<FanChannel> Channels()
    {
        lock (_l)
            return Defs.Select(d =>
            {
                // „BIOS“: 30 % bis 40 °C, 100 % bei 85 °C
                var bios = Math.Clamp(30 + (CpuTemp() - 40) * 70 / 45, 30, 100);
                if (d.name.StartsWith("Pump")) bios = 60;
                var p = _set.TryGetValue(d.id, out var v) ? v : bios;
                return new FanChannel(d.id, d.name, FanRules.KindOf(d.name), Math.Round(d.maxRpm * p / 100), Math.Round(p, 1));
            }).ToList();
    }
    public void Set(string id, double percent) { lock (_l) _set[id] = percent; }
    public void Release(string id) { lock (_l) _set.Remove(id); }
    public void ReleaseAll() { lock (_l) _set.Clear(); }
}
