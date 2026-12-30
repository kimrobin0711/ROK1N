using Rok1n.Core.Models;
using Rok1n.Core.Sensors;

namespace Rok1n.Core.Demo;

/// <summary>
/// DEMO-MODUS: Simuliert ein Gaming-System, damit das Design ohne passende Hardware getestet werden kann.
/// Alle Werte sind erfunden. Jeder Snapshot wird mit IsDemo = true markiert und im UI deutlich gekennzeichnet.
/// Im Produktivbetrieb wird diese Quelle niemals automatisch verwendet.
/// </summary>
public sealed class DemoSensorSource : ISensorSource
{
    public string Name => "Demo (simulierte Daten)";
    public bool IsDemo => true;
    private readonly DemoFanHardware _fans = new();
    public Rok1n.Core.Fans.IFanHardware? FanHardware { get { _fans.CpuTemp = () => _cpuT; return _fans; } }
    private readonly Queue<double> _demoFrames = new();
    private (double last, double max) _timing;
    /// <summary>Echte Laufzeit der Simulation (für die Diagnose-Tabelle).</summary>
    public IReadOnlyDictionary<string, (double last, double max)>? Timings => new Dictionary<string, (double, double)> { ["Demo-Simulation"] = _timing };
    public event EventHandler<string>? HardwareChanged { add { } remove { } }

    private readonly Random _rng;
    private readonly DateTimeOffset _start = DateTimeOffset.UtcNow;
    private readonly DateTimeOffset _boot = DateTimeOffset.UtcNow.AddHours(-7.3);
    private double _cpuT = 42, _gpuT = 38, _hot = 48, _memT = 44, _nvmeT = 39;
    private double _load = 5, _gpuLoad = 3;
    private readonly double[] _coreBias;
    private double _downTotal, _upTotal;
    private double _phaseOffset;

    public DemoSensorSource(int? seed = null)
    {
        _rng = seed is { } s ? new Random(s) : new Random();
        _coreBias = Enumerable.Range(0, 16).Select(_ => _rng.NextDouble()).ToArray();
        _phaseOffset = _rng.NextDouble() * 30;
    }

    public void Initialize(Rok1nSettings settings) { }

    private double Noise(double amp) => (_rng.NextDouble() * 2 - 1) * amp;

    /// <summary>Nur für Tests (ROK1N_DEMO_IDLE=1): Demo bleibt im Leerlauf, ohne simuliertes Spiel.</summary>
    private static readonly bool IdleOnly = Environment.GetEnvironmentVariable("ROK1N_DEMO_IDLE") == "1";

    /// <summary>0 = Leerlauf, 1 = Gaming. Zyklus: 45 s Leerlauf, 150 s Spiel, kurze Übergänge.</summary>
    private double GamingIntensity(double t)
    {
        if (IdleOnly) return 0;
        var c = (t + _phaseOffset) % 210;
        if (c < 40) return 0;
        if (c < 48) return (c - 40) / 8;
        if (c < 200) return 1;
        return 1 - (c - 200) / 10;
    }

