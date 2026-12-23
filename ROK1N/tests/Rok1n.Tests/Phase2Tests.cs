using System.Globalization;
using Rok1n.Core.Health;
using Rok1n.Core.History;
using Rok1n.Core.Models;
using Rok1n.Core.Sensors;
using Rok1n.Core.Thermal;
using Rok1n.Core.Util;

namespace Rok1n.Tests;

/// <summary>Testdaten: echter Hardware-Lab-Export (Ryzen 7 7800X3D, RTX 4070 SUPER, MSI B650, Kingston DDR5/NVMe).</summary>
public static class LabCsv
{
    public static Dictionary<string, List<RawSensor>> Load()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Data", "lab-7800x3d-4070s.csv");
        var d = new Dictionary<string, List<RawSensor>>();
        foreach (var line in File.ReadLines(path).Skip(1))
        {
            var c = line.Split(';');
            if (c.Length < 8) continue;
            double? v = double.TryParse(c[3], NumberStyles.Float, CultureInfo.InvariantCulture, out var x) ? x : null;
            if (!d.TryGetValue(c[0], out var l)) d[c[0]] = l = new();
            l.Add(new RawSensor(c[1], c[2], v, $"{c[0]}/{c[1]}/{c[2]}"));
        }
        return d;
    }
}

public class SensorMappingTests
{
    private readonly Dictionary<string, List<RawSensor>> _lab = LabCsv.Load();

    [Fact]
    public void Ryzen_7800X3D_maps_to_8_cores_with_16_threads()
    {
        var cpu = SensorMapping.MapCpu("AMD Ryzen 7 7800X3D", _lab["AMD Ryzen 7 7800X3D"]);
        Assert.Equal(8, cpu.PhysicalCores);
        Assert.Equal(16, cpu.LogicalProcessors);
        Assert.Equal(2, cpu.ThreadsPerCore);
        Assert.Equal(8, cpu.Cores.Count);
        Assert.All(cpu.Cores, c => Assert.Equal(2, c.Threads!.Count));
        Assert.Equal(new double?[] { 53.12, 21.88 }, cpu.Cores[0].Threads);
        Assert.Equal(37.5, cpu.Cores[0].Load);
        Assert.Equal(45.88, cpu.PackageTemp);
        Assert.Equal(4850, cpu.Cores[0].Clock);           // gemeldet
        Assert.Equal(1468.5, cpu.Cores[0].EffectiveClock); // effektiv
        Assert.Equal(665, cpu.AvgEffectiveClock);
        Assert.Equal(0.54, cpu.Cores[0].Voltage);           // VID
        Assert.Single(cpu.CcdTemps);
        Assert.Null(cpu.TjMaxFromSensor);
    }

    [Fact]
    public void Ram_temperature_ignores_spd_limits()
    {
        var mods = _lab.Where(kv => kv.Key.StartsWith("Kingston - KF")).Select(kv => (kv.Key, (IReadOnlyList<RawSensor>)kv.Value));
        var m = SensorMapping.MapMemoryModules(mods);
        Assert.Equal(30, m.Temp);              // echte DIMM-Temperatur, nicht 85 °C
        Assert.Equal(55, m.HighLimit);
        Assert.Equal(85, m.CriticalLimit);
        Assert.Equal(2, m.Dimms.Count);
        Assert.True(SensorMapping.IsLimitSensor("Temperature", "Thermal Sensor Critical High Limit"));
        Assert.True(SensorMapping.IsLimitSensor("Temperature", "Temperature Sensor Resolution"));
        Assert.False(SensorMapping.IsLimitSensor("Temperature", "DIMM #1"));
    }

    [Fact]
    public void Nvme_uses_composite_and_drive_limits()
    {
        var t = SensorMapping.MapStorageTemps(_lab["KINGSTON SNV2S1000G"]);
        Assert.Equal(30, t.Temp);
        Assert.Equal(76, t.WarnLimit);
        Assert.Equal(78, t.CriticalLimit);
    }

