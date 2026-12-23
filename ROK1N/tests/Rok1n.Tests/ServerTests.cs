using System.Net;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Rok1n.Core.Demo;
using Rok1n.Server;

namespace Rok1n.Tests;

public sealed class ServerFixture : IAsyncLifetime
{
    public Rok1nHost Host { get; private set; } = null!;
    public string Dir { get; } = Path.Combine(Path.GetTempPath(), "rok1n-srv-" + Guid.NewGuid().ToString("N"));
    public HttpClient Anon { get; } = new();
    public HttpClient Local { get; } = new();
    public string Base => Host.LocalUrl;

    public async Task InitializeAsync()
    {
        Host = new Rok1nHost(new Rok1nHostOptions { DataDirectory = Dir, SourceFactory = () => new DemoSensorSource(7), PortOverride = 0 });
        await Host.StartAsync();
        Local.DefaultRequestHeaders.Authorization = new("Bearer", Host.Store.Settings.LocalToken);
        for (int i = 0; i < 50 && Host.Engine.Latest is null; i++) await Task.Delay(100);
    }

    public async Task DisposeAsync()
    {
        await Host.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(Dir, true); } catch { }
    }
}

public class ServerTests(ServerFixture f) : IClassFixture<ServerFixture>
{
    [Fact]
    public async Task Binds_only_to_loopback_by_default()
    {
        Assert.False(f.Host.Store.Settings.NetworkAccess.LanEnabled);
        Assert.False(f.Host.LanBound);
        var r = await f.Anon.GetAsync(f.Base + "/api/ping");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
    }

