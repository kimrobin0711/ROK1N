using System.Diagnostics;
using System.Text.Json;
using Rok1n.Core.Util;

namespace Rok1n.Core.Rgb;

public sealed record RgbProviderStatus(string State, string? Message = null, string? Version = null);

/// <summary>Eine Beleuchtungsschnittstelle. Alle Methoden laufen auf dem Thread der Licht-Engine.</summary>
public interface IRgbProvider : IDisposable
{
    string Id { get; }
    string Name { get; }
    bool Simulated { get; }
    RgbProviderStatus Status { get; }
    IReadOnlyList<RgbDevice> Devices { get; }
    /// <summary>Verbinden, Geräte suchen, Wiederverbindung. Wird regelmäßig aufgerufen.</summary>
    void Poll(DateTimeOffset now);
    /// <summary>Gerät in den Echtzeitmodus schalten; vorher den ursprünglichen Zustand sichern.</summary>
    bool TakeControl(RgbDevice d);
    void Write(RgbDevice d, ReadOnlySpan<Rgb> colors);
    /// <summary>Ursprünglichen Zustand wiederherstellen.</summary>
    void Release(RgbDevice d);
    void ReleaseAll();
    /// <summary>Zeit für die letzten Schreibvorgänge (ms, gleitend).</summary>
    double WriteMs { get; }
}

/// <summary>
/// Simulations-Provider: virtuelle Geräte zum Ausprobieren ohne RGB-Hardware. Überall deutlich als Simulation gekennzeichnet.
/// </summary>
public sealed class SimulationRgbProvider : IRgbProvider
{
    public string Id => "sim";
    public string Name => "Simulation";
    public bool Simulated => true;
    public RgbProviderStatus Status { get; } = new("connected", "Virtuelle Geräte – keine echte Hardware");
    public IReadOnlyList<RgbDevice> Devices { get; }
    public double WriteMs => 0;

    public SimulationRgbProvider()
    {
        Devices = [Keyboard(), Mousemat(), Fans(), Strip(), Board()];
    }
    public void Poll(DateTimeOffset now) { }
    public bool TakeControl(RgbDevice d) => true;
    public void Write(RgbDevice d, ReadOnlySpan<Rgb> colors) { }
    public void Release(RgbDevice d) { }
    public void ReleaseAll() { }
    public void Dispose() { }

    /// <summary>Deutsches QWERTZ-Layout, 6 Reihen, als Matrix (eine LED je Taste).</summary>
    public static readonly string[][] Qwertz =
    [
        ["Esc", "", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "", "Druck", "Rollen", "Pause", "", "", "", ""],
        ["^", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "ß", "´", "Rück", "", "Einfg", "Pos1", "BildAuf", "Num", "Num /", "Num *", "Num -"],
        ["Tab", "Q", "W", "E", "R", "T", "Z", "U", "I", "O", "P", "Ü", "+", "Enter", "", "Entf", "Ende", "BildAb", "Num 7", "Num 8", "Num 9", "Num +"],
        ["Feststell", "A", "S", "D", "F", "G", "H", "J", "K", "L", "Ö", "Ä", "#", "", "", "", "", "", "Num 4", "Num 5", "Num 6", ""],
        ["Umschalt", "<", "Y", "X", "C", "V", "B", "N", "M", ",", ".", "-", "Umschalt R", "", "", "", "Hoch", "", "Num 1", "Num 2", "Num 3", "Num Enter"],
        ["Strg", "Win", "Alt", "", "", "", "Leertaste", "", "", "", "AltGr", "Fn", "Menü", "Strg R", "", "Links", "Runter", "Rechts", "Num 0", "", "Num ,", ""],
    ];

