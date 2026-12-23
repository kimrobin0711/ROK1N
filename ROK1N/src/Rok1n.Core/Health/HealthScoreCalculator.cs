using Rok1n.Core.Models;
using Rok1n.Core.Sensors;
using static Rok1n.Core.Util.MathUtil;

namespace Rok1n.Core.Health;

/// <summary>
/// Transparenter Health-Score. Jeder Faktor wird nur gewertet, wenn der zugehörige Sensor existiert.
/// Fehlende Sensoren ergeben keinen Abzug, sondern erscheinen als "nicht gewertet".
/// Score = 100 − Σ Abzüge (auf 0..100 begrenzt).
/// </summary>
public sealed class HealthScoreCalculator
{
    public HealthReport Calculate(SensorFrame f, ThresholdSettings t, IReadOnlyList<SensorFlag>? flags = null)
    {
        flags ??= [];
        var factors = new List<HealthFactor>();

        // CPU-Temperatur: ab (Warn − 10) linear bis Kritisch → max. 25 Punkte, darüber 35.
        var cpuT = f.Cpu?.PackageTemp ?? Max(f.Cpu?.Cores.Select(c => c.Temp) ?? []);
        factors.Add(TempFactor("cpu_temp", "CPU-Temperatur", cpuT, t.CpuTempWarn, t.CpuTempCritical, 25, 35));

        var gpu = f.Gpus.FirstOrDefault();
        factors.Add(TempFactor("gpu_temp", "GPU-Temperatur", gpu?.Temp, t.GpuTempWarn, t.GpuTempCritical, 25, 35));
        factors.Add(TempFactor("gpu_hotspot", "GPU-Hotspot", gpu?.HotspotTemp, t.GpuHotspotWarn, t.GpuHotspotCritical, 10, 15));

        // Throttling
        bool? throttle = null;
        if (f.Cpu?.Throttling is { } ct) throttle = ct;
        foreach (var g in f.Gpus)
            if (g.Throttling is { } gt) throttle = (throttle ?? false) || gt;
        factors.Add(throttle is null
            ? Skip("throttling", "Thermal Throttling", "Kein Throttling-Sensor verfügbar")
            : new HealthFactor("throttling", "Thermal Throttling", true, throttle.Value ? 1 : 0, null,
                throttle.Value ? 15 : 0, 15, throttle.Value ? "Drosselung aktiv" : "Keine Drosselung"));

        // RAM
        var ram = f.Memory?.Load;
        factors.Add(ram is null
            ? Skip("ram", "Arbeitsspeicher", "RAM-Auslastung nicht verfügbar")
            : new HealthFactor("ram", "Arbeitsspeicher", true, ram, "%",
                Ramp(ram.Value, Math.Min(80, t.RamLoadWarn - 5), t.RamLoadCritical, 15), 15,
                $"{ram:0}% belegt"));

        // Freier Speicherplatz (schlechtestes Laufwerk mit bekannter Kapazität)
        var disks = f.Storage.Where(s => s.CapacityGb > 0 && s.FreeGb is not null).ToList();
        if (disks.Count == 0) factors.Add(Skip("disk_free", "Freier Speicher", "Keine Volume-Informationen"));
        else
        {
            var worst = disks.MinBy(d => d.FreeGb!.Value / d.CapacityGb!.Value)!;
            var pct = worst.FreeGb!.Value / worst.CapacityGb!.Value * 100;
            var pen = Ramp(-pct, -(t.DiskFreePercentWarn + 5), -t.DiskFreePercentCritical, 12);
            factors.Add(new HealthFactor("disk_free", "Freier Speicher", true, Math.Round(pct, 1), "%", pen, 12,
                $"{worst.Name ?? worst.Model}: {pct:0.#}% frei"));
        }

        // SMART-Gesundheit
        var withHealth = f.Storage.Where(s => s.HealthPercent is not null || s.HealthStatus is not null).ToList();
        if (withHealth.Count == 0) factors.Add(Skip("smart", "Laufwerksgesundheit", "Keine SMART-Daten verfügbar"));
        else
        {
            double pen = 0; string detail = "Alle Laufwerke unauffällig"; double? worstPct = null;
            foreach (var s in withHealth)
            {
                double p = 0;
                if (s.HealthPercent is { } hp) { p = Ramp(-hp, -70, -10, 20); worstPct = worstPct is null ? hp : Math.Min(worstPct.Value, hp); }
                if (s.HealthStatus is "Warning" or "Caution") p = Math.Max(p, 10);
                if (s.HealthStatus is "Bad" or "Critical" or "Failed") p = 20;
                if (p > pen) { pen = p; detail = $"{s.Name ?? s.Model}: {(s.HealthPercent is { } h ? $"{h:0}%" : s.HealthStatus)}"; }
            }
            factors.Add(new HealthFactor("smart", "Laufwerksgesundheit", true, worstPct, "%", pen, 20, detail));
        }

        // Laufwerkstemperatur – jedes Laufwerk gegen seine eigenen (vom Laufwerk gemeldeten) Grenzen
        var diskTemps = f.Storage.Where(s => s.Temp is not null)
            .Select(s => (s, w: s.WarnTempLimit ?? t.StorageTempWarn, c: s.CriticalTempLimit ?? t.StorageTempCritical)).ToList();
        var worstDisk = diskTemps.Count > 0 ? diskTemps.MaxBy(x => x.s.Temp!.Value - x.w) : default;
        factors.Add(worstDisk.s is null ? Skip("storage_temp", "Laufwerkstemperatur", "Sensor nicht verfügbar")
            : TempFactor("storage_temp", "Laufwerkstemperatur", worstDisk.s.Temp, worstDisk.w, worstDisk.c, 8, 10));

        // Grafikspeicher, RAM-Module, Spannungswandler – nur unauffällige Messwerte
        factors.Add(TempFactor("vram_temp", "Grafikspeicher", Max(f.Gpus.Select(g => g.MemoryTemp)), t.VramTempWarn, t.VramTempCritical, 6, 8));
        var ramT = flags.Any(x => x.Key == "ram:temp") ? null : f.Memory?.Temp;
        factors.Add(TempFactor("ram_temp", "RAM-Module", ramT, t.RamTempWarn, t.RamTempCritical, 5, 8));
        var vrm = Max(SensorValidator.Trusted(f.Board?.VrmTemps ?? []).Select(v => v.Value));
        factors.Add(TempFactor("vrm_temp", "Spannungswandler", vrm, t.VrmTempWarn, t.VrmTempCritical, 5, 8));

        var total = factors.Sum(x => x.Penalty);
        var score = (int)Math.Round(Math.Clamp(100 - total, 0, 100));
        var coverage = Coverage(f, flags);

        // Ohne wichtige Sensoren (oder mit auffälligen Werten) darf die Note nicht „optimal“ suggerieren.
        string? cap = null;
        var missing = coverage.Items.Where(i => i.Important && i.State != "ok").Select(i => i.Label).ToList();
        if (missing.Count > 0) cap = $"Bewertung eingeschränkt – {string.Join(", ", missing)} {(missing.Count == 1 ? "fehlt oder ist auffällig" : "fehlen oder sind auffällig")}";
        if (cap is not null && score > 89) score = 89;
        var grade = score switch { >= 90 => "OPTIMAL", >= 75 => "STABIL", >= 50 => "ERHÖHT", _ => "KRITISCH" };
        return new HealthReport(score, grade, factors, factors.Count(x => x.Evaluated), factors.Count(x => !x.Evaluated)) { Coverage = coverage, CapReason = cap };
    }