    [Fact]
    public void Board_hides_unconnected_inputs_and_counts_silent_fans()
    {
        var b = SensorMapping.MapBoard(_lab["Nuvoton NCT6687D"]);
        Assert.DoesNotContain(b.Temps, x => x.Name == "M2 #1");        // 0 °C = unbelegt
        Assert.Contains(b.Temps, x => x.Name == "PCIe x1");             // wird angezeigt …
        Assert.Single(b.Vrm);
        Assert.Equal(3, b.Fans.Count);                                  // CPU, Pumpe, System Fan #3
        Assert.Equal(5, b.SilentFans);
    }

    [Fact]
    public void Pcie_x1_outlier_is_flagged_not_discarded()
    {
        var b = SensorMapping.MapBoard(_lab["Nuvoton NCT6687D"]);
        var frame = new SensorFrame { Board = new BoardInfo { Temps = b.Temps, VrmTemps = b.Vrm } };
        var (f, flags) = new SensorValidator().Validate(frame, DateTimeOffset.UtcNow);
        var flag = Assert.Single(flags);                                // … aber nur dieser eine Wert ist auffällig
        Assert.Equal("PCIe x1", flag.Sensor);
        Assert.Equal("unbestaetigt", flag.Level);
        Assert.Equal(86.5, f.Board!.Temps.Single(t => t.Name == "PCIe x1").Value);
        Assert.NotNull(f.Board.Temps.Single(t => t.Name == "PCIe x1").Flag);
        Assert.All(f.Board.Temps.Where(t => t.Name != "PCIe x1"), t => Assert.Null(t.Flag));
    }

    [Fact]
    public void Static_sensor_is_flagged_after_window()
    {
        var v = new SensorValidator(); var t0 = DateTimeOffset.UtcNow;
        IReadOnlyList<SensorFlag> flags = [];
        for (int i = 0; i <= 16; i++)
        {
            var f = new SensorFrame { Cpu = new CpuInfo { PackageTemp = 45 + i % 6 }, Board = new BoardInfo { Temps = [new("System", 30 + i % 3, "°C"), new("Temperature #2", 52.85, "°C")] } };
            flags = v.Validate(f, t0.AddMinutes(i)).flags;
        }
        Assert.Contains(flags, x => x.Sensor == "Temperature #2" && x.Level == "statisch");
    }
}

public class ProcessorTopologyTests
{
    [Fact]
    public void Sorts_numerically_and_ignores_total_in_any_case()
    {
        var ordered = ProcessorTopology.OrderLogicalInstances(["0,_total", "0,10", "0,2", "_Total", "1,0", "0,0", "1,_Total", "0,1", "garbage"]);
        Assert.Equal(["0,0", "0,1", "0,2", "0,10", "1,0"], ordered);
    }

    [Theory]
    [InlineData(16, 8, 2)]
    [InlineData(8, 8, 1)]
    [InlineData(20, 14, 1)] // Hybrid-CPU (P-Kerne mit HT, E-Kerne ohne): keine gleichmäßige Aufteilung
    public void Threads_per_core(int logical, int physical, int expected) =>
        Assert.Equal(expected, ProcessorTopology.ThreadsPerCore(logical, physical));
}

public class ThermalProfileTests
{
    private static SensorFrame Rig() => new()
    {
        Cpu = new CpuInfo { Name = "AMD Ryzen 7 7800X3D" }, Gpus = [new GpuInfo { Id = "g", Name = "NVIDIA GeForce RTX 4070 SUPER" }],
        Memory = new MemoryInfo { TempHighLimit = 55, TempCriticalLimit = 85 },
        Storage = [new StorageInfo { Id = "d", WarnTempLimit = 76, CriticalTempLimit = 78 }]
    };

    [Fact]
    public void Uses_hardware_specific_limits_with_sources()
    {
        var (t, src) = ThermalProfiles.Resolve(Rig(), new ThresholdSettings(), null);
        Assert.Equal(89, t.CpuTempCritical);
        Assert.Equal(82, t.CpuTempWarn);
        Assert.Equal(90, t.GpuTempCritical);
        Assert.Equal((55, 85), (t.RamTempWarn, t.RamTempCritical));
        Assert.Equal((76, 78), (t.StorageTempWarn, t.StorageTempCritical));
        Assert.Equal("hersteller", src.Single(s => s.Key == "cpu").Kind);
        Assert.Contains("amd.com", src.Single(s => s.Key == "cpu").SourceUrl);
        Assert.Equal("modul", src.Single(s => s.Key == "ram").Kind);
        Assert.Equal("richtwert", src.Single(s => s.Key == "vrm").Kind);
    }