    private RgbDevice Keyboard()
    {
        int h = Qwertz.Length, w = Qwertz[0].Length;
        var names = new List<string>(); var map = new uint[w * h];
        for (int r = 0; r < h; r++) for (int c = 0; c < w; c++)
        {
            var k = Qwertz[r][c];
            if (k == "") { map[r * w + c] = uint.MaxValue; continue; }
            map[r * w + c] = (uint)names.Count; names.Add("Key: " + k);
        }
        return Make("sim:keyboard", "Simulierte Tastatur (QWERTZ)", RgbDeviceType.Keyboard, [new("Tasten", "matrix", names.Count, w, h, map)], i => names[i]);
    }
    private RgbDevice Mousemat() => Make("sim:mousemat", "Simuliertes Mauspad", RgbDeviceType.Mousemat, [new("Rand", "linear", 20, 0, 0, null)], i => $"LED {i + 1}");
    private RgbDevice Fans() => Make("sim:fans", "Simulierte Gehäuselüfter (3×)", RgbDeviceType.Fan,
        [new("Lüfter 1", "linear", 12, 0, 0, null), new("Lüfter 2", "linear", 12, 0, 0, null), new("Lüfter 3", "linear", 12, 0, 0, null)], i => $"Lüfter {i / 12 + 1} LED {i % 12 + 1}");
    private RgbDevice Strip() => Make("sim:strip", "Simulierter LED-Streifen", RgbDeviceType.LedStrip, [new("Streifen", "linear", 30, 0, 0, null)], i => $"LED {i + 1}");
    private RgbDevice Board() => Make("sim:board", "Simuliertes Mainboard", RgbDeviceType.Motherboard, [new("Onboard", "linear", 6, 0, 0, null), new("JRAINBOW1", "linear", 160, 0, 0, null)], i => i < 6 ? $"LED {i + 1}" : $"ARGB LED {i - 5}");

    private RgbDevice Make(string id, string name, RgbDeviceType type, List<RgbGeometry.ZoneInput> zones, Func<int, string> ledName) => new()
    {
        Id = id, ProviderId = Id, Name = name, Vendor = "Simulation", Type = type, Simulated = true, DirectCapable = true, Support = RgbSupport.Full,
        SupportNote = "Simulation – keine echte Hardware", Leds = RgbGeometry.Layout(type, zones, ledName),
        Zones = zones.Select((z, i) => new RgbZone(z.Name, z.Kind, zones.Take(i).Sum(x => x.Count), z.Count, z.MatrixW, z.MatrixH)).ToList(),
        Modes = ["Direct"], ActiveMode = "Direct",
    };
}

/// <summary>Wiederherstellungsdaten auf der Platte: übersteht einen Absturz, wird beim nächsten Verbinden angewendet.</summary>
public sealed class RgbRestoreStore(string path)
{
    public sealed record Entry(string DeviceId, int ModeIndex, string ModeRaw, string Colors);
    private readonly object _l = new();
    private Dictionary<string, Entry>? _cache;

    private Dictionary<string, Entry> Load()
    {
        if (_cache is not null) return _cache;
        try { _cache = File.Exists(path) ? JsonSerializer.Deserialize<Dictionary<string, Entry>>(File.ReadAllText(path)) ?? [] : []; }
        catch { _cache = []; }
        return _cache;
    }
    private void Save() { try { Directory.CreateDirectory(Path.GetDirectoryName(path)!); var tmp = path + ".tmp"; File.WriteAllText(tmp, JsonSerializer.Serialize(_cache)); File.Move(tmp, path, true); } catch { } }
    public Entry? Get(string id) { lock (_l) return Load().GetValueOrDefault(id); }
    public IReadOnlyList<Entry> All() { lock (_l) return Load().Values.ToList(); }
    public void Put(Entry e) { lock (_l) { Load()[e.DeviceId] = e; Save(); } }
    public void Remove(string id) { lock (_l) { if (Load().Remove(id)) Save(); } }
}

/// <summary>Steuerung über den OpenRGB-SDK-Server.</summary>
public sealed class OpenRgbProvider(Func<(string host, int port)> endpoint, RgbRestoreStore restore) : IRgbProvider
{
    private readonly OpenRgbClient _c = new();
    private List<RgbDevice> _devices = [];
    private readonly Dictionary<string, OpenRgbClient.Controller> _raw = [];
    private readonly HashSet<string> _controlled = [];
    private DateTimeOffset _nextTry = DateTimeOffset.MinValue;
    private double _writeMs;
    private DateTimeOffset _nextRescan = DateTimeOffset.MinValue;
    private volatile bool _rescan;
    /// <summary>Geräte beim nächsten Durchlauf neu einlesen.</summary>
    public void Rescan() => _rescan = true;
    private readonly System.Collections.Concurrent.ConcurrentQueue<(string dev, string zone, int size)> _resize = new();
    /// <summary>Zonengröße ändern – wird im nächsten Durchlauf auf dem Lichtthread an OpenRGB geschickt.</summary>
    public string? RequestResize(string deviceId, string zone, int size)
    {
        var d = _devices.FirstOrDefault(x => x.Id == deviceId); var z = d?.Zones.FirstOrDefault(x => x.Name == zone);
        if (d is null || z is null) return "Gerät oder Zone nicht gefunden.";
        if (z.Max <= 0 || z.Min == z.Max) return "Die Größe dieser Zone lässt sich nicht ändern.";
        if (size < z.Min || size > z.Max) return $"Erlaubt sind {z.Min} bis {z.Max} LEDs.";
        _resize.Enqueue((deviceId, zone, size)); return null;
    }

