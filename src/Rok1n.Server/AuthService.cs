using System.Collections.Concurrent;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Http;

namespace Rok1n.Server;

public enum Principal { None, Local, Device }

/// <summary>
/// Zugriffsschutz:
///  • Jeder API-/WebSocket-Zugriff benötigt ein Token – auch auf 127.0.0.1 (schützt vor fremden Webseiten im Browser,
///    die sonst ws://127.0.0.1 ansprechen könnten).
///  • Lokales Token: für die Desktop-App und den lokalen Browser (nur über Loopback akzeptiert).
///  • Geräte-Token: entstehen durch Pairing mit einem zeitlich begrenzten Pairing-Code (QR) und sind einzeln widerrufbar.
///  • Brute-Force-Schutz: nach 10 Fehlversuchen pro IP und Minute 5 Minuten Sperre.
///  • Origin-Prüfung für WebSocket und schreibende Anfragen.
/// </summary>
public sealed class AuthService
{
    public const string CookieName = "rok1n_t";
    private readonly SettingsStore _store;
    private readonly ConcurrentDictionary<IPAddress, (int fails, DateTimeOffset windowStart, DateTimeOffset? lockedUntil)> _fails = new();
    private string? _pairingCode; private DateTimeOffset _pairingExpires;
    private readonly object _l = new();

    public AuthService(SettingsStore store) { _store = store; }

    public static bool IsLoopback(HttpContext ctx) => ctx.Connection.RemoteIpAddress is { } ip && IPAddress.IsLoopback(ip);

    public static string? ExtractToken(HttpContext ctx)
    {
        var h = ctx.Request.Headers.Authorization.ToString();
        if (h.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) return h[7..].Trim();
        if (ctx.Request.Cookies.TryGetValue(CookieName, out var c) && !string.IsNullOrEmpty(c)) return c;
        // Query-Token nur für WebSocket-Verbindungen (Browser können dort keine Header setzen)
        if (ctx.WebSockets.IsWebSocketRequest && ctx.Request.Query.TryGetValue("token", out var q)) return q.ToString();
        return null;
    }

    private static bool FixedEquals(string a, string b) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));

    public bool IsLocked(IPAddress? ip) =>
        ip is not null && _fails.TryGetValue(ip, out var f) && f.lockedUntil is { } u && u > DateTimeOffset.UtcNow;

    public void RegisterFailure(IPAddress? ip)
    {
        if (ip is null) return;
        var now = DateTimeOffset.UtcNow;
        _fails.AddOrUpdate(ip, _ => (1, now, null), (_, f) =>
        {
            if (now - f.windowStart > TimeSpan.FromMinutes(1)) f = (0, now, f.lockedUntil);
            var n = f.fails + 1;
            return (n, f.windowStart, n >= 10 ? now.AddMinutes(5) : f.lockedUntil);
        });
    }

    public Principal Authenticate(HttpContext ctx, out PairedDevice? device)
    {
        device = null;
        var token = ExtractToken(ctx);
        if (string.IsNullOrEmpty(token)) return Principal.None;
        var loopback = IsLoopback(ctx);
        if (loopback && FixedEquals(token, _store.Settings.LocalToken)) return Principal.Local;
        if (!loopback && !_store.Settings.NetworkAccess.LanEnabled) return Principal.None;
        var hash = SettingsStore.Hash(token);
        device = _store.State.Devices.FirstOrDefault(d => FixedEquals(d.TokenHash, hash));
        if (device is null) return Principal.None;
        if (device.LastSeen is null || DateTimeOffset.UtcNow - device.LastSeen > TimeSpan.FromMinutes(5))
        {
            device.LastSeen = DateTimeOffset.UtcNow; device.LastIp = ctx.Connection.RemoteIpAddress?.ToString();
            try { _store.Save(); } catch { }
        }
        return Principal.Device;
    }

    /// <summary>Origin muss fehlen (native Clients) oder zum angefragten Host passen.</summary>
    public static bool OriginAllowed(HttpContext ctx)
    {
        var origin = ctx.Request.Headers.Origin.ToString();
        if (string.IsNullOrEmpty(origin)) return true;
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var o)) return false;
        var host = ctx.Request.Host;
        return string.Equals(o.Authority, host.Value, StringComparison.OrdinalIgnoreCase)
               || (host.Host is "127.0.0.1" or "localhost" && o.Host is "127.0.0.1" or "localhost" && o.Port == (host.Port ?? 80));
    }

    public (string code, DateTimeOffset expires) CreatePairingCode()
    {
        lock (_l)
        {
            // 128 Bit Zufall, im QR-Code enthalten; manuell eintippbar über die ersten Zeichen ist bewusst nicht vorgesehen.
            _pairingCode = SettingsStore.NewToken(16);
            _pairingExpires = DateTimeOffset.UtcNow.AddMinutes(10);
            return (_pairingCode, _pairingExpires);
        }
    }

    public void CancelPairing() { lock (_l) _pairingCode = null; }

    public (bool ok, string? token, PairedDevice? device) Pair(string code, string deviceName)
    {
        lock (_l)
        {
            if (_pairingCode is null || DateTimeOffset.UtcNow > _pairingExpires || !FixedEquals(code, _pairingCode)) return (false, null, null);
            var token = SettingsStore.NewToken();
            var dev = new PairedDevice { Name = string.IsNullOrWhiteSpace(deviceName) ? "Gerät" : deviceName[..Math.Min(60, deviceName.Length)], TokenHash = SettingsStore.Hash(token) };
            _store.State.Devices.Add(dev);
            _store.Save();
            return (true, token, dev);
        }
    }

    public bool PairingActive { get { lock (_l) return _pairingCode is not null && DateTimeOffset.UtcNow < _pairingExpires; } }
}
