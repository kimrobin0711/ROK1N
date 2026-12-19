using System.Runtime.Versioning;
using System.Security.Principal;
using Rok1n.Core.Models;
using Rok1n.Core.Sensors;
using Rok1n.Core.Util;
using Log = Rok1n.Core.Util.Log;

namespace Rok1n.Sensors.Windows;

/// <summary>
/// Echte Sensordaten unter Windows. Quellen nach Priorität:
///   NVML (NVIDIA) → LibreHardwareMonitor → Windows-Leistungsindikatoren → WMI/Win32.
/// Fehlt eine Quelle, bleiben die betroffenen Werte null und werden im UI als „nicht verfügbar“ angezeigt.
/// </summary>
[SupportedOSPlatform("windows")]
public sealed class WindowsSensorSource : ISensorSource
{
    public string Name => "Windows (LibreHardwareMonitor, NVML, PerfCounter, WMI, PresentMon)";
    public bool IsDemo => false;
    public event EventHandler<string>? HardwareChanged;

    private Rok1nSettings _settings = new();
    private LhmReader? _lhm;
    private LhmFanHardware? _fans;
    /// <summary>Steuerbare Mainboard-Lüfter – nur mit Adminrechten und geöffnetem LibreHardwareMonitor.</summary>
    public Rok1n.Core.Fans.IFanHardware? FanHardware => _elevated && _lhm is { Opened: true } ? _fans ??= new LhmFanHardware(() => _lhm.Hardware) : null;
    private Nvml? _nvml;
    private PerfCounters? _perf;
    private NetworkReader? _net;
    private ProcessSampler? _procs;
    private PresentMonReader? _pm;
    private (int pid, string name, DateTime seen)? _lastGame;
    private DateTime _pmRestart = DateTime.UtcNow;
    private readonly GameDetector _games = new();
    private bool _elevated;

    // Gecachte statische Daten
    private SystemInfoReader.CpuStatic? _cpuStatic;
    private (string? man, string? model, string? bios, string? biosDate, string? chipset) _board;
    private IReadOnlyList<MemoryModule> _modules = [];
    private (double? total, double? used) _pageFile;
    private (string? name, string? version, string? build) _os;
    private IReadOnlyList<SystemInfoReader.VideoController> _videoCtrls = [];
    private IReadOnlyList<SystemInfoReader.PhysicalDisk> _disks = [];
    private IReadOnlyList<DisplayInfo> _displays = [];
    private bool _pawnIo, _hasBattery;
    private DateTime _lastDiskRefresh = DateTime.MinValue;
    private Dictionary<string, (double? cap, double? free)> _volumeFree = new();

    public string? InitStage { get; private set; }