    [Theory]
    [InlineData("AMD Ryzen 7 9800X3D", 95)]
    [InlineData("AMD Ryzen 9 7950X3D", 89)]
    [InlineData("AMD Ryzen 7 5800X3D", 90)]
    [InlineData("AMD Ryzen 7 7700X", 95)]
    [InlineData("AMD Ryzen 9 9950X", 95)]
    public void Known_cpus(string name, double tj) => Assert.Equal(tj, ThermalProfiles.CpuProfile(name, null)!.TjMax);

    [Fact]
    public void Unknown_cpu_falls_back_to_labeled_guideline_and_intel_uses_sensor()
    {
        Assert.Null(ThermalProfiles.CpuProfile("Intel Core i7-12700K", null));
        Assert.Equal("sensor", ThermalProfiles.CpuProfile("Intel Core i7-12700K", 100)!.Kind);
        var (_, src) = ThermalProfiles.Resolve(new SensorFrame { Cpu = new CpuInfo { Name = "Unbekannt" } }, new ThresholdSettings(), null);
        Assert.Equal("richtwert", src.Single(s => s.Key == "cpu").Kind);
    }

    [Fact]
    public void User_override_wins_and_is_labeled()
    {
        var ov = new Dictionary<string, TempOverride> { ["cpu"] = new() { Warn = 80, Critical = 87 } };
        var (t, src) = ThermalProfiles.Resolve(Rig(), new ThresholdSettings(), ov);
        Assert.Equal((80, 87), (t.CpuTempWarn, t.CpuTempCritical));
        Assert.Equal("benutzer", src.Single(s => s.Key == "cpu").Kind);
    }

    [Fact]
    public void Migration_drops_legacy_defaults_and_keeps_custom_values()
    {
        var s = new Rok1nSettings();
        s.Thresholds.CpuTempWarn = 85; s.Thresholds.CpuTempCritical = 95;     // alter Standard → automatisch
        s.Thresholds.GpuTempWarn = 75; s.Thresholds.GpuTempCritical = 84;     // selbst gesetzt → bleibt
        s.Thresholds.GpuHotspotWarn = 95; s.Thresholds.GpuHotspotCritical = 105;
        s.Thresholds.StorageTempWarn = 65; s.Thresholds.StorageTempCritical = 75;
        Assert.True(ThermalProfiles.Migrate(s));
        Assert.False(s.TemperatureOverrides.ContainsKey("cpu"));
        Assert.Equal(75, s.TemperatureOverrides["gpu"].Warn);
        Assert.Equal(2, s.SchemaVersion);
        Assert.False(ThermalProfiles.Migrate(s));
    }

    [Fact]
    public void Health_is_not_optimal_when_cpu_temperature_is_missing()
    {
        var f = new SensorFrame { Cpu = new CpuInfo { Load = 5 }, Gpus = [new GpuInfo { Id = "g", Temp = 40 }], Memory = new MemoryInfo { Load = 30 }, Storage = [new StorageInfo { Id = "d", HealthPercent = 98 }] };
        var r = new HealthScoreCalculator().Calculate(f, new ThresholdSettings());
        Assert.Equal("STABIL", r.Grade);
        Assert.Contains("CPU-Temperatur", r.CapReason);
    }
}

public class FrameStatisticsTests
{
    [Fact]
    public void Lows_come_from_frametime_percentiles()
    {
        var h = new FrameTimeHistogram();
        h.AddRange(Enumerable.Repeat(10.0, 990));
        h.AddRange(Enumerable.Repeat(40.0, 10));
        Assert.Equal(1000, h.Count);
        Assert.Equal(100, h.LowFps(0.01)!.Value, 0);    // P99 = 10 ms (990. von 1000 Frames)
        Assert.Equal(25, h.LowFps(0.001)!.Value, 0);    // P99,9 = 40 ms
        Assert.Equal(1000 / 10.3, h.AverageFps!.Value, 1); // Frames / Gesamtzeit
    }

