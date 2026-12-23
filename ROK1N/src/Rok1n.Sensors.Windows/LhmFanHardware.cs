using LibreHardwareMonitor.Hardware;
using Rok1n.Core.Fans;

namespace Rok1n.Sensors.Windows;

/// <summary>
/// Steuerbare Lüfter- und Pumpenanschlüsse des Mainboards über LibreHardwareMonitor (Control-Sensoren des Super-I/O-Chips,
/// z. B. Nuvoton NCT6687D). Nur für den Expertenmodus und nur mit Adminrechten. Grafikkarten-Lüfter werden bewusst nicht gesteuert.
/// </summary>
internal sealed class LhmFanHardware(Func<IEnumerable<IHardware>> hardware) : IFanHardware
{
    private IEnumerable<(IHardware hw, ISensor control)> Controls()
    {
        foreach (var h in hardware())
        {
            if (h.HardwareType != HardwareType.Motherboard) continue;
            foreach (var sub in h.SubHardware)
                foreach (var s in sub.Sensors)
                    if (s.SensorType == SensorType.Control && s.Control is not null) yield return (sub, s);
        }
    }

    public IReadOnlyList<FanChannel> Channels() => Controls().Select(x =>
    {
        // Zugehöriger Drehzahlsensor: gleicher Index, „/control/n“ → „/fan/n“
        var fanId = x.control.Identifier.ToString().Replace("/control/", "/fan/");
        var rpm = x.hw.Sensors.FirstOrDefault(s => s.SensorType == SensorType.Fan && s.Identifier.ToString() == fanId)?.Value;
        var pct = x.control.Value;
        return new FanChannel(x.control.Identifier.ToString(), x.control.Name, FanRules.KindOf(x.control.Name),
            rpm is { } r && !float.IsNaN(r) ? Math.Round(r) : null, pct is { } p && !float.IsNaN(p) ? Math.Round(p, 1) : null);
    }).ToList();

    private ISensor Find(string id) => Controls().FirstOrDefault(x => x.control.Identifier.ToString() == id).control
        ?? throw new InvalidOperationException("Anschluss nicht gefunden: " + id);

    public void Set(string id, double percent)
    {
        var c = Find(id).Control!;
        var v = (float)Math.Clamp(percent, c.MinSoftwareValue, c.MaxSoftwareValue);
        c.SetSoftware(v);
    }

    public void Release(string id) => Find(id).Control!.SetDefault();

    public void ReleaseAll()
    {
        Exception? first = null;
        foreach (var (_, s) in Controls())
            try { s.Control!.SetDefault(); } catch (Exception ex) { first ??= ex; }
        if (first is not null) throw first;
    }

    internal static int ResetAllToBiosCore()
    {
        var computer = new Computer { IsMotherboardEnabled = true };
        try
        {
            computer.Open();
            var hw = new LhmFanHardware(() => computer.Hardware);
            var n = hw.Channels().Count;
            hw.ReleaseAll();
            return n;
        }
        finally { try { computer.Close(); } catch { } }
    }
}

/// <summary>Für den Wächterprozess: eigenes, minimales LibreHardwareMonitor öffnen und alle Mainboard-Lüfter an das BIOS zurückgeben.</summary>
public static class FanReset
{
    public static int ResetAllToBios() => LhmFanHardware.ResetAllToBiosCore();
}
