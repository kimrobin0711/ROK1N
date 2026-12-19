using System.Text.RegularExpressions;
using LibreHardwareMonitor.Hardware;
using Rok1n.Core.Models;
using Rok1n.Core.Sensors;

namespace Rok1n.Sensors.Windows;

/// <summary>
/// Liest LibreHardwareMonitor aus. Schreibzugriffe (ISensor.Control) gibt es nur in LhmFanHardware für den Expertenmodus Lüfter.
/// Ordnet die Sensoren anhand der LHM-Namenskonventionen den RØK1N-Modellen zu.
/// </summary>
internal sealed class LhmReader : IDisposable
{
    private readonly Computer _computer;
    private readonly UpdateVisitor _visitor = new();
    public bool Opened { get; }
    public string? Error { get; }
    public event EventHandler<string>? Changed;

    public LhmReader()
    {
        _computer = new Computer
        {
            IsCpuEnabled = true, IsGpuEnabled = true, IsMemoryEnabled = true, IsMotherboardEnabled = true,
            IsControllerEnabled = true, IsStorageEnabled = true, IsNetworkEnabled = false, IsBatteryEnabled = true,
            IsPsuEnabled = true, IsPowerMonitorEnabled = true
        };
        try
        {
            _computer.Open();
            _computer.HardwareAdded += h => Changed?.Invoke(this, $"+{h.Name}");
            _computer.HardwareRemoved += h => Changed?.Invoke(this, $"-{h.Name}");
            Opened = true;
        }
        catch (Exception ex) { Error = ex.Message; }
    }

    /// <summary>
    /// RAM-Module (SPD über SMBus) und Laufwerke (SMART) sind langsame Busse und ändern ihre Temperatur nur langsam
    /// → nur alle 5 s abfragen. Jede Komponente wird einzeln gemessen; über 1 s landet sie im Protokoll.
    /// </summary>
    private sealed class UpdateVisitor : IVisitor
    {
        public static readonly TimeSpan SlowInterval = TimeSpan.FromSeconds(5);
        private readonly Dictionary<string, DateTime> _last = new();
        public void VisitComputer(IComputer computer) => computer.Traverse(this);
        public void VisitHardware(IHardware hardware)
        {
            var slow = hardware.HardwareType is HardwareType.Storage || hardware.HardwareType is HardwareType.Memory && !hardware.Name.Contains("Memory", StringComparison.OrdinalIgnoreCase) && hardware.Sensors.Any(s => s.SensorType == SensorType.Temperature);
            var key = hardware.Identifier.ToString();
            if (slow && _last.TryGetValue(key, out var t) && DateTime.UtcNow - t < SlowInterval) return;
            _last[key] = DateTime.UtcNow;
            var sw = System.Diagnostics.Stopwatch.StartNew(); var started = DateTime.UtcNow;
            try { hardware.Update(); } catch { /* einzelne Geräte dürfen fehlschlagen */ }
            if (sw.Elapsed.TotalSeconds > 1 && !Rok1n.Core.Util.PowerEvents.SpannedSleep(started))
                Rok1n.Core.Util.Log.Warn($"LibreHardwareMonitor: {hardware.HardwareType} „{hardware.Name}“ brauchte {sw.Elapsed.TotalSeconds:0.0} s", $"lhm|{key}");
            foreach (var s in hardware.Sensors) s.ValuesTimeWindow = TimeSpan.Zero; // keine interne LHM-Historie → spart RAM
            foreach (var sub in hardware.SubHardware) sub.Accept(this);
        }
        public void VisitSensor(ISensor sensor) { }
        public void VisitParameter(IParameter parameter) { }
    }

    public void Update() { if (Opened) _computer.Accept(_visitor); }

    public IEnumerable<(IHardware hw, ISensor s)> AllSensors()
    {
        if (!Opened) yield break;
        foreach (var h in _computer.Hardware)
        {
            foreach (var s in h.Sensors) yield return (h, s);
            foreach (var sub in h.SubHardware)
                foreach (var s in sub.Sensors) yield return (sub, s);
        }
    }

    public IList<IHardware> Hardware => Opened ? _computer.Hardware : [];

    private static double? V(ISensor? s) => s?.Value is { } v && !float.IsNaN(v) ? Math.Round(v, 2) : null;
    private static ISensor? Find(IHardware h, SensorType t, params string[] names)
    {
        foreach (var n in names)
        {
            var s = h.Sensors.FirstOrDefault(x => x.SensorType == t && string.Equals(x.Name, n, StringComparison.OrdinalIgnoreCase));
            if (s is not null) return s;
        }
        return null;
    }
    private static IEnumerable<ISensor> Of(IHardware h, SensorType t) => h.Sensors.Where(s => s.SensorType == t);