    public string Id => "openrgb";
    public string Name => "OpenRGB";
    public bool Simulated => false;
    public RgbProviderStatus Status { get; private set; } = new("idle", "Noch nicht verbunden");
    public IReadOnlyList<RgbDevice> Devices => _devices;
    public double WriteMs => _writeMs;

    public void Poll(DateTimeOffset now)
    {
        try
        {
            if (_c.Connected)
            {
                _c.Drain();
                while (_resize.TryDequeue(out var rz))
                    if (_raw.TryGetValue(rz.dev, out var rc) && _devices.FirstOrDefault(x => x.Id == rz.dev) is { } rd)
                    {
                        var zi = rd.Zones.FindIndex(x => x.Name == rz.zone);
                        if (zi >= 0) { _c.ResizeZone(rd.ProviderIndex, zi, rz.size); _rescan = true; Log.Info($"OpenRGB: Zone {rz.zone} von {rd.Name} auf {rz.size} LEDs gesetzt"); }
                    }
                // OpenRGB meldet Zonengrößen-Änderungen (Resize) nicht immer – daher zusätzlich regelmäßig neu einlesen
                if (_c.DevicesChanged || _rescan || now >= _nextRescan) { _c.DevicesChanged = false; _rescan = false; _nextRescan = now + TimeSpan.FromSeconds(15); Discover(); }
                return;
            }
            if (now < _nextTry) return;
            _nextTry = now + TimeSpan.FromSeconds(8);
            var (host, port) = endpoint();
            Status = new("connecting", $"Verbinde mit {host}:{port} …");
            _c.Connect(host, port);
            Discover();
            Log.Info($"OpenRGB verbunden ({host}:{port}, Protokoll {_c.Protocol}/{_c.ServerProtocol}, {_devices.Count} Geräte)");
        }
        catch (Exception ex)
        {
            if (Status.State == "connected") Log.Warn("OpenRGB-Verbindung verloren: " + ex.Message, "openrgb");
            Status = new("error", ex.Message);
            _c.Dispose(); _devices = []; _controlled.Clear();
        }
    }

