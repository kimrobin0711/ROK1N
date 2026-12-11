using System.Text.RegularExpressions;
using Rok1n.Core.Models;
using Rok1n.Core.Sensors;

namespace Rok1n.Core.Thermal;

/// <summary>
/// Hardwareabhängige Temperaturgrenzen mit nachvollziehbarer Herkunft.
/// Rangfolge: Benutzer &gt; vom Bauteil selbst gemeldet (Sensor/SPD/NVMe) &gt; Herstellerangabe &gt; allgemeiner Richtwert.
/// Warnstufe = Grenze minus Abstand; kritisch = Grenze, ab der das Bauteil laut Hersteller drosselt bzw. abschaltet.
/// </summary>
public static class ThermalProfiles
{
    public const string AmdUrl7800X3D = "https://www.amd.com/en/products/processors/desktops/ryzen/7000-series/amd-ryzen-7-7800x3d.html";
    public const string AmdUrl = "https://www.amd.com/en/products/specifications/processors.html";
    public const string NvidiaUrl40 = "https://www.nvidia.com/de-de/geforce/graphics-cards/40-series/rtx-4070-family/";

    public sealed record CpuLimit(double TjMax, string Kind, string Source, string? Url);

    private static readonly (Regex rx, double tj, string label, string? url)[] Cpus =
    [
        (new(@"7800X3D", RegexOptions.IgnoreCase), 89, "AMD-Spezifikation Ryzen 7 7800X3D: max. Betriebstemperatur (TjMax) 89 °C", AmdUrl7800X3D),
        (new(@"79[05]0X3D", RegexOptions.IgnoreCase), 89, "AMD-Spezifikation Ryzen 9 7900X3D/7950X3D: TjMax 89 °C", AmdUrl),
        (new(@"9(800|850|900|950)X3D", RegexOptions.IgnoreCase), 95, "AMD-Spezifikation Ryzen 9000X3D: TjMax 95 °C", AmdUrl),
        (new(@"5[78]00X3D", RegexOptions.IgnoreCase), 90, "AMD-Spezifikation Ryzen 7 5700X3D/5800X3D: TjMax 90 °C", AmdUrl),
        (new(@"Ryzen \d (7|9)\d{3}X?\b", RegexOptions.IgnoreCase), 95, "AMD-Spezifikation Ryzen 7000/9000 (ohne X3D): TjMax 95 °C", AmdUrl),
    ];

    public static CpuLimit? CpuProfile(string? name, double? tjFromSensor)
    {
        if (tjFromSensor is { } tj and >= 60 and <= 125)
            return new(tj, "sensor", $"Von der CPU gemeldet (Abstand zu TjMax): {tj:0} °C", null);
        if (string.IsNullOrWhiteSpace(name)) return null;
        foreach (var (rx, t, label, url) in Cpus)
            if (rx.IsMatch(name)) return new(t, "hersteller", label, url);
        return null;
    }

    public static (double max, string source, string? url)? GpuProfile(string? name) =>
        name is not null && Regex.IsMatch(name, @"RTX 40\d0", RegexOptions.IgnoreCase)
            ? (90, "NVIDIA-Spezifikation GeForce RTX 40: max. GPU-Temperatur 90 °C (ab hier senkt der Treiber den Takt)", NvidiaUrl40)
            : null;