    private static RawSensor Raw(ISensor s) => new(s.SensorType.ToString(), s.Name, V(s), s.Identifier.ToString());
    private static List<RawSensor> RawOf(IHardware h) => h.Sensors.Select(Raw).ToList();

    public CpuInfo? ReadCpu()
    {
        var h = Hardware.FirstOrDefault(x => x.HardwareType == HardwareType.Cpu);
        return h is null ? null : SensorMapping.MapCpu(h.Name, RawOf(h));
    }

    public sealed record LhmGpu(string Name, string Vendor, double? Temp, double? Hotspot, double? MemTemp, double? Load, double? MemUsed, double? MemTotal,
        double? CoreClock, double? MemClock, double? Power, double? Voltage, IReadOnlyList<FanInfo> Fans, double? VideoEngine);

    public IReadOnlyList<LhmGpu> ReadGpus()
    {
        var list = new List<LhmGpu>();
        foreach (var h in Hardware.Where(x => x.HardwareType is HardwareType.GpuNvidia or HardwareType.GpuAmd or HardwareType.GpuIntel))
        {
            var fanRpm = Of(h, SensorType.Fan).ToList();
            var fanCtl = Of(h, SensorType.Control).ToList();
            var fans = new List<FanInfo>();
            for (int i = 0; i < Math.Max(fanRpm.Count, fanCtl.Count); i++)
                fans.Add(new FanInfo($"Lüfter {i + 1}", i < fanRpm.Count ? V(fanRpm[i]) : null, i < fanCtl.Count ? V(fanCtl[i]) : null));
            list.Add(new LhmGpu(h.Name,
                h.HardwareType switch { HardwareType.GpuNvidia => "NVIDIA", HardwareType.GpuAmd => "AMD", _ => "Intel" },
                V(Find(h, SensorType.Temperature, "GPU Core")),
                V(Find(h, SensorType.Temperature, "GPU Hot Spot", "GPU Hotspot")),
                V(Find(h, SensorType.Temperature, "GPU Memory Junction", "GPU Memory")),
                V(Find(h, SensorType.Load, "GPU Core", "D3D 3D")),
                V(Find(h, SensorType.SmallData, "GPU Memory Used", "D3D Dedicated Memory Used")),
                V(Find(h, SensorType.SmallData, "GPU Memory Total", "D3D Dedicated Memory Total")),
                V(Find(h, SensorType.Clock, "GPU Core")),
                V(Find(h, SensorType.Clock, "GPU Memory")),
                V(Find(h, SensorType.Power, "GPU Package", "GPU Power", "GPU Core")),
                V(Find(h, SensorType.Voltage, "GPU Core")),
                fans,
                V(Find(h, SensorType.Load, "GPU Video Engine"))));
        }
        return list;
    }

    public (double? used, double? avail, double? load, SensorMapping.MemoryTemps temps) ReadMemory()
    {
        double? used = null, avail = null, load = null;
        var modules = new List<(string, IReadOnlyList<RawSensor>)>();
        foreach (var h in Hardware.Where(x => x.HardwareType == HardwareType.Memory))
        {
            if (h.Name.Contains("Virtual", StringComparison.OrdinalIgnoreCase)) continue;
            used ??= V(Find(h, SensorType.Data, "Memory Used")) is { } u ? u * 1024 : null;
            avail ??= V(Find(h, SensorType.Data, "Memory Available")) is { } a ? a * 1024 : null;
            load ??= V(Find(h, SensorType.Load, "Memory"));
            // Einzelmodule (DDR5-SPD) liefern neben der Temperatur auch Grenzwerte – Zuordnung in SensorMapping.
            if (h.Sensors.Any(s => s.SensorType == SensorType.Temperature)) modules.Add((h.Name, RawOf(h)));
            foreach (var sub in h.SubHardware) modules.Add((sub.Name, RawOf(sub)));
        }
        return (used, avail, load, SensorMapping.MapMemoryModules(modules));
    }

    public sealed record LhmDisk(string Name, SensorMapping.StorageTemps Temps, double? HealthPercent, double? ReadBps, double? WriteBps, double? Activity,
        double? DataReadGb, double? DataWrittenGb, double? PowerOnHours, IReadOnlyList<SmartAttribute> Smart);