    private void Discover()
    {
        var n = _c.ControllerCount();
        var list = new List<RgbDevice>(); _raw.Clear();
        var seen = new Dictionary<string, int>();
        for (int i = 0; i < n; i++)
        {
            var c = _c.ControllerData(i);
            var type = c.Type is >= 0 and <= 18 ? (RgbDeviceType)c.Type : RgbDeviceType.Unknown;
            var baseId = $"openrgb:{Slug(c.Vendor)}:{Slug(c.Name)}:{Slug(c.Location)}";
            seen[baseId] = seen.GetValueOrDefault(baseId) + 1;
            var id = seen[baseId] > 1 ? $"{baseId}:{seen[baseId]}" : baseId;
            var direct = c.Modes.FindIndex(m => m.Name.Equals("Direct", StringComparison.OrdinalIgnoreCase) && m.PerLed);
            var perLedNoSave = c.Modes.Any(m => m.PerLed && !m.Saves);
            var leds = RgbGeometry.Layout(type, c.Zones, k => k < c.LedNames.Count ? c.LedNames[k] : $"LED {k + 1}");
            var (support, note) = direct >= 0
                ? (RgbSupport.Untested, "Echtzeit-Modus „Direct“ vorhanden – auf deiner Hardware noch nicht bestätigt")
                : perLedNoSave ? (RgbSupport.Partial, "Kein „Direct“-Modus – RØK1N steuert das Gerät nicht, um Schreibvorgänge in den Gerätespeicher zu vermeiden")
                : (RgbSupport.Unsupported, "Keine Einzel-LED-Steuerung – nur Hardware-Effekte des Geräts");
            var zones = c.Zones.Select((z, k) => new RgbZone(z.Name, z.Kind, c.Zones.Take(k).Sum(x => x.Count), z.Count, z.MatrixW, z.MatrixH, z.Min, z.Max)).ToList();
            var dev = new RgbDevice
            {
                Id = id, ProviderId = Id, ProviderIndex = i, Name = c.Name, Vendor = c.Vendor, Description = c.Description, Location = c.Location, Type = type,
                Leds = leds, Zones = zones, Modes = c.Modes.Select(m => m.Name).ToList(), ActiveMode = c.ActiveMode >= 0 && c.ActiveMode < c.Modes.Count ? c.Modes[c.ActiveMode].Name : null,
                DirectCapable = direct >= 0, HasBrightness = c.Modes.Any(m => m.Brightness), Support = support, SupportNote = note,
                // Mainboard-ARGB-Controller sind oft langsam
                MaxFps = type is RgbDeviceType.Motherboard or RgbDeviceType.LedStrip or RgbDeviceType.Ram ? 20 : 30,
                MirrorNote = type is RgbDeviceType.Motherboard or RgbDeviceType.LedStrip ? "Hängen mehrere Lüfter an einem Hub, zeigen sie dieselben Farben – sie sind dann nicht einzeln steuerbar." : null,
            };
            list.Add(dev); _raw[id] = c;
            // Rest aus einem Absturz: ursprünglichen Modus sofort wiederherstellen
            if (restore.Get(id) is { } e && !_controlled.Contains(id)) RestoreFrom(dev, e);
        }
        // Geändertes Gerät (z. B. neue Zonengröße) neu in den Echtzeit-Modus holen
        foreach (var d in list)
            if (_controlled.Contains(d.Id) && _devices.FirstOrDefault(o => o.Id == d.Id) is { } old && old.Leds.Count != d.Leds.Count)
            {
                _controlled.Remove(d.Id);
                Log.Info($"RGB: {d.Name} hat jetzt {d.Leds.Count} LEDs (vorher {old.Leds.Count})");
            }
        _devices = list;
        Status = new("connected", $"{list.Count} Geräte", $"Protokoll {_c.Protocol} (Server {_c.ServerProtocol})");
    }

