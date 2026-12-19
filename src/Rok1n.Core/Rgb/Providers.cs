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
    private RgbDevice Board() => Make("sim:board", "Simuliertes Mainboard", RgbDeviceType.Motherboard, [new("Onboard", "linear", 6, 0, 0, null)], i => $"LED {i + 1}");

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
                if (_c.DevicesChanged) { _c.DevicesChanged = false; Discover(); }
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
            var zones = c.Zones.Select((z, k) => new RgbZone(z.Name, z.Kind, c.Zones.Take(k).Sum(x => x.Count), z.Count, z.MatrixW, z.MatrixH)).ToList();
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
