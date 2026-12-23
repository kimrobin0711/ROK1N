using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Rok1n.Core.Engine;
using Rok1n.Core.Models;

namespace Rok1n.Server;

/// <summary>
/// Verteilt Snapshots per WebSocket. Pro Client eine begrenzte Warteschlange (nur der neueste Snapshot zählt):
/// langsame Clients (z. B. Smartphone im WLAN) bremsen weder die Messung noch andere Clients.
/// </summary>
public sealed class WebSocketHub
{
    private readonly MonitorEngine _engine;
    private readonly ConcurrentDictionary<string, Client> _clients = new();
    private readonly JsonSerializerOptions _json;

    private sealed class Client
    {
        public required string Id; public required WebSocket Socket; public required Channel<ReadOnlyMemory<byte>> Queue;
        public bool Remote; public string? Kind;
    }

    public WebSocketHub(MonitorEngine engine, JsonSerializerOptions json)
    {
        _engine = engine; _json = json;
        engine.SnapshotReady += (_, s) => Broadcast("snapshot", s, null);
    }

    public int Count => _clients.Count;

    public void Broadcast(string type, object data, string? systemId)
    {
        if (_clients.IsEmpty) return;
        var bytes = JsonSerializer.SerializeToUtf8Bytes(new { type, systemId, data }, _json);
        foreach (var c in _clients.Values)
        {
            // Snapshots entfernter Systeme nicht an Agenten zurückspiegeln (verhindert Schleifen bei Multi-PC)
            if (type == "remote" && c.Kind == "agent") continue;
            c.Queue.Writer.TryWrite(bytes);
        }
    }

    public async Task Handle(WebSocket socket, bool remote, CancellationToken ct)
    {
        var id = Guid.NewGuid().ToString("N");
        var client = new Client
        {
            Id = id, Socket = socket, Remote = remote,
            Queue = Channel.CreateBounded<ReadOnlyMemory<byte>>(new BoundedChannelOptions(2) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true })
        };
        _clients[id] = client;
        _engine.SetClient(id, new ClientState(true, false, false));
        if (_engine.Latest is { } latest)
            client.Queue.Writer.TryWrite(JsonSerializer.SerializeToUtf8Bytes(new { type = "snapshot", data = latest }, _json));

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var sender = Task.Run(async () =>
        {
            try
            {
                await foreach (var msg in client.Queue.Reader.ReadAllAsync(cts.Token))
                    await socket.SendAsync(msg, WebSocketMessageType.Text, true, cts.Token);
            }
            catch { /* Verbindung beendet */ }
        });

        var buf = new byte[4096];
        try
        {
            while (socket.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var r = await socket.ReceiveAsync(buf, ct);
                if (r.MessageType == WebSocketMessageType.Close) break;
                if (r.Count is > 0 and < 4096 && r.EndOfMessage) HandleMessage(client, Encoding.UTF8.GetString(buf, 0, r.Count));
            }
        }
        catch { }
        finally
        {
            _clients.TryRemove(id, out _);
            _engine.SetClient(id, null);
            cts.Cancel();
            try { await sender; } catch { }
            if (socket.State is WebSocketState.Open or WebSocketState.CloseReceived)
                try { await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None); } catch { }
        }
    }

    private void HandleMessage(Client c, string text)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            if (root.TryGetProperty("type", out var t) && t.GetString() == "state")
            {
                bool B(string n) => root.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.True;
                c.Kind = root.TryGetProperty("kind", out var k) ? k.GetString() : null;
                _engine.SetClient(c.Id, new ClientState(B("visible"), B("readings"), c.Kind == "overlay"));
            }
        }
        catch { /* ungültige Nachricht ignorieren */ }
    }
}