    public SensorFrame Collect(CollectOptions o)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var f = CollectCore(o);
        var ms = Math.Round(sw.Elapsed.TotalMilliseconds, 2);
        _timing = (ms, Math.Max(ms, _timing.max));
        return f;
    }

    private SensorFrame CollectCore(CollectOptions o)
    {
        var now = DateTimeOffset.UtcNow;
        var t = (now - _start).TotalSeconds;
        var g = GamingIntensity(t);
        var burst = Math.Sin(t / 7) * 0.5 + Math.Sin(t / 2.3) * 0.3;

        var targetLoad = 4 + g * (38 + burst * 8) + Noise(2);
        var targetGpu = 2 + g * (93 + burst * 4) + Noise(1.5);
        _load += (targetLoad - _load) * 0.35;
        _gpuLoad += (Math.Clamp(targetGpu, 0, 99) - _gpuLoad) * 0.4;

        _cpuT += ((38 + _load * 0.55 + g * 14) - _cpuT) * 0.08 + Noise(0.3);
        _gpuT += ((34 + _gpuLoad * 0.36) - _gpuT) * 0.05 + Noise(0.15);
        _hot = _gpuT + 9 + _gpuLoad * 0.06 + Noise(0.4);
        _memT += ((40 + _gpuLoad * 0.24) - _memT) * 0.04;
        _nvmeT += ((37 + g * 8) - _nvmeT) * 0.02;

        var cores = new List<CoreInfo>();
        var threads = new List<double?>();
        for (int i = 0; i < 8; i++)
        {
            var main = i == 0 || i == 2;
            var l0 = Math.Clamp(_load * (0.5 + _coreBias[i]) + (main ? g * 35 : 0) + Noise(6), 0, 100);
            var l1 = Math.Clamp(l0 * (0.35 + _coreBias[i + 8] * 0.4) + Noise(4), 0, 100);
            threads.Add(Math.Round(l0, 1)); threads.Add(Math.Round(l1, 1));
            var clk = l0 > 15 ? 4950 - _coreBias[i] * 120 + Noise(25) : 3200 + Noise(500);
            // Effektiver Takt = gemeldeter Takt × aktiver Zeitanteil (Schlafzustände senken ihn deutlich)
            var eff = clk * Math.Clamp((l0 + l1) / 200 + 0.08, 0.05, 1);
            cores.Add(new CoreInfo(i, Math.Round((l0 + l1) / 2, 1), Math.Round(clk), null, Math.Round(1.0 + l0 / 100 * 0.25, 3), Math.Round(eff), [Math.Round(l0, 1), Math.Round(l1, 1)]));
        }
        var cpuPower = 18 + _load * 0.85 + Noise(1.5);

        var gpuPower = 14 + _gpuLoad * 2.05 + Noise(3);
        var vram = 1250 + g * (8900 + burst * 600);
        var fanPct = _gpuT < 52 ? 0 : Math.Clamp((_gpuT - 52) * 3.4 + 30, 30, 80);
        var fanRpm = fanPct == 0 ? 0 : 900 + fanPct * 18 + Noise(12);

        var down = (g > 0.5 ? 1.2e6 : 0.15e6) * (1 + Math.Max(0, Math.Sin(t / 3)) * 3) + Math.Abs(Noise(2e5));
        var up = (g > 0.5 ? 0.25e6 : 0.03e6) + Math.Abs(Noise(5e4));
        _downTotal += down; _upTotal += up;

        FrameInfo frames;
        GameCandidate? game = null;
        if (g > 0.6)
        {
            // Simulierte Frametimes der letzten Sekunde; Auswertung wie bei PresentMon (30-s-Fenster, Perzentile)
            var baseFps = 168 + burst * 22;
            var fts = Enumerable.Range(0, (int)baseFps).Select(_ =>
            {
                var ft = 1000 / baseFps + Noise(0.6);
                if (_rng.NextDouble() < 0.015) ft *= 2.4 + _rng.NextDouble();
                return Math.Round(Math.Max(2, ft), 2);
            }).ToList();
            foreach (var ft in fts) _demoFrames.Enqueue(ft);
            while (_demoFrames.Count > baseFps * 30) _demoFrames.Dequeue();
            var all = _demoFrames.ToList();
            var sorted = all.OrderBy(x => x).ToList();
            var p99 = Util.MathUtil.Percentile(sorted, 0.99); var p999 = Util.MathUtil.Percentile(sorted, 0.999);
            var window = all.Sum() / 1000;
            frames = new FrameInfo
            {
                Available = true, State = "ok", Source = "Demo", ProcessName = "NeonDrift.exe", ProcessId = 13370,
                Fps = Math.Round(1000 / fts.Average(), 1), Low1 = Math.Round(1000 / p99, 1), Low01 = Math.Round(1000 / p999, 1),
                FrameTimeMs = Math.Round(fts.Average(), 2), FrameTimeP99Ms = Math.Round(p99, 2), RecentFrameTimes = all.TakeLast(120).ToList(),
                SampleCount = all.Count, WindowSeconds = Math.Round(window, 1),
                Low1Preliminary = all.Count < 500 || window < 10, Low01Preliminary = all.Count < 3000 || window < 10,
                NewFrameTimes = fts
            };
            game = new GameCandidate(13370, "NeonDrift.exe", "Neon Drift (Demo)", "Demo", null);
        }
        else { frames = new FrameInfo { Available = false, Source = "Demo", State = "no_game", Reason = "FPS werden gemessen, sobald ein Spiel im Vordergrund Bilder ausgibt." }; _demoFrames.Clear(); }

        var ramUsed = 13400 + g * 6800 + Math.Sin(t / 11) * 300;
        var procs = o.IncludeProcesses ? new ProcessInfo
        {
            Count = 287 + (int)(g * 4), ThreadCount = 4211,
            TopCpu = Top(g, (n, c, r, gp) => new ProcessEntry(n.GetHashCode() & 0xffff, n, c, r, gp)).OrderByDescending(p => p.CpuPercent).Take(6).ToList(),
            TopRam = Top(g, (n, c, r, gp) => new ProcessEntry(n.GetHashCode() & 0xffff, n, c, r, gp)).OrderByDescending(p => p.RamMb).Take(6).ToList(),
            TopGpu = Top(g, (n, c, r, gp) => new ProcessEntry(n.GetHashCode() & 0xffff, n, c, r, gp)).Where(p => p.GpuPercent > 0).OrderByDescending(p => p.GpuPercent).Take(6).ToList(),
        } : null;

        var gpu = new GpuInfo
        {
            Id = "gpu0", Name = "NVIDIA GeForce RTX 4070 SUPER", Vendor = "NVIDIA",
            Temp = R1(_gpuT), HotspotTemp = R1(_hot), MemoryTemp = R1(_memT), Load = R1(_gpuLoad),
            MemoryUsedMb = Math.Round(vram), MemoryTotalMb = 12282, MemoryLoad = R1(vram / 12282 * 100),
            CoreClock = Math.Round(g > 0.3 ? 2730 + Noise(25) : 210 + Noise(5)), MemoryClock = g > 0.3 ? 10501.0 : 405.0,
            Power = R1(gpuPower), PowerLimit = 220, Voltage = Math.Round(g > 0.3 ? 1.05 + Noise(0.01) : 0.79, 3),
            Fans = [new FanInfo("Lüfter 1", Math.Round(fanRpm), Math.Round(fanPct)), new FanInfo("Lüfter 2", Math.Round(fanRpm * 1.02), Math.Round(fanPct))],
            EncoderLoad = g > 0.6 ? R1(12 + Noise(2)) : 0, DecoderLoad = 0,
            Pcie = new PcieInfo(g > 0.3 ? 4 : 1, 16, 4, 16), DriverVersion = "581.57", Throttling = false
        };

        return new SensorFrame
        {
            Cpu = new CpuInfo
            {
                Name = "AMD Ryzen 7 7800X3D", Vendor = "AMD", PhysicalCores = 8, LogicalProcessors = 16,
                Load = R1(Math.Clamp(_load, 0, 100)), PackageTemp = R1(_cpuT), Power = R1(cpuPower), Voltage = Math.Round(1.02 + _load / 400, 3),
                MaxClock = cores.Max(c => c.Clock), AvgClock = Math.Round(cores.Average(c => c.Clock ?? 0)), BaseClock = 4200,
                Throttling = false, Cores = cores, ThreadLoads = threads, ThreadsPerCore = 2,
                AvgEffectiveClock = Math.Round(cores.Average(c => c.EffectiveClock ?? 0)),
                CcdTemps = [new NamedValue("CCD1 (Tdie)", R1(_cpuT - 6), "°C")]
            },
            Gpus = [gpu],
            Memory = new MemoryInfo
            {
                TotalMb = 32 * 1024 - 210, UsedMb = Math.Round(ramUsed), AvailableMb = Math.Round(32 * 1024 - 210 - ramUsed),
                Load = R1(ramUsed / (32 * 1024 - 210) * 100), ClockMhz = 6000, Temp = R1(38 + g * 6), TempHighLimit = 55, TempCriticalLimit = 85,
                PageFileTotalMb = 4864, PageFileUsedMb = 412,
                Modules = [
                    new MemoryModule("DIMM A2", "G.Skill", "F5-6000J3038F16G", 16384, 4800, 6000, R1(38 + g * 6)),
                    new MemoryModule("DIMM B2", "G.Skill", "F5-6000J3038F16G", 16384, 4800, 6000, R1(39 + g * 6))]
            },
            Storage = [
                new StorageInfo { Id = "nvme0", Name = "Samsung SSD 990 PRO 2TB", Model = "Samsung SSD 990 PRO 2TB", Kind = "NVMe", CapacityGb = 1863, FreeGb = 612, Volumes = ["C:"],
                    Temp = R1(_nvmeT), WarnTempLimit = 82, CriticalTempLimit = 85, HealthPercent = 98, HealthStatus = "Good", ReadBps = g > 0.5 ? Math.Abs(Noise(80e6)) : Math.Abs(Noise(2e6)), WriteBps = Math.Abs(Noise(3e6)),
                    Activity = R1(g * 8 + Math.Abs(Noise(3))), PowerOnHours = 3412, DataWrittenGb = 41200, DataReadGb = 62800,
                    Smart = [new SmartAttribute("Available Spare", 100, "%", false), new SmartAttribute("Percentage Used", 2, "%", false), new SmartAttribute("Media Errors", 0, "", false), new SmartAttribute("Unsafe Shutdowns", 37, "", false)] },
                new StorageInfo { Id = "nvme1", Name = "WD_BLACK SN850X 4TB", Model = "WD_BLACK SN850X 4000GB", Kind = "NVMe", CapacityGb = 3726, FreeGb = 341, Volumes = ["D:"],
                    Temp = R1(_nvmeT + 4), HealthPercent = 95, HealthStatus = "Good", ReadBps = g > 0.5 ? Math.Abs(Noise(140e6)) : 0, WriteBps = 0,
                    Activity = R1(g * 14), PowerOnHours = 2210, DataWrittenGb = 18800, DataReadGb = 95100,
                    Smart = [new SmartAttribute("Available Spare", 100, "%", false), new SmartAttribute("Percentage Used", 5, "%", false), new SmartAttribute("Media Errors", 0, "", false)] },
            ],
            Board = new BoardInfo
            {
                Manufacturer = "ASUS", Model = "ROG STRIX B650E-F GAMING WIFI", BiosVersion = "3201", BiosDate = "2025-09-18", Chipset = "AMD B650E",
                Temps = [new("System", R1(34 + g * 4)), new("CPU Socket", R1(36 + _load * 0.1)), new("PCH", R1(45 + g * 2))],
                VrmTemps = [new("VRM MOS", R1(41 + _load * 0.2))],
                Fans = [new FanInfo("CPU_FAN", Math.Round(780 + _load * 9 + Noise(10)), null), new FanInfo("CHA_FAN1", Math.Round(640 + g * 300), null),
                        new FanInfo("CHA_FAN2", Math.Round(655 + g * 300), null), new FanInfo("AIO_PUMP", Math.Round(2650 + Noise(15)), null, "pump")],
                Voltages = [new("Vcore", Math.Round(1.02 + _load / 400, 3), "V"), new("+12V", 12.096, "V"), new("+5V", 5.04, "V"), new("+3.3V", 3.344, "V"), new("VSOC", 1.25, "V")]
            },
            Network = new NetworkInfo
            {
                DownBps = Math.Round(down), UpBps = Math.Round(up), LatencyMs = R1(11 + Math.Abs(Noise(2)) + (g > 0.5 ? 2 : 0)), JitterMs = R1(Math.Abs(Noise(1.2))), PacketLoss = 0,
                PingTarget = "1.1.1.1", SessionDownBytes = _downTotal, SessionUpBytes = _upTotal,
                Adapters = [new NetworkAdapter("Ethernet", "Realtek Gaming 2.5GbE", "Ethernet", 2500, Math.Round(down), Math.Round(up), true, "192.168.1.42"),
                            new NetworkAdapter("WLAN", "Intel Wi-Fi 7 BE200", "Wireless", null, 0, 0, false, null)]
            },
            Frames = frames,
            Os = new OsInfo
            {
                Name = "Windows 11 Pro", Version = "25H2", Build = "26200.6899", MachineName = "ROK1N-RIG",
                UptimeSeconds = (now - _boot).TotalSeconds, BootTime = _boot, IsElevated = false,
                Displays = [new DisplayInfo("Samsung Odyssey OLED G9", 5120, 1440, 240, true, 1.0)]
            },
            Processes = procs,
            Capabilities = new CapabilityInfo { HardwareMonitor = true, Nvml = true, PresentMon = true, Elevated = false, PawnIo = true, Notes = ["DEMO-MODUS: Alle Werte sind simuliert."] },
            Readings = o.IncludeReadings ? DemoReadings(cores, gpu, R1(_cpuT), new MemoryInfo { Temp = R1(38 + g * 6) }) : [],
            Game = game
        };
    }

    private IEnumerable<ProcessEntry> Top(double g, Func<string, double, double, double, ProcessEntry> mk)
    {
        yield return mk("NeonDrift.exe", g * (22 + Noise(3)), 6200 * g + 40, g * 88);
        yield return mk("chrome.exe", 2.1 + Noise(1), 2350, 1.2);
        yield return mk("Discord.exe", 0.8 + Noise(0.3), 610, 0.4);
        yield return mk("ROK1N.exe", 0.4 + Noise(0.1), 145, 0.3);
        yield return mk("dwm.exe", 1.2 + g * 1.5, 180, 2.4 + g * 2);
        yield return mk("steam.exe", 0.3, 290, 0);
        yield return mk("MsMpEng.exe", 0.6 + Math.Abs(Noise(0.8)), 330, 0);
    }

    /// <summary>Sensorliste mit derselben Struktur wie ein echter Ryzen 7 7800X3D unter LibreHardwareMonitor (Threads, effektiver Takt, Tctl/CCD, SPD-Grenzwerte).</summary>
    private static List<SensorReading> DemoReadings(List<CoreInfo> cores, GpuInfo gpu, double cpuT, MemoryInfo mem)
    {
        const string cpu = "AMD Ryzen 7 7800X3D";
        var l = new List<SensorReading>();
        var t = 0;
        foreach (var c in cores)
        {
            l.Add(new($"/cpu/0/clock/{c.Index + 1}", cpu, "Cpu", "Clock", $"Core #{c.Index + 1}", c.Clock, null, null, null, "MHz"));
            l.Add(new($"/cpu/0/clock/eff{c.Index + 1}", cpu, "Cpu", "Clock", $"Core #{c.Index + 1} (Effective)", c.EffectiveClock, null, null, null, "MHz"));
            foreach (var th in c.Threads ?? []) { t++; l.Add(new($"/cpu/0/load/{t}", cpu, "Cpu", "Load", $"CPU Core #{t}", th, null, null, null, "%")); }
        }
        l.Add(new("/cpu/0/temperature/2", cpu, "Cpu", "Temperature", "Core (Tctl/Tdie)", cpuT, null, null, null, "°C"));
        l.Add(new("/cpu/0/temperature/3", cpu, "Cpu", "Temperature", "CCD1 (Tdie)", Math.Round(cpuT - 6, 1), null, null, null, "°C"));
        l.Add(new("/memory/dimm/0/temperature/0", "G.Skill F5-6000J3038F16G (#0)", "Memory", "Temperature", "DIMM #0", mem.Temp, null, null, null, "°C"));
        l.Add(new("/memory/dimm/0/temperature/3", "G.Skill F5-6000J3038F16G (#0)", "Memory", "Temperature", "Thermal Sensor High Limit", 55, null, null, null, "°C", "Grenzwert – kein Messwert"));
        l.Add(new("/memory/dimm/0/temperature/4", "G.Skill F5-6000J3038F16G (#0)", "Memory", "Temperature", "Thermal Sensor Critical High Limit", 85, null, null, null, "°C", "Grenzwert – kein Messwert"));
        l.Add(new("/gpu/0/temp/0", gpu.Name!, "GpuNvidia", "Temperature", "GPU Core", gpu.Temp, null, null, null, "°C"));
        l.Add(new("/gpu/0/temp/2", gpu.Name!, "GpuNvidia", "Temperature", "GPU Hot Spot", gpu.HotspotTemp, null, null, null, "°C"));
        l.Add(new("/gpu/0/temp/3", gpu.Name!, "GpuNvidia", "Temperature", "GPU Memory Junction", gpu.MemoryTemp, null, null, null, "°C"));
        l.Add(new("/gpu/0/power/0", gpu.Name!, "GpuNvidia", "Power", "GPU Package", gpu.Power, null, null, null, "W"));
        l.Add(new("/gpu/0/clock/0", gpu.Name!, "GpuNvidia", "Clock", "GPU Core", gpu.CoreClock, null, null, null, "MHz"));
        l.Add(new("/gpu/0/load/0", gpu.Name!, "GpuNvidia", "Load", "GPU Core", gpu.Load, null, null, null, "%"));
        l.Add(new("/gpu/0/smalldata/1", gpu.Name!, "GpuNvidia", "SmallData", "GPU Memory Used", gpu.MemoryUsedMb, null, null, null, "MB"));
        return l;
    }

    private static double R1(double v) => Math.Round(v, 1);
    public void Dispose() { }
}
