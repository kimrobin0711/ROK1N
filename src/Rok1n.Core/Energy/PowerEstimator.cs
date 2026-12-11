using Rok1n.Core.Models;
using Rok1n.Core.Sensors;

namespace Rok1n.Core.Energy;

/// <summary>
/// Gemessen werden nur Komponenten mit echtem Sensor (CPU-Package, GPU-Board-Power).
/// Der Gesamtverbrauch ist immer eine Schätzung:
///   (CPU + GPU + Pauschale für nicht gemessene Komponenten) / Netzteil-Wirkungsgrad [+ Monitor]
/// Ohne mindestens einen echten Messwert wird keine Schätzung erzeugt.
/// Bei Notebooks im Akkubetrieb ist die Entladerate ein echter Messwert des Gesamtsystems.
/// </summary>
public static class PowerEstimator
{
    public static PowerInfo Estimate(SensorFrame f, EnergySettings e)
    {
        var cpu = f.Cpu?.Power;
        var gpu = f.Gpus.Count == 0 ? null : f.Gpus.Aggregate<GpuInfo, double?>(null, (acc, g) => g.Power is { } p ? (acc ?? 0) + p : acc);
        double? measured = cpu is null && gpu is null ? null : (cpu ?? 0) + (gpu ?? 0);
        var battery = f.Os?.Battery;
        double? batteryRate = battery is { OnAc: false, RateW: { } r and > 0 } ? r : null;

        if (batteryRate is { } br)
            return new PowerInfo { CpuW = cpu, GpuW = gpu, MeasuredW = measured, EstimatedTotalW = br + (e.IncludeMonitor ? e.MonitorW : 0), BatteryRateW = br,
                EstimateMethod = "Akku-Entladerate (gemessen) – Gesamtsystem im Akkubetrieb" };

        if (measured is null)
            return new PowerInfo { EstimateMethod = "Keine Leistungssensoren verfügbar – keine Schätzung möglich" };

        var eff = Math.Clamp(e.PsuEfficiency, 0.5, 1.0);
        var total = (measured.Value + e.UnmeasuredBaseW) / eff + (e.IncludeMonitor ? e.MonitorW : 0);
        var parts = new List<string>();
        if (cpu is not null) parts.Add("CPU gemessen"); else parts.Add("CPU nicht messbar");
        if (gpu is not null) parts.Add("GPU gemessen"); else if (f.Gpus.Count > 0) parts.Add("GPU nicht messbar");
        parts.Add($"+{e.UnmeasuredBaseW:0} W Pauschale");
        parts.Add($"÷ {eff:0.00} Netzteil-Wirkungsgrad");
        if (e.IncludeMonitor) parts.Add($"+{e.MonitorW:0} W Monitor");
        return new PowerInfo { CpuW = cpu, GpuW = gpu, MeasuredW = measured, EstimatedTotalW = Math.Round(total, 1), EstimateMethod = "Schätzung: " + string.Join(", ", parts) };
    }
}