    [Fact]
    public void Very_long_frames_are_kept_in_overflow()
    {
        var h = new FrameTimeHistogram();
        h.AddRange(Enumerable.Repeat(5.0, 99));
        h.Add(800);
        Assert.Equal(800, h.Percentile(1.0));
        Assert.Equal(800, h.MaxFrameMs);
    }
}

public class EnergyRecordingTests : IDisposable
{
    private readonly string _db = Path.Combine(Path.GetTempPath(), $"rok1n-en-{Guid.NewGuid():N}.db");
    public void Dispose() { Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools(); try { File.Delete(_db); } catch { } }

    [Fact]
    public void Unknown_power_is_not_recorded_as_zero()
    {
        using var h = new HistoryStore(_db, new HistorySettings());
        var t = DateTimeOffset.UtcNow;
        for (int i = 0; i < 60; i++) h.RecordEnergy(t.AddSeconds(i), 1, null, i < 30 ? 360 : null, false);
        var b = Assert.Single(h.QueryEnergy(t.AddHours(-1), t.AddHours(1), 3600));
        Assert.Equal(30, b.RecordedSeconds);   // nur Sekunden mit Schätzwert
        Assert.Equal(3, b.EstimatedWh, 3);     // 360 W × 30 s
        Assert.Equal(0, b.MeasuredSeconds);    // Messwert nie verfügbar → unbekannt, nicht 0 Wh gemessen
    }
}

public class PcieAlertTests
{
    private static SensorFrame Gpu(int width, double load, double power, double clock) => new()
    {
        Gpus = [new GpuInfo { Id = "g", Name = "RTX 4070 SUPER", Load = load, Power = power, PowerLimit = 220, CoreClock = clock, Pcie = new PcieInfo(4, width, 4, 16) }]
    };

    [Fact]
    public void Reduced_link_under_load_raises_hint_after_sustain_but_idle_does_not()
    {
        var engine = new Rok1n.Core.Alerts.AlertEngine(); var t = DateTimeOffset.UtcNow; var th = new ThresholdSettings();
        IReadOnlyList<Alert> a = [];
        for (int i = 0; i <= 10; i++) a = engine.Evaluate(new Rok1n.Core.Alerts.AlertContext(Gpu(1, 30, 30, 630), th, null, false), t.AddSeconds(i));
        Assert.DoesNotContain(a, x => x.RuleKey == "pcie_link");            // Leerlauf: x1 ist normal
        for (int i = 11; i <= 25; i++) a = engine.Evaluate(new Rok1n.Core.Alerts.AlertContext(Gpu(1, 80, 106, 2900), th, null, true), t.AddSeconds(i));
        var hit = Assert.Single(a, x => x.RuleKey == "pcie_link");           // echter Fall: 80 %, 106 W, 2,9 GHz, x1
        Assert.True(hit.IsHeuristic);
    }
}

public class GpuOrderingTests
{
    [Theory]
    [InlineData("AMD Radeon(TM) Graphics", "AMD", 1024, false, true)]
    [InlineData("AMD Radeon 780M Graphics", "AMD", 512, false, true)]
    [InlineData("AMD Radeon RX 7800 XT", "AMD", 16384, false, false)]
    [InlineData("Intel(R) UHD Graphics 770", "Intel", 128, false, true)]
    [InlineData("Intel(R) Arc(TM) A770 Graphics", "Intel", 16384, false, false)]
    [InlineData("NVIDIA GeForce RTX 4070 SUPER", "NVIDIA", 12282, true, false)]
    public void Erkennt_Prozessorgrafik(string name, string vendor, double vram, bool nvml, bool expected) =>
        Assert.Equal(expected, GpuOrdering.IsIntegrated(name, vendor, vram, nvml));