    /// <summary>Initialisiert jede Quelle einzeln mit Zeitmessung. Eine fehlerhafte Quelle wird übersprungen, nicht der ganze Start.</summary>
    public void Initialize(Rok1nSettings settings)
    {
        _settings = settings;
        using (var id = WindowsIdentity.GetCurrent()) _elevated = new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
        Log.Info($"Adminrechte: {(_elevated ? "ja" : "nein")} · PawnIO installiert: {(SystemInfoReader.PawnIoInstalled() ? "ja" : "nein")}");
        void Step(string name, Action a)
        {
            if (!name.EndsWith("(parallel)")) InitStage = name;
            var sw = System.Diagnostics.Stopwatch.StartNew();
            try { a(); Log.Info($"{name}: fertig in {sw.Elapsed.TotalSeconds:0.0} s"); }
            catch (Exception ex) { Log.Error($"{name}: fehlgeschlagen nach {sw.Elapsed.TotalSeconds:0.0} s", ex); }
        }
        // Der erste Zugriff auf Windows-Leistungsindikatoren dauert einige Sekunden (Windows lädt die Zählerbibliotheken).
        // Er läuft deshalb parallel zu LibreHardwareMonitor; beide Objekte sind voneinander unabhängig.
        var perfTask = Task.Run(() => Step("Windows-Leistungsindikatoren (parallel)", () => _perf = new PerfCounters()));
        Step("LibreHardwareMonitor (Sensorchips, Laufwerke)", () =>
        {
            _lhm = new LhmReader();
            _lhm.Changed += (_, s) => { _lastDiskRefresh = DateTime.MinValue; HardwareChanged?.Invoke(this, s); };
            if (_lhm.Error is not null) Log.Warn("LibreHardwareMonitor: " + _lhm.Error);
            else Log.Info("LibreHardwareMonitor-Hardware: " + string.Join(", ", _lhm.Hardware.Select(h => $"{h.HardwareType}={h.Name}")));
        });
        Step("NVIDIA NVML", () => { _nvml = new Nvml(); Log.Info(_nvml.Available ? $"NVML aktiv, Treiber {_nvml.DriverVersion}" : "NVML nicht verfügbar: " + _nvml.Error); });
        if (!perfTask.Wait(TimeSpan.FromSeconds(30))) Log.Warn("Windows-Leistungsindikatoren antworten nicht – Start ohne sie, Werte folgen später");
        Step("Netzwerk", () => _net = new NetworkReader(settings.PingTarget));
        Step("Prozesse und GPU-Engine-Zähler", () => _procs = new ProcessSampler());
        Step("PresentMon", () => { _pm = new PresentMonReader(settings.Gaming.PresentMonPath); Log.Info(_pm.Running ? $"PresentMon läuft: {_pm.ExePath}" : "PresentMon nicht aktiv: " + _pm.Error); });
        Step("Systeminformationen (WMI)", RefreshStatic);
        InitStage = null;
    }

    /// <summary>
    /// WMI- und Laufwerksabfragen können blockieren (schlafende Festplatten, Kartenleser, Netzlaufwerke).
    /// Sie laufen deshalb im Hintergrund; der Messtakt verwendet bis dahin die letzten Werte.
    /// </summary>
    private Task? _bgRefresh;
    private void RefreshInBackground(bool full)
    {
        if (_bgRefresh is { IsCompleted: false }) return;
        _bgRefresh = Task.Run(() =>
        {
            var sw = System.Diagnostics.Stopwatch.StartNew();
            try { if (full) RefreshStatic(); else RefreshDisks(); }
            catch (Exception ex) { Log.Error(full ? "Systeminformationen (WMI) fehlgeschlagen" : "Laufwerksabfrage fehlgeschlagen", ex, full ? "static" : "disks"); }
            if (sw.Elapsed.TotalSeconds > 2) Log.Warn($"{(full ? "Systeminformationen (WMI)" : "Laufwerksabfrage")} dauerte {sw.Elapsed.TotalSeconds:0.0} s (im Hintergrund, Messtakt nicht blockiert)");
        });
    }

    private readonly Dictionary<string, (double last, double max)> _timings = new();
    /// <summary>Dauer der Teilbereiche der letzten Messung und Maximum seit Start (ms) – für Diagnose.</summary>
    public IReadOnlyDictionary<string, (double last, double max)>? Timings { get { lock (_timings) return new Dictionary<string, (double, double)>(_timings); } }

    private void RefreshStatic()
    {
        _cpuStatic = SystemInfoReader.Cpu();
        _board = SystemInfoReader.Board();
        _modules = SystemInfoReader.MemoryModules();
        _os = SystemInfoReader.Os();
        _videoCtrls = SystemInfoReader.VideoControllers();
        _displays = SystemInfoReader.Displays();
        _pawnIo = SystemInfoReader.PawnIoInstalled();
        _hasBattery = SystemInfoReader.HasBattery();
        _pageFile = SystemInfoReader.PageFile();
        RefreshDisks();
    }

    private void RefreshDisks()
    {
        _disks = SystemInfoReader.PhysicalDisks();
        var vf = new Dictionary<string, (double?, double?)>(StringComparer.OrdinalIgnoreCase);
        foreach (var d in DriveInfo.GetDrives())
        {
            try { if (d.IsReady && d.DriveType is DriveType.Fixed or DriveType.Removable) vf[d.Name.TrimEnd('\\')] = (d.TotalSize / 1073741824.0, d.AvailableFreeSpace / 1073741824.0); }
            catch { }
        }
        _volumeFree = vf;
        _lastDiskRefresh = DateTime.UtcNow;
    }