    public IReadOnlyList<LhmDisk> ReadStorage()
    {
        var list = new List<LhmDisk>();
        foreach (var h in Hardware.Where(x => x.HardwareType == HardwareType.Storage))
        {
            var spare = V(Find(h, SensorType.Level, "Available Spare"));
            var used = V(Find(h, SensorType.Level, "Percentage Used"));
            var life = V(Find(h, SensorType.Level, "Remaining Life", "Life"));
            double? health = life ?? (used is { } u ? Math.Max(0, 100 - u) : null);
            var smart = new List<SmartAttribute>();
            foreach (var s in h.Sensors.Where(s => s.SensorType is SensorType.Level or SensorType.Factor or SensorType.Data && !s.Name.StartsWith("Data ")))
            {
                var warn = s.Name switch
                {
                    "Available Spare" => V(s) < V(Find(h, SensorType.Level, "Available Spare Threshold")) + 5,
                    "Media Errors" or "Reallocated Sectors Count" or "Current Pending Sector Count" or "Uncorrectable Sector Count" => V(s) > 0,
                    _ => false
                };
                smart.Add(new SmartAttribute(s.Name, V(s), s.SensorType == SensorType.Level ? "%" : "", warn));
            }
            list.Add(new LhmDisk(h.Name,
                SensorMapping.MapStorageTemps(RawOf(h)),
                health,
                V(Find(h, SensorType.Throughput, "Read Rate")), V(Find(h, SensorType.Throughput, "Write Rate")),
                V(Find(h, SensorType.Load, "Total Activity")),
                V(Find(h, SensorType.Data, "Data Read")), V(Find(h, SensorType.Data, "Data Written")),
                V(Find(h, SensorType.TimeSpan, "Power On Time", "Power-On Hours")) is { } poh ? Math.Round(poh / 3600, 0) : null,
                smart));
        }
        return list;
    }

    public SensorMapping.BoardSensors ReadBoard()
    {
        var raw = new List<RawSensor>();
        foreach (var h in Hardware.Where(x => x.HardwareType is HardwareType.Motherboard or HardwareType.Cooler or HardwareType.EmbeddedController))
            foreach (var hw in h.SubHardware.Prepend(h)) raw.AddRange(RawOf(hw));
        return SensorMapping.MapBoard(raw);
    }

    public (double? charge, double? rateW, double? design, double? full, double? wear) ReadBattery()
    {
        var h = Hardware.FirstOrDefault(x => x.HardwareType == HardwareType.Battery);
        if (h is null) return default;
        var rate = V(Find(h, SensorType.Power, "Discharge Rate", "Charge/Discharge Rate"));
        return (V(Find(h, SensorType.Level, "Charge Level")), rate is { } r ? Math.Abs(r) : null,
            V(Find(h, SensorType.Energy, "Designed Capacity")), V(Find(h, SensorType.Energy, "Fully-Charged Capacity", "Full Charged Capacity")),
            V(Find(h, SensorType.Level, "Degradation Level")));
    }

    public IReadOnlyList<SensorReading> ReadAll()
    {
        var list = new List<SensorReading>();
        foreach (var (h, s) in AllSensors())
        {
            var flag = SensorMapping.IsLimitSensor(s.SensorType.ToString(), s.Name) ? "Grenzwert – kein Messwert" : null;
            list.Add(new SensorReading(s.Identifier.ToString(), h.Name, h.HardwareType.ToString(), s.SensorType.ToString(), s.Name, V(s), null, null, null, Unit(s.SensorType), flag));
        }
        return list;
    }

    public static string Unit(SensorType t) => t switch
    {
        SensorType.Voltage => "V", SensorType.Current => "A", SensorType.Power => "W", SensorType.Clock => "MHz",
        SensorType.Temperature => "°C", SensorType.Load or SensorType.Control or SensorType.Level => "%",
        SensorType.Frequency => "Hz", SensorType.Fan => "RPM", SensorType.Flow => "L/h", SensorType.Data => "GB",
        SensorType.SmallData => "MB", SensorType.Throughput => "B/s", SensorType.TimeSpan => "s", SensorType.Energy => "mWh",
        SensorType.Noise => "dBA", SensorType.Humidity => "%", SensorType.Timing => "ns", _ => ""
    };

    public void Dispose() { if (Opened) try { _computer.Close(); } catch { } }
}
