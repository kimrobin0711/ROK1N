using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Rok1n.Core.Models;

namespace Rok1n.Server;

public sealed class PairedDevice
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..10];
    public string Name { get; set; } = "";
    public string TokenHash { get; set; } = "";
    public DateTimeOffset Created { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? LastSeen { get; set; }
    public string? LastIp { get; set; }
}

public sealed class PersistedState
{
    public Rok1nSettings Settings { get; set; } = new();
    public List<PairedDevice> Devices { get; set; } = [];
}

/// <summary>
/// Persistiert Einstellungen als JSON (atomar über temporäre Datei). Geheimnisse:
///  • lokales Token: zufällig, nur im Benutzerprofil (bzw. im portablen Datenordner) gespeichert
///  • Geräte-Tokens: nur als SHA-256-Hash gespeichert
///  • Tokens entfernter Systeme: über den optionalen Protector (Windows: DPAPI) verschlüsselt
/// </summary>
public sealed class SettingsStore
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true, Converters = { new JsonStringEnumConverter() }
    };

    private readonly string _path;
    private readonly object _l = new();
    private readonly Func<string, string>? _protect, _unprotect;
    public PersistedState State { get; private set; }
    public string DataDirectory { get; }
    public event EventHandler? Changed;

    public SettingsStore(string dataDirectory, Func<string, string>? protect = null, Func<string, string>? unprotect = null)
    {
        DataDirectory = dataDirectory; _protect = protect; _unprotect = unprotect;
        Directory.CreateDirectory(dataDirectory);
        _path = Path.Combine(dataDirectory, "settings.json");
        State = Load();
        var dirty = false;
        if (string.IsNullOrEmpty(State.Settings.LocalToken)) { State.Settings.LocalToken = NewToken(); dirty = true; }
        // Neue Installation: direkt aktuelles Format. Bestehende Datei: alte Pauschalgrenzen migrieren.
        if (!File.Exists(_path)) State.Settings.SchemaVersion = 2;
        else if (Rok1n.Core.Thermal.ThermalProfiles.Migrate(State.Settings)) dirty = true;
        if (dirty) Save();
    }

    public Rok1nSettings Settings => State.Settings;

    public static string NewToken(int bytes = 32) => Base64Url(RandomNumberGenerator.GetBytes(bytes));
    public static string Base64Url(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    public static string Hash(string token) => Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(token)));

    private PersistedState Load()
    {
        try
        {
            if (File.Exists(_path))
            {
                var s = JsonSerializer.Deserialize<PersistedState>(File.ReadAllText(_path), Json) ?? new();
                if (_unprotect is not null)
                    foreach (var r in s.Settings.RemoteSystems)
                        if (r.Token.StartsWith("dpapi:")) try { r.Token = _unprotect(r.Token[6..]); } catch { r.Token = ""; }
                return s;
            }
        }
        catch (Exception ex)
        {
            // Beschädigte Datei sichern, nicht überschreiben
            try { File.Copy(_path, _path + $".broken-{DateTime.Now:yyyyMMddHHmmss}", true); } catch { }
            System.Diagnostics.Trace.TraceError("settings.json unlesbar: " + ex.Message);
        }
        return new PersistedState();
    }

    public void Save()
    {
        lock (_l)
        {
            var copy = JsonSerializer.Deserialize<PersistedState>(JsonSerializer.Serialize(State, Json), Json)!;
            if (_protect is not null)
                foreach (var r in copy.Settings.RemoteSystems)
                    if (!string.IsNullOrEmpty(r.Token)) r.Token = "dpapi:" + _protect(r.Token);
            var tmp = _path + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(copy, Json));
            File.Move(tmp, _path, true);
        }
        Changed?.Invoke(this, EventArgs.Empty);
    }

    public void Update(Action<Rok1nSettings> change) { lock (_l) change(State.Settings); Save(); }
}