    /// <summary>
    /// Sensor-Abdeckung: welcher Anteil der für dieses System erwartbaren Messgrößen liegt unauffällig vor?
    /// ok = 1 Punkt, auffällig = ½, fehlt = 0. Wichtige Größen begrenzen zusätzlich die Health-Note.
    /// </summary>
    public static SensorCoverage Coverage(SensorFrame f, IReadOnlyList<SensorFlag> flags)
    {
        var items = new List<CoverageItem>();
        void Add(string key, string label, bool present, bool important, bool flagged = false, string? detail = null) =>
            items.Add(new CoverageItem(key, label, !present ? "fehlt" : flagged ? "auffaellig" : "ok", important, detail));
        var gpu = f.Gpus.FirstOrDefault();
        Add("cpu_temp", "CPU-Temperatur", f.Cpu?.PackageTemp is not null, true);
        Add("cpu_load", "CPU-Auslastung", f.Cpu?.Load is not null, true);
        Add("cpu_clock", "CPU-Kerntakte", f.Cpu?.Cores.Any(c => c.Clock is not null) == true, false);
        Add("cpu_power", "CPU-Leistung", f.Cpu?.Power is not null, false);
        Add("gpu_temp", "GPU-Temperatur", gpu?.Temp is not null, gpu is not null);
        Add("gpu_load", "GPU-Auslastung", gpu?.Load is not null, false);
        Add("gpu_hotspot", "GPU-Hotspot", gpu?.HotspotTemp is not null, false, flags.Any(x => x.Component == "GPU"));
        Add("gpu_vram", "VRAM-Temperatur", gpu?.MemoryTemp is not null, false);
        Add("gpu_power", "GPU-Leistung", gpu?.Power is not null, false);
        Add("ram_load", "RAM-Belegung", f.Memory?.Load is not null, true);
        Add("ram_temp", "RAM-Temperatur", f.Memory?.Temp is not null, false, flags.Any(x => x.Key == "ram:temp"));
        Add("storage_temp", "Laufwerkstemperatur", f.Storage.Any(s => s.Temp is not null), false);
        Add("storage_health", "Laufwerksgesundheit (SMART)", f.Storage.Any(s => s.HealthPercent is not null || s.HealthStatus is not null), true);
        var boardFlags = flags.Count(x => x.Component == "Mainboard");
        Add("board_temps", "Mainboard-Temperaturen", f.Board?.Temps.Count > 0 || f.Board?.VrmTemps.Count > 0, false, boardFlags > 0,
            boardFlags > 0 ? $"{boardFlags} Sensor(en) unbestätigt" : null);
        Add("vrm", "Spannungswandler", f.Board?.VrmTemps.Count > 0, false);
        Add("fans", "Lüfterdrehzahlen", f.Board?.Fans.Count > 0 || gpu?.Fans.Count > 0, false);
        Add("fps", "FPS-Quelle (PresentMon)", f.Capabilities.PresentMon, false);
        var pts = items.Sum(i => i.State == "ok" ? 1 : i.State == "auffaellig" ? 0.5 : 0);
        return new SensorCoverage((int)Math.Round(pts / items.Count * 100), items.Count(i => i.State != "fehlt"), items.Count, items);
    }

    private static HealthFactor Skip(string key, string label, string why) =>
        new(key, label, false, null, null, 0, 0, why + " – nicht gewertet");

    private static HealthFactor TempFactor(string key, string label, double? v, double warn, double crit, double maxPen, double overPen)
    {
        if (v is null) return Skip(key, label, "Sensor nicht verfügbar");
        double pen = v.Value > crit ? overPen : Ramp(v.Value, warn - 10, crit, maxPen);
        var state = v.Value >= crit ? "kritisch" : v.Value >= warn ? "erhöht" : "im Rahmen";
        return new HealthFactor(key, label, true, Math.Round(v.Value, 1), "°C", Math.Round(pen, 2), overPen,
            $"{v:0.0} °C – {state} (Warnung {warn:0} / kritisch {crit:0} °C)");
    }
}