    public SensorFrame Collect(CollectOptions o)
    {
        var errors = new List<string>();
        // Jeder Teilbereich ist einzeln abgesichert: Fällt z. B. ein Laufwerk oder ein Sensorchip aus,
        // kommen alle anderen Werte trotzdem an. Fehler landen im Protokoll und in den Hinweisen.
        T? Safe<T>(string area, Func<T?> f)
        {
            var sw = System.Diagnostics.Stopwatch.StartNew(); var started = DateTime.UtcNow;
            try { return f(); }
            catch (Exception ex) { errors.Add($"{area}: {ex.GetType().Name}: {ex.Message}"); Log.Error($"Messung {area} fehlgeschlagen", ex, area); return default; }
            finally
            {
                var ms = sw.Elapsed.TotalMilliseconds;
                if (PowerEvents.SpannedSleep(started)) ms = -1; // enthielte die Standby-Dauer → nicht werten
                if (ms >= 0) lock (_timings) _timings[area] = (Math.Round(ms, 1), Math.Round(Math.Max(ms, _timings.GetValueOrDefault(area).max), 1));
                if (ms > 1500 && !PowerEvents.SpannedSleep(started)) Log.Warn($"Teilbereich {area} dauerte {ms / 1000:0.0} s", $"slow|{area}");
            }
        }
        void Guard(string area, Action a) => Safe<object>(area, () => { a(); return null; });

        if (o.IncludeStatic) RefreshInBackground(true);
        else if (DateTime.UtcNow - _lastDiskRefresh > TimeSpan.FromSeconds(30)) { _lastDiskRefresh = DateTime.UtcNow; RefreshInBackground(false); }
        Guard("LibreHardwareMonitor", () => _lhm?.Update());
        var cpuPerf = Safe("CPU-Leistungsindikatoren", () => _perf?.ReadCpu());
        var nv = Safe("NVML", () => _nvml is { Available: true } ? _nvml.Read() : null) ?? [];
        var procs = o.IncludeProcesses ? Safe("Prozesse", () => _procs?.Sample()) : null;
        var net = Safe("Netzwerk", () => _net?.Read());
        var notes = new List<string>();

        var cpu = Safe("CPU", () =>
        {
            var lc = _lhm?.ReadCpu();
            var threads = cpuPerf?.Threads.Count > 0 ? cpuPerf.Threads : lc?.ThreadLoads ?? [];
            var cores = lc?.Cores.ToList() ?? [];
            int? phys = _cpuStatic?.Cores ?? cores.Count;
            if (cores.Count == 0 && threads.Count > 0 && phys is > 0)
            {
                // Ohne LHM: Kerne aus Thread-Auslastung (SMT-Paare) und effektivem Takt ableiten – beides echte Messwerte.
                var tpc = Math.Max(1, threads.Count / phys.Value);
                cores = Enumerable.Range(0, phys.Value).Select(i =>
                {
                    var t = threads.Skip(i * tpc).Take(tpc).Where(x => x is not null).Select(x => x!.Value).ToList();
                    var clk = cpuPerf!.ThreadClocks.Skip(i * tpc).Take(tpc).Where(x => x is not null).Select(x => x!.Value).ToList();
                    return new CoreInfo(i, t.Count > 0 ? Math.Round(t.Average(), 1) : null, clk.Count > 0 ? clk.Max() : null, null, null);
                }).ToList();
            }
            else if (cpuPerf is not null && cores.Count > 0 && cores.All(c => c.Clock is null))
            {
                var tpc = Math.Max(1, cpuPerf.ThreadClocks.Count / cores.Count);
                cores = cores.Select(c => c with { Clock = MathUtil.Max(cpuPerf.ThreadClocks.Skip(c.Index * tpc).Take(tpc)) }).ToList();
            }
            // Windows-Thread-Auslastungen (sprachunabhängig, je logischem Prozessor) den physischen Kernen zuordnen.
            if (cpuPerf?.Threads.Count > 0 && cores.Count > 0)
            {
                var tpc = ProcessorTopology.ThreadsPerCore(threads.Count, cores.Count);
                cores = cores.Select(c =>
                {
                    var th = threads.Skip(c.Index * tpc).Take(tpc).ToList();
                    var vals = th.Where(x => x is not null).Select(x => x!.Value).ToList();
                    return c with { Threads = th, Load = vals.Count > 0 ? Math.Round(vals.Average(), 1) : c.Load };
                }).ToList();
            }
            var physical = cores.Count > 0 ? cores.Count : _cpuStatic?.Cores;
            var cpuInfo = (lc ?? new CpuInfo()) with
            {
                Name = _cpuStatic?.Name ?? lc?.Name, Vendor = _cpuStatic?.Vendor,
                PhysicalCores = _cpuStatic?.Cores ?? physical, LogicalProcessors = _cpuStatic?.Logical ?? (threads.Count > 0 ? threads.Count : null),
                ThreadsPerCore = physical is > 0 && threads.Count > 0 ? ProcessorTopology.ThreadsPerCore(threads.Count, physical.Value) : lc?.ThreadsPerCore,
                Load = cpuPerf?.Total ?? lc?.Load,
                MaxClock = MathUtil.Max(cores.Select(c => c.Clock)), AvgClock = cores.Any(c => c.Clock is not null) ? Math.Round(cores.Where(c => c.Clock is not null).Average(c => c.Clock!.Value)) : null,
                BaseClock = _cpuStatic?.MaxClock, Cores = cores, ThreadLoads = threads
            };
            if (_cpuStatic?.Cores is { } wmiCores && cores.Count > 0 && wmiCores != cores.Count)
                notes.Add($"CPU-Topologie: Windows meldet {wmiCores} Kerne, die Sensorzuordnung {cores.Count} – bitte Hardware-Lab-Export prüfen");
            if (cpuInfo.PackageTemp is null)
                notes.Add(_pawnIo ? (_elevated ? "CPU-Temperatur: CPU wird von LibreHardwareMonitor noch nicht unterstützt" : "CPU-Temperatur benötigt Adminrechte (Einstellungen → Erweiterte Sensoren)")
                                  : "CPU-Temperatur/-Leistung benötigt den PawnIO-Treiber (pawnio.eu) und Adminrechte");
            return cpuInfo;
        });

        var gpus = Safe("GPU", () =>
        {
            var lg = _lhm?.ReadGpus() ?? [];
            var gpus = new List<GpuInfo>();
            var nvIdx = 0;
            for (int i = 0; i < lg.Count; i++)
            {
                var l = lg[i];
                var n = l.Vendor == "NVIDIA" && nvIdx < nv.Count ? nv[nvIdx++] : null;
                gpus.Add(Merge($"gpu{i}", l, n));
            }
            for (; nvIdx < nv.Count; nvIdx++) gpus.Add(Merge($"gpu{gpus.Count}", null, nv[nvIdx]));
            if (gpus.Count == 0)
                foreach (var v in _videoCtrls)
                    gpus.Add(new GpuInfo { Id = $"gpu{gpus.Count}", Name = v.Name, Vendor = Vendor(v.Name), DriverVersion = v.DriverVersion,
                        MemoryTotalMb = v.VramMb, Load = procs is null ? null : null });
            for (int i = 0; i < gpus.Count; i++)
            {
                var g = gpus[i];
                // NVML-Treiberversion nur für NVIDIA-Karten – eine iGPU bekommt ihren eigenen Treiber aus WMI.
                var driver = g.DriverVersion ?? (g.Vendor == "NVIDIA" ? _nvml?.DriverVersion : null)
                             ?? _videoCtrls.FirstOrDefault(v => Vendor(v.Name) == g.Vendor)?.DriverVersion;
                gpus[i] = g with { DriverVersion = driver, Integrated = GpuOrdering.IsIntegrated(g.Name, g.Vendor, g.MemoryTotalMb, g.Pcie is not null) };
            }
            return GpuOrdering.Order(gpus);
        }) ?? [];

        var memory = Safe("RAM", () =>
        {
            var ms = new Native.NativeMethods.MEMORYSTATUSEX { dwLength = (uint)System.Runtime.InteropServices.Marshal.SizeOf<Native.NativeMethods.MEMORYSTATUSEX>() };
            MemoryInfo? memory = null;
            if (Native.NativeMethods.GlobalMemoryStatusEx(ref ms))
            {
                var lm = _lhm?.ReadMemory();
                var total = ms.ullTotalPhys / 1048576.0; var avail = ms.ullAvailPhys / 1048576.0;
                var modules = _modules.Select(m => m with { Temp = MatchDimm(m.Slot, lm?.temps.Dimms) }).ToList();
                memory = new MemoryInfo
                {
                    TotalMb = Math.Round(total), UsedMb = Math.Round(total - avail), AvailableMb = Math.Round(avail), Load = Math.Round((total - avail) / total * 100, 1),
                    ClockMhz = _modules.Select(m => m.ConfiguredSpeedMhz ?? m.SpeedMhz).FirstOrDefault(x => x is not null),
                    Temp = lm?.temps.Temp, TempHighLimit = lm?.temps.HighLimit, TempCriticalLimit = lm?.temps.CriticalLimit, PageFileTotalMb = _pageFile.total, PageFileUsedMb = _pageFile.used, Modules = modules
                };
            }
            return memory;
        });

        var storage = Safe("Laufwerke", () =>
        {
            var lds = _lhm?.ReadStorage() ?? [];
            var dperf = _perf?.ReadDisks() ?? [];
            var storage = new List<StorageInfo>();
            foreach (var d in _disks)
            {
                var l = lds.FirstOrDefault(x => Similar(x.Name, d.Name));
                var p = dperf.FirstOrDefault(x => x.Number == d.Number);
                double? free = null, cap = d.SizeGb;
                foreach (var letter in d.Letters)
                    if (_volumeFree.TryGetValue(letter, out var vf) && vf.free is { } f) free = (free ?? 0) + f;
                storage.Add(new StorageInfo
                {
                    Id = $"disk{d.Number}", Name = d.Name, Model = d.Name, Kind = d.MediaType ?? d.Bus, CapacityGb = cap, FreeGb = free is null ? null : Math.Round(free.Value, 1),
                    Volumes = d.Letters, Temp = l?.Temps.Temp, WarnTempLimit = l?.Temps.WarnLimit, CriticalTempLimit = l?.Temps.CriticalLimit, HealthPercent = l?.HealthPercent, HealthStatus = d.Health,
                    ReadBps = p?.ReadBps ?? l?.ReadBps, WriteBps = p?.WriteBps ?? l?.WriteBps, Activity = p?.Activity ?? l?.Activity,
                    PowerOnHours = l?.PowerOnHours, DataReadGb = l?.DataReadGb, DataWrittenGb = l?.DataWrittenGb, Smart = l?.Smart ?? []
                });
            }
            return storage;
        }) ?? [];

        var board = Safe("Mainboard", () =>
        {
            var lb = _lhm?.ReadBoard();
            var board = new BoardInfo
            {
                Manufacturer = _board.man, Model = _board.model, BiosVersion = _board.bios, BiosDate = _board.biosDate, Chipset = _board.chipset,
                Temps = lb?.Temps ?? [], Fans = lb?.Fans ?? [], Voltages = lb?.Volts ?? [], VrmTemps = lb?.Vrm ?? [], SilentFanHeaders = lb?.SilentFans ?? 0
            };
            if (board.Fans.Count == 0) notes.Add("Mainboard-Lüfter/Spannungen benötigen PawnIO + Adminrechte (SuperIO-Zugriff)");
            return board;
        });

        var battery = Safe("Akku", () =>
        {
            BatteryInfo? battery = null;
            if (_hasBattery)
            {
                var ps = SystemInfoReader.PowerStatus();
                var lbat = _lhm?.ReadBattery();
                battery = new BatteryInfo(ps.percent ?? lbat?.charge, ps.charging, ps.onAc, lbat?.design, lbat?.full,
                    lbat?.wear, lbat?.rateW, null);
            }
            return battery;
        });

        GameCandidate? game = null;
        var frames = Safe("Spielerkennung/PresentMon", () =>
        {
            // PresentMon kann beendet werden (Ruhezustand, ETW-Sitzung von anderem Tool übernommen) → automatisch neu starten,
            // höchstens alle 30 s und nicht bei fehlender Berechtigung (das ändert sich ohne Neustart nicht).
            if (_pm is { Running: false, PermissionDenied: false, ExePath: not null } && DateTime.UtcNow - _pmRestart > TimeSpan.FromSeconds(30))
            {
                _pmRestart = DateTime.UtcNow;
                _pm.Dispose();
                _pm = new PresentMonReader(_settings.Gaming.PresentMonPath);
                Log.Info(_pm.Running ? "PresentMon neu gestartet" : "PresentMon-Neustart fehlgeschlagen: " + _pm.Error);
            }
            var gpuByPid = _procs?.LastGpuByPid ?? new Dictionary<int, double>();
            game = _games.Detect(_settings.Gaming, _pm?.Running == true ? _pm : null, gpuByPid);
            FrameInfo frames;
            if (_pm is null || !_pm.Running)
                frames = new FrameInfo { Available = false, Source = "PresentMon", State = _pm?.PermissionDenied == true ? "no_permission" : "no_source", Reason = _pm?.Error ?? "PresentMon nicht aktiv" };
            else if (game is not null)
            {
                _lastGame = (game.Pid, game.DisplayName, DateTime.UtcNow);
                frames = _pm.Read(game.Pid);
            }
            else if (_lastGame is { } lg && DateTime.UtcNow - lg.seen < TimeSpan.FromMinutes(10) && _pm.IsPresenting(lg.pid, 5000))
                // Spiel läuft weiter, ist aber nicht im Vordergrund (Alt+Tab, zweiter Monitor) → keine Werte vortäuschen.
                frames = new FrameInfo { Available = false, Source = "PresentMon", State = "background", ProcessName = lg.name, ProcessId = lg.pid,
                    Reason = $"{lg.name} läuft im Hintergrund – FPS werden nur für das Spiel im Vordergrund ausgewertet" };
            else
            {
                if (_lastGame is { } old && DateTime.UtcNow - old.seen > TimeSpan.FromMinutes(10)) _lastGame = null;
                frames = new FrameInfo { Available = false, Source = "PresentMon", State = "no_game", Reason = "FPS werden gemessen, sobald ein Spiel im Vordergrund Bilder ausgibt." };
            }
            return frames;
        }) ?? new FrameInfo { Available = false, Source = "PresentMon", State = "error", Reason = "Spielerkennung fehlgeschlagen (siehe rok1n.log)" };

        var uptime = TimeSpan.FromMilliseconds(Environment.TickCount64);
        return new SensorFrame
        {
            Cpu = cpu, Gpus = gpus, Memory = memory, Storage = storage, Board = board, Network = net, Frames = frames, Processes = procs, Game = game,
            Os = new OsInfo
            {
                Name = _os.name, Version = _os.version, Build = _os.build, MachineName = Environment.MachineName,
                UptimeSeconds = Math.Round(uptime.TotalSeconds), BootTime = DateTimeOffset.UtcNow - uptime, Displays = _displays, Battery = battery, IsElevated = _elevated
            },
            Capabilities = new CapabilityInfo
            {
                HardwareMonitor = _lhm?.Opened == true, Nvml = _nvml?.Available == true, PresentMon = _pm?.Running == true,
                Elevated = _elevated, PawnIo = _pawnIo,
                Notes = notes.Concat(errors.Select(e => "Teilbereich ausgefallen – " + e)).Concat(new[] { _lhm?.Error, _nvml?.Available == true ? null : _nvml?.Error, _pm?.Error }.Where(x => x is not null)!).Distinct().ToList()!
            },
            Readings = o.IncludeReadings ? (Safe("Sensorliste", () => _lhm?.ReadAll()) ?? []) : []
        };
    }

