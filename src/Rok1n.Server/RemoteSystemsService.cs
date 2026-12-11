using System.Collections.Concurrent;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text.Json;
using Rok1n.Core.Models;

namespace Rok1n.Server;

public sealed record RemoteStatus(string Id, string Name, string BaseUrl, bool Enabled, string State, string? Error, DateTimeOffset? LastUpdate, SystemSnapshot? Latest);

/// <summary>
/// Multi-PC: Diese Instanz verbindet sich als Client mit anderen RØK1N-Instanzen (Agent oder Desktop)
/// und leitet deren Live-Snapshots an die eigenen Clients weiter. Historie bleibt auf dem jeweiligen System
/// und wird bei Bedarf per REST abgefragt (Proxy).
/// </summary>
public sealed class RemoteSystemsService : IDisposable
{
    private readonly SettingsStore _store;
    private readonly WebSocketHub _hub;
    private readonly JsonSerializerOptions _json;
    private readonly ConcurrentDictionary<string, Conn> _conns = new();
    private readonly CancellationTokenSource _cts = new();
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(8) };

    private sealed class Conn { public CancellationTokenSource Cts = new(); public string State = "connecting"; public string? Error; public DateTimeOffset? Last; public SystemSnapshot? Latest; public Task? Task; }

    public RemoteSystemsService(SettingsStore store, WebSocketHub hub, JsonSerializerOptions json)
    {
        _store = store; _hub = hub; _json = json;
        Sync();
        store.Changed += (_, _) => Sync();
    }

    public void Sync()
    {
        var cfg = _store.Settings.RemoteSystems.Where(r => r.Enabled && !string.IsNullOrEmpty(r.Token)).ToDictionary(r => r.Id);
        foreach (var id in _conns.Keys.Where(k => !cfg.ContainsKey(k)).ToList())
            if (_conns.TryRemove(id, out var c)) c.Cts.Cancel();
        foreach (var r in cfg.Values)
            if (!_conns.ContainsKey(r.Id))
            {
                var c = new Conn();
                _conns[r.Id] = c;
                c.Task = Task.Run(() => Run(r.Id, c, CancellationTokenSource.CreateLinkedTokenSource(_cts.Token, c.Cts.Token).Token));
            }
    }

    public IReadOnlyList<RemoteStatus> Status() =>
        _store.Settings.RemoteSystems.Select(r =>
        {
            _conns.TryGetValue(r.Id, out var c);
            return new RemoteStatus(r.Id, r.Name, r.BaseUrl, r.Enabled, c?.State ?? (r.Enabled ? "idle" : "disabled"), c?.Error, c?.Last, c?.Latest);
        }).ToList();

    private async Task Run(string id, Conn c, CancellationToken ct)
    {
        var backoff = 1;
        while (!ct.IsCancellationRequested)
        {
            var cfg = _store.Settings.RemoteSystems.FirstOrDefault(r => r.Id == id);
            if (cfg is null) return;
            try
            {
                c.State = "connecting";
                using var ws = new ClientWebSocket();
                ws.Options.SetRequestHeader("Authorization", "Bearer " + cfg.Token);
                ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(15);
                var uri = new UriBuilder(cfg.BaseUrl.TrimEnd('/') + "/ws") { Scheme = cfg.BaseUrl.StartsWith("https", StringComparison.OrdinalIgnoreCase) ? "wss" : "ws" }.Uri;
                await ws.ConnectAsync(uri, ct);
                var hello = JsonSerializer.SerializeToUtf8Bytes(new { type = "state", visible = true, kind = "agent" });
                await ws.SendAsync(hello, WebSocketMessageType.Text, true, ct);
                c.State = "online"; c.Error = null; backoff = 1;
                var buffer = new byte[1 << 16]; using var ms = new MemoryStream();
                while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    ms.SetLength(0);
                    WebSocketReceiveResult r;
                    do { r = await ws.ReceiveAsync(buffer, ct); ms.Write(buffer, 0, r.Count); } while (!r.EndOfMessage && ms.Length < 4_000_000);
                    if (r.MessageType == WebSocketMessageType.Close) break;
                    using var doc = JsonDocument.Parse(ms.ToArray());
                    if (doc.RootElement.GetProperty("type").GetString() != "snapshot") continue;
                    var snap = doc.RootElement.GetProperty("data").Deserialize<SystemSnapshot>(_json);
                    if (snap is null) continue;
                    c.Latest = snap with { SystemId = id, SystemName = cfg.Name };
                    c.Last = DateTimeOffset.UtcNow;
                    _hub.Broadcast("remote", c.Latest, id);
                }
                c.State = "offline";
            }
            catch (OperationCanceledException) { return; }
            catch (Exception ex) { c.State = "offline"; c.Error = ex.Message; }
            await Task.Delay(TimeSpan.FromSeconds(Math.Min(60, backoff *= 2)), ct).ContinueWith(_ => { });
        }
    }

    /// <summary>Koppelt ein entferntes System über dessen Pairing-Code und speichert das erhaltene Geräte-Token.</summary>
    public async Task<(bool ok, string? error, RemoteSystemConfig? cfg)> Add(string name, string baseUrl, string code, CancellationToken ct)
    {
        try
        {
            baseUrl = baseUrl.Trim().TrimEnd('/');
            if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https")) return (false, "Ungültige Adresse", null);
            var resp = await _http.PostAsJsonAsync(baseUrl + "/api/auth/pair", new { code, deviceName = $"RØK1N {_store.Settings.SystemName}" }, ct);
            if (!resp.IsSuccessStatusCode) return (false, $"Pairing abgelehnt ({(int)resp.StatusCode})", null);
            var body = await resp.Content.ReadFromJsonAsync<JsonElement>(ct);
            var token = body.GetProperty("token").GetString();
            if (string.IsNullOrEmpty(token)) return (false, "Kein Token erhalten", null);
            var cfg = new RemoteSystemConfig { Name = string.IsNullOrWhiteSpace(name) ? u.Host : name.Trim(), BaseUrl = baseUrl, Token = token };
            _store.Update(s => s.RemoteSystems.Add(cfg));
            return (true, null, cfg);
        }
        catch (Exception ex) { return (false, ex.Message, null); }
    }

    public async Task<HttpResponseMessage?> Proxy(string id, string pathAndQuery, CancellationToken ct)
    {
        var cfg = _store.Settings.RemoteSystems.FirstOrDefault(r => r.Id == id);
        if (cfg is null) return null;
        var req = new HttpRequestMessage(HttpMethod.Get, cfg.BaseUrl.TrimEnd('/') + pathAndQuery);
        req.Headers.Authorization = new("Bearer", cfg.Token);
        return await _http.SendAsync(req, ct);
    }

    public void Dispose() { _cts.Cancel(); _http.Dispose(); }
}