    private static string Slug(string s) => new string(s.Where(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_' or '/').ToArray()).ToLowerInvariant();

    public bool TakeControl(RgbDevice d)
    {
        if (!_c.Connected || !d.DirectCapable || !_raw.TryGetValue(d.Id, out var c)) return false;
        if (_controlled.Contains(d.Id)) return true;
        if (c.ActiveMode >= 0 && c.ActiveMode < c.Modes.Count && restore.Get(d.Id) is null)
        {
            var cols = new byte[c.Colors.Length * 3];
            for (int i = 0; i < c.Colors.Length; i++) { cols[i * 3] = c.Colors[i].R; cols[i * 3 + 1] = c.Colors[i].G; cols[i * 3 + 2] = c.Colors[i].B; }
            restore.Put(new RgbRestoreStore.Entry(d.Id, c.ActiveMode, Convert.ToBase64String(c.Modes[c.ActiveMode].Raw), Convert.ToBase64String(cols)));
        }
        _c.SetDirect(d.ProviderIndex);
        _controlled.Add(d.Id);
        Log.Info($"RGB: {d.Name} in den Echtzeit-Modus geschaltet (vorheriger Modus gesichert)");
        return true;
    }

    public void Write(RgbDevice d, ReadOnlySpan<Rgb> colors)
    {
        if (!_controlled.Contains(d.Id)) return;
        var sw = Stopwatch.StartNew();
        _c.SetLeds(d.ProviderIndex, colors);
        _writeMs = _writeMs * 0.9 + sw.Elapsed.TotalMilliseconds * 0.1;
    }

    public void Release(RgbDevice d)
    {
        if (!_controlled.Remove(d.Id)) return;
        if (restore.Get(d.Id) is { } e) RestoreFrom(d, e);
    }

    private void RestoreFrom(RgbDevice d, RgbRestoreStore.Entry e)
    {
        try
        {
            var raw = Convert.FromBase64String(e.ModeRaw);
            var cb = Convert.FromBase64String(e.Colors);
            var cols = new Rgb[cb.Length / 3];
            for (int i = 0; i < cols.Length; i++) cols[i] = new Rgb(cb[i * 3], cb[i * 3 + 1], cb[i * 3 + 2]);
            // Erst Farben (für Modi mit Einzel-LED-Farben), dann den Modus selbst
            if (cols.Length == d.Leds.Count && cols.Length > 0) _c.SetLeds(d.ProviderIndex, cols);
            _c.SetMode(d.ProviderIndex, e.ModeIndex, raw);
            restore.Remove(d.Id);
            Log.Info($"RGB: {d.Name} – ursprünglicher Modus wiederhergestellt");
        }
        catch (Exception ex) { Log.Warn($"RGB: Wiederherstellen von {d.Name} fehlgeschlagen – {ex.Message}", "rgb-restore"); }
    }

    public void ReleaseAll() { foreach (var d in _devices.Where(x => _controlled.Contains(x.Id)).ToList()) Release(d); }

    public void Dispose() { try { if (_c.Connected) ReleaseAll(); } catch { } _c.Dispose(); }
}

/// <summary>Andere RGB-Programme, die dieselben Geräte steuern können.</summary>
public static class RgbConflicts
{
    private static readonly (string process, string name)[] Known =
    [
        ("iCUE", "Corsair iCUE"), ("NGenuity2", "HyperX NGENUITY"), ("NGENUITY", "HyperX NGENUITY"), ("HyperX NGENUITY", "HyperX NGENUITY"),
        ("MSI.CentralServer", "MSI Center"), ("MSI Center", "MSI Center"), ("LEDKeeper2", "MSI Mystic Light"), ("MysticLight", "MSI Mystic Light"),
        ("SignalRgb", "SignalRGB"), ("SignalRGB", "SignalRGB"), ("ArmouryCrate", "ASUS Armoury Crate"), ("LightingService", "ASUS Aura"),
        ("RzSDKService", "Razer Chroma"), ("Razer Synapse 3", "Razer Synapse"), ("lghub", "Logitech G HUB"), ("NZXT CAM", "NZXT CAM"),
        ("L-Connect 3", "Lian Li L-Connect"), ("RGBFusion", "Gigabyte RGB Fusion"), ("GCC", "Gigabyte Control Center"), ("PolyChrome RGB", "ASRock Polychrome"),
    ];

    public static IReadOnlyList<string> Detect()
    {
        var found = new SortedSet<string>();
        foreach (var (p, n) in Known)
        {
            try { var ps = Process.GetProcessesByName(p); if (ps.Length > 0) found.Add(n); foreach (var x in ps) x.Dispose(); } catch { }
        }
        return found.ToList();
    }

    public static bool OpenRgbRunning()
    {
        try { var ps = Process.GetProcessesByName("OpenRGB"); var r = ps.Length > 0; foreach (var x in ps) x.Dispose(); return r; } catch { return false; }
    }
}

/// <summary>Startet ein installiertes OpenRGB bei Bedarf – mit SDK-Server nur auf diesem PC (127.0.0.1).</summary>
public static class OpenRgbLauncher
{
    public static string? FindExe()
    {
        if (!OperatingSystem.IsWindows()) return null;
        foreach (var root in new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) + "\\Programs" })
        {
            if (string.IsNullOrEmpty(root)) continue;
            var p = Path.Combine(root, "OpenRGB", "OpenRGB.exe");
            if (File.Exists(p)) return p;
        }
        try
        {
            foreach (var hive in new[] { Microsoft.Win32.Registry.LocalMachine, Microsoft.Win32.Registry.CurrentUser })
            {
                using var k = hive.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall");
                if (k is null) continue;
                foreach (var n in k.GetSubKeyNames())
                {
                    using var sk = k.OpenSubKey(n);
                    if (sk?.GetValue("DisplayName") is string dn && dn.StartsWith("OpenRGB", StringComparison.OrdinalIgnoreCase)
                        && sk.GetValue("InstallLocation") is string loc && File.Exists(Path.Combine(loc, "OpenRGB.exe"))) return Path.Combine(loc, "OpenRGB.exe");
                }
            }
        }
        catch { }
        return null;
    }

    public static bool Start(string exe, int port)
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo(exe, $"--server --server-host 127.0.0.1 --server-port {port} --startminimized")
            { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe)! });
            Log.Info($"OpenRGB gestartet (SDK-Server 127.0.0.1:{port}): {exe}");
            return p is not null;
        }
        catch (Exception ex) { Log.Warn("OpenRGB ließ sich nicht starten: " + ex.Message, "openrgb-start"); return false; }
    }
}