    /// <summary>Ordnet LHM-Modultemperaturen („… · DIMM #3“) den WMI-Steckplätzen über die Steckplatznummer zu.</summary>
    private static double? MatchDimm(string slot, IReadOnlyList<NamedValue>? dimms)
    {
        if (dimms is null || dimms.Count == 0) return null;
        var m = System.Text.RegularExpressions.Regex.Match(slot ?? "", @"(\d+)\s*$");
        if (!m.Success) return dimms.Count == 1 ? dimms[0].Value : null;
        return dimms.FirstOrDefault(d => d.Name.EndsWith($"#{m.Groups[1].Value}", StringComparison.OrdinalIgnoreCase))?.Value;
    }

    private static string Vendor(string name) =>
        name.Contains("NVIDIA", StringComparison.OrdinalIgnoreCase) ? "NVIDIA" :
        name.Contains("AMD", StringComparison.OrdinalIgnoreCase) || name.Contains("Radeon", StringComparison.OrdinalIgnoreCase) ? "AMD" :
        name.Contains("Intel", StringComparison.OrdinalIgnoreCase) ? "Intel" : "GPU";

    private static bool Similar(string a, string b)
    {
        static string N(string s) => new string(s.Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
        var x = N(a); var y = N(b);
        return x.Length > 0 && y.Length > 0 && (x.Contains(y) || y.Contains(x));
    }

    private static GpuInfo Merge(string id, LhmReader.LhmGpu? l, Nvml.GpuSample? n)
    {
        var fans = l?.Fans.ToList() ?? [];
        if (n is not null)
            for (int i = 0; i < n.FanPercents.Count; i++)
                if (i < fans.Count) fans[i] = fans[i] with { Percent = fans[i].Percent ?? n.FanPercents[i] };
                else fans.Add(new FanInfo($"Lüfter {i + 1}", null, n.FanPercents[i]));
        var memTotal = n?.MemTotalMb ?? l?.MemTotal;
        var memUsed = n?.MemUsedMb ?? l?.MemUsed;
        return new GpuInfo
        {
            Id = id, Name = l?.Name ?? n?.Name, Vendor = l?.Vendor ?? "NVIDIA",
            Temp = n?.Temp ?? l?.Temp, HotspotTemp = l?.Hotspot, MemoryTemp = l?.MemTemp,
            Load = n?.Load ?? l?.Load, MemoryUsedMb = memUsed is null ? null : Math.Round(memUsed.Value), MemoryTotalMb = memTotal is null ? null : Math.Round(memTotal.Value),
            MemoryLoad = memUsed is { } u && memTotal is { } t && t > 0 ? Math.Round(u / t * 100, 1) : null,
            CoreClock = n?.CoreClock ?? l?.CoreClock, MemoryClock = n?.MemClock ?? l?.MemClock,
            Power = n?.Power is { } p ? Math.Round(p, 1) : l?.Power, PowerLimit = n?.PowerLimit, Voltage = l?.Voltage,
            Fans = fans, EncoderLoad = n?.Encoder, DecoderLoad = n?.Decoder ?? l?.VideoEngine,
            Pcie = n is null ? null : new PcieInfo(n.PcieGen, n.PcieWidth, n.PcieMaxGen, n.PcieMaxWidth),
            Throttling = n?.Throttling, ThrottleReason = n?.ThrottleReason
        };
    }

    public void Dispose()
    {
        _pm?.Dispose(); _net?.Dispose(); _nvml?.Dispose(); _lhm?.Dispose();
    }
}