    [Fact]
    public void Dedizierte_Karte_steht_vor_iGPU()
    {
        // Reihenfolge wie von LHM gemeldet, nachdem das BIOS-Update die iGPU aktiviert hat.
        var gpus = new[]
        {
            new GpuInfo { Id = "gpu0", Name = "AMD Radeon(TM) Graphics", Vendor = "AMD", MemoryTotalMb = 1024, Integrated = true },
            new GpuInfo { Id = "gpu1", Name = "NVIDIA GeForce RTX 4070 SUPER", Vendor = "NVIDIA", MemoryTotalMb = 12282 },
        };
        var o = GpuOrdering.Order(gpus);
        Assert.Equal("NVIDIA GeForce RTX 4070 SUPER", o[0].Name);
        Assert.Equal("gpu0", o[0].Id);
        Assert.Equal("gpu1", o[1].Id);
        Assert.True(o[1].Integrated);
    }
}

public class InstallPayloadTests
{
    private static MemoryStream Zip(params (string name, string content)[] entries)
    {
        var ms = new MemoryStream();
        using (var z = new System.IO.Compression.ZipArchive(ms, System.IO.Compression.ZipArchiveMode.Create, true))
            foreach (var (n, c) in entries) { using var w = new StreamWriter(z.CreateEntry(n).Open()); w.Write(c); }
        ms.Position = 0; return ms;
    }

    [Fact]
    public void Entpackt_ohne_Wurzelordner_und_laesst_Benutzerdaten_unberuehrt()
    {
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-setup-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(dir, "data"));
        File.WriteAllText(Path.Combine(dir, "data", "settings.json"), "meins");
        File.WriteAllText(Path.Combine(dir, "ROK1N.exe"), "alt");
        Directory.CreateDirectory(Path.Combine(dir, "tools"));
        File.WriteAllText(Path.Combine(dir, "tools", "PresentMon.exe"), "pm");
        try
        {
            // Unveränderte Datei bleibt unangetastet, auch wenn sie gerade geöffnet ist (z. B. laufendes PresentMon)
            using var locked = new FileStream(Path.Combine(dir, "tools", "PresentMon.exe"), FileMode.Open, FileAccess.Read, FileShare.Read);
            var (n, same) = Rok1n.Core.Setup.InstallPayload.Extract(Zip(("ROK1N/ROK1N.exe", "neu"), ("ROK1N/tools/PresentMon.exe", "pm"), ("ROK1N/data/settings.json", "fremd")), dir);
            Assert.Equal(1, n);
            Assert.Equal(1, same);
            Assert.Equal("neu", File.ReadAllText(Path.Combine(dir, "ROK1N.exe")));
            Assert.Equal("pm", File.ReadAllText(Path.Combine(dir, "tools", "PresentMon.exe")));
            Assert.Equal("meins", File.ReadAllText(Path.Combine(dir, "data", "settings.json")));
            Assert.Empty(Directory.GetFiles(dir, "*.setup-tmp", SearchOption.AllDirectories));
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public void Lehnt_Pfade_ausserhalb_des_Ziels_ab()
    {
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-setup-" + Guid.NewGuid().ToString("N"));
        try { Assert.Throws<InvalidDataException>(() => Rok1n.Core.Setup.InstallPayload.Extract(Zip(("a/../../boese.txt", "x"), ("b/ok.txt", "y")), dir)); }
        finally { if (Directory.Exists(dir)) Directory.Delete(dir, true); }
    }

    [Fact]
    public void Desktop_Einstellungen_werden_ergaenzt_nicht_ersetzt()
    {
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-setup-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, "desktop.json"), "{\"CinemaScreen\":1,\"PanelVisible\":false}");
        try
        {
            Rok1n.Core.Setup.InstallPayload.MergeDesktopSettings(dir, new Dictionary<string, System.Text.Json.Nodes.JsonNode?> { ["PanelVisible"] = true });
            var j = System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(Path.Combine(dir, "desktop.json")))!;
            Assert.Equal(1, (int)j["CinemaScreen"]!);
            Assert.True((bool)j["PanelVisible"]!);
        }
        finally { Directory.Delete(dir, true); }
    }
}