    public static (ThresholdSettings effective, IReadOnlyList<ThresholdInfo> sources) Resolve(
        SensorFrame f, ThresholdSettings baseT, IReadOnlyDictionary<string, TempOverride>? overrides)
    {
        var t = baseT.Clone();
        var list = new List<ThresholdInfo>();
        var def = new ThresholdSettings();

        void Set(string key, string label, double warn, double crit, string kind, string source, string? url, Action<double, double> apply)
        {
            if (overrides is not null && overrides.TryGetValue(key, out var o) && (o.Warn is not null || o.Critical is not null))
            {
                var w = o.Warn ?? warn; var c = o.Critical ?? crit;
                if (w < c) { warn = w; crit = c; kind = "benutzer"; source = $"Vom Benutzer festgelegt (automatisch wäre {source})"; url = null; }
            }
            apply(warn, crit);
            list.Add(new ThresholdInfo(key, label, warn, crit, "°C", kind, source, url));
        }

        // CPU
        var cpu = CpuProfile(f.Cpu?.Name, f.Cpu?.TjMaxFromSensor);
        if (cpu is not null)
            Set("cpu", "CPU", cpu.TjMax - 7, cpu.TjMax, cpu.Kind, cpu.Source, cpu.Url, (w, c) => { t.CpuTempWarn = w; t.CpuTempCritical = c; });
        else
            Set("cpu", "CPU", def.CpuTempWarn, def.CpuTempCritical, "richtwert", "Allgemeiner Richtwert – für diese CPU ist kein Profil hinterlegt", null, (w, c) => { t.CpuTempWarn = w; t.CpuTempCritical = c; });

        // GPU
        var gpuName = f.Gpus.FirstOrDefault()?.Name;
        if (GpuProfile(gpuName) is { } g)
            Set("gpu", "GPU", g.max - 7, g.max, "hersteller", g.source, g.url, (w, c) => { t.GpuTempWarn = w; t.GpuTempCritical = c; });
        else
            Set("gpu", "GPU", def.GpuTempWarn, def.GpuTempCritical, "richtwert", "Allgemeiner Richtwert – für diese GPU ist kein Profil hinterlegt", null, (w, c) => { t.GpuTempWarn = w; t.GpuTempCritical = c; });
        Set("hotspot", "GPU-Hotspot", def.GpuHotspotWarn, def.GpuHotspotCritical, "richtwert", "Allgemeiner Richtwert – Hersteller veröffentlichen keinen Hotspot-Grenzwert", null, (w, c) => { t.GpuHotspotWarn = w; t.GpuHotspotCritical = c; });
        Set("vram", "Grafikspeicher (VRAM)", def.VramTempWarn, def.VramTempCritical, "richtwert", "Allgemeiner Richtwert für GDDR6/GDDR6X – kein Herstellerwert für diese Karte", null, (w, c) => { t.VramTempWarn = w; t.VramTempCritical = c; });

        // RAM: Grenzwerte, die der Thermalsensor des Moduls selbst meldet
        if (f.Memory is { TempHighLimit: { } hi, TempCriticalLimit: { } cr })
            Set("ram", "Arbeitsspeicher", hi, cr, "modul", $"Vom Thermalsensor der RAM-Module gemeldet (High Limit {hi:0} °C, Critical High Limit {cr:0} °C)", null, (w, c) => { t.RamTempWarn = w; t.RamTempCritical = c; });
        else
            Set("ram", "Arbeitsspeicher", def.RamTempWarn, def.RamTempCritical, "richtwert", "Allgemeiner Richtwert – die Module melden keine Grenzwerte", null, (w, c) => { t.RamTempWarn = w; t.RamTempCritical = c; });

        // Laufwerke: niedrigste vom Laufwerk gemeldete Grenze (NVMe WCTEMP/CCTEMP)
        var sw = f.Storage.Where(s => s.WarnTempLimit is not null).Select(s => s.WarnTempLimit!.Value).DefaultIfEmpty().Min();
        var sc = f.Storage.Where(s => s.CriticalTempLimit is not null).Select(s => s.CriticalTempLimit!.Value).DefaultIfEmpty().Min();
        if (sw > 0 && sc > sw)
            Set("storage", "Laufwerke", sw, sc, "laufwerk", $"Vom Laufwerk gemeldet (Warning {sw:0} °C, Critical {sc:0} °C) – jedes Laufwerk wird mit seinen eigenen Grenzen bewertet", null, (w, c) => { t.StorageTempWarn = w; t.StorageTempCritical = c; });
        else
            Set("storage", "Laufwerke", def.StorageTempWarn, def.StorageTempCritical, "richtwert", "Allgemeiner Richtwert – die Laufwerke melden keine Grenzwerte", null, (w, c) => { t.StorageTempWarn = w; t.StorageTempCritical = c; });

        Set("vrm", "Spannungswandler (VRM)", def.VrmTempWarn, def.VrmTempCritical, "richtwert", "Allgemeiner Richtwert – abhängig von Mainboard und Bauteilen", null, (w, c) => { t.VrmTempWarn = w; t.VrmTempCritical = c; });
        Set("chipset", "Chipsatz", def.ChipsetTempWarn, def.ChipsetTempCritical, "richtwert", "Allgemeiner Richtwert – abhängig vom Mainboard", null, (w, c) => { t.ChipsetTempWarn = w; t.ChipsetTempCritical = c; });
        return (t, list);
    }

    /// <summary>Temperaturgrenzen der Versionen 1.0.x, die damals für alle Systeme galten.</summary>
    public static readonly Dictionary<string, (double warn, double crit)> LegacyDefaults = new()
    {
        ["cpu"] = (85, 95), ["gpu"] = (80, 88), ["hotspot"] = (95, 105), ["storage"] = (65, 75)
    };

    /// <summary>
    /// Migration auf Format 2: Alte Standardwerte werden verworfen (→ automatisch), selbst gesetzte Werte
    /// bleiben als Benutzer-Grenzwert erhalten.
    /// </summary>
    public static bool Migrate(Rok1nSettings s)
    {
        if (s.SchemaVersion >= 2) return false;
        var t = s.Thresholds;
        void Keep(string key, double w, double c)
        {
            var (lw, lc) = LegacyDefaults[key];
            if (Math.Abs(w - lw) > 0.01 || Math.Abs(c - lc) > 0.01) s.TemperatureOverrides[key] = new TempOverride { Warn = w, Critical = c };
        }
        Keep("cpu", t.CpuTempWarn, t.CpuTempCritical);
        Keep("gpu", t.GpuTempWarn, t.GpuTempCritical);
        Keep("hotspot", t.GpuHotspotWarn, t.GpuHotspotCritical);
        Keep("storage", t.StorageTempWarn, t.StorageTempCritical);
        var d = new ThresholdSettings();
        (t.CpuTempWarn, t.CpuTempCritical, t.GpuTempWarn, t.GpuTempCritical) = (d.CpuTempWarn, d.CpuTempCritical, d.GpuTempWarn, d.GpuTempCritical);
        (t.GpuHotspotWarn, t.GpuHotspotCritical, t.StorageTempWarn, t.StorageTempCritical) = (d.GpuHotspotWarn, d.GpuHotspotCritical, d.StorageTempWarn, d.StorageTempCritical);
        s.SchemaVersion = 2;
        return true;
    }

    public static readonly string[] Keys = ["cpu", "gpu", "hotspot", "vram", "ram", "storage", "vrm", "chipset"];
}