    [Theory]
    [InlineData("/api/snapshot")] [InlineData("/api/settings")] [InlineData("/api/history?metric=cpu.load")] [InlineData("/api/sensors")] [InlineData("/api/devices")]
    public async Task Api_requires_token(string path)
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.Anon.GetAsync(f.Base + path)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await f.Local.GetAsync(f.Base + path)).StatusCode);
    }

    [Fact]
    public async Task Foreign_origin_is_rejected()
    {
        var req = new HttpRequestMessage(HttpMethod.Get, f.Base + "/api/snapshot");
        req.Headers.Add("Origin", "https://evil.example");
        req.Headers.Authorization = new("Bearer", f.Host.Store.Settings.LocalToken);
        Assert.Equal(HttpStatusCode.Forbidden, (await f.Anon.SendAsync(req)).StatusCode);
    }

    [Fact]
    public async Task Snapshot_is_marked_demo_and_has_health()
    {
        var s = await f.Local.GetFromJsonAsync<JsonElement>(f.Base + "/api/snapshot");
        Assert.True(s.GetProperty("isDemo").GetBoolean());
        Assert.InRange(s.GetProperty("health").GetProperty("score").GetInt32(), 0, 100);
        Assert.StartsWith("Schätzung", s.GetProperty("power").GetProperty("estimateMethod").GetString());
    }

    [Fact]
    public async Task Pairing_issues_revocable_device_token_and_wrong_codes_lock_out()
    {
        var (code, _) = f.Host.Auth.CreatePairingCode();
        var bad = await f.Anon.PostAsJsonAsync(f.Base + "/api/auth/pair", new { code = "falsch", deviceName = "x" });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
        var ok = await f.Anon.PostAsJsonAsync(f.Base + "/api/auth/pair", new { code, deviceName = "iPhone" });
        ok.EnsureSuccessStatusCode();
        var body = await ok.Content.ReadFromJsonAsync<JsonElement>();
        var token = body.GetProperty("token").GetString()!;
        Assert.Contains(ok.Headers.GetValues("Set-Cookie"), c => c.Contains("httponly", StringComparison.OrdinalIgnoreCase) && c.Contains("samesite=strict", StringComparison.OrdinalIgnoreCase));
        // Token wird nur gehasht gespeichert
        Assert.DoesNotContain(token, File.ReadAllText(Path.Combine(f.Dir, "settings.json")));

        using var dev = new HttpClient(); dev.DefaultRequestHeaders.Authorization = new("Bearer", token);
        Assert.Equal(HttpStatusCode.OK, (await dev.GetAsync(f.Base + "/api/snapshot")).StatusCode);
        // Geräte dürfen keine Netzwerk-/Geräteverwaltung
        Assert.Equal(HttpStatusCode.Forbidden, (await dev.GetAsync(f.Base + "/api/devices")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await dev.PostAsJsonAsync(f.Base + "/api/lan", new { enabled = true })).StatusCode);

        var devices = await f.Local.GetFromJsonAsync<JsonElement>(f.Base + "/api/devices");
        var id = devices.EnumerateArray().First(d => d.GetProperty("name").GetString() == "iPhone").GetProperty("id").GetString();
        await f.Local.DeleteAsync(f.Base + "/api/devices/" + id);
        Assert.Equal(HttpStatusCode.Unauthorized, (await dev.GetAsync(f.Base + "/api/snapshot")).StatusCode);
    }

    [Fact]
    public async Task Device_cannot_change_executable_paths()
    {
        var (code, _) = f.Host.Auth.CreatePairingCode();
        var token = (await (await f.Anon.PostAsJsonAsync(f.Base + "/api/auth/pair", new { code, deviceName = "t" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
        using var dev = new HttpClient(); dev.DefaultRequestHeaders.Authorization = new("Bearer", token);
        var r = await dev.PutAsJsonAsync(f.Base + "/api/settings", new { gaming = new { presentMonPath = @"C:\evil.exe", autoDetect = true, excludeExecutables = Array.Empty<string>(), includeExecutables = Array.Empty<string>() } });
        r.EnsureSuccessStatusCode();
        Assert.NotEqual(@"C:\evil.exe", f.Host.Store.Settings.Gaming.PresentMonPath);
    }

    [Fact]
    public async Task Settings_update_is_validated_and_persisted()
    {
        var r = await f.Local.PutAsJsonAsync(f.Base + "/api/settings", new { polling = new { activeIntervalMs = 10, backgroundIntervalMs = 5000, gamingIntervalMs = 1000, processScanEvery = 3, staticInfoRefreshMinutes = 10 }, systemName = "Rig" });
        r.EnsureSuccessStatusCode();
        Assert.Equal(250, f.Host.Store.Settings.Polling.ActiveIntervalMs); // auf Minimum begrenzt
        Assert.Contains("\"systemName\": \"Rig\"", File.ReadAllText(Path.Combine(f.Dir, "settings.json")));
    }

    [Fact]
    public async Task WebSocket_streams_snapshots_and_rejects_without_token()
    {
        var wsUri = new Uri(f.Base.Replace("http", "ws") + "/ws");
        using (var anon = new ClientWebSocket())
            await Assert.ThrowsAnyAsync<WebSocketException>(() => anon.ConnectAsync(wsUri, CancellationToken.None));

        using var ws = new ClientWebSocket();
        ws.Options.SetRequestHeader("Authorization", "Bearer " + f.Host.Store.Settings.LocalToken);
        await ws.ConnectAsync(wsUri, CancellationToken.None);
        await ws.SendAsync(Encoding.UTF8.GetBytes("{\"type\":\"state\",\"visible\":true}"), WebSocketMessageType.Text, true, CancellationToken.None);
        var buf = new byte[1 << 20];
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var r = await ws.ReceiveAsync(buf, cts.Token);
        using var doc = JsonDocument.Parse(buf.AsMemory(0, r.Count));
        Assert.Equal("snapshot", doc.RootElement.GetProperty("type").GetString());
        Assert.True(f.Host.Engine.ClientCount >= 1);
    }

    [Fact]
    public async Task Export_returns_csv_with_bom()
    {
        await Task.Delay(1200);
        f.Host.History.Flush(true);
        var r = await f.Local.GetAsync(f.Base + "/api/export?format=csv&metric=cpu.load");
        r.EnsureSuccessStatusCode();
        Assert.Equal("text/csv", r.Content.Headers.ContentType?.MediaType);
        var bytes = await r.Content.ReadAsByteArrayAsync();
        Assert.Equal(0xEF, bytes[0]);
        Assert.Contains("timestamp;metric;unit;avg;min;max", Encoding.UTF8.GetString(bytes));
    }
}

public class BruteForceTests
{
    [Fact]
    public async Task Ten_failures_lock_the_client()
    {
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-bf-" + Guid.NewGuid().ToString("N"));
        await using var host = new Rok1nHost(new Rok1nHostOptions { DataDirectory = dir, SourceFactory = () => new DemoSensorSource(1), PortOverride = 0 });
        await host.StartAsync();
        using var c = new HttpClient(); c.DefaultRequestHeaders.Authorization = new("Bearer", "falsch");
        for (int i = 0; i < 10; i++) Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync(host.LocalUrl + "/api/snapshot")).StatusCode);
        Assert.Equal((HttpStatusCode)429, (await c.GetAsync(host.LocalUrl + "/api/snapshot")).StatusCode);
    }
}
