using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging;
using Rok1n.Core.Engine;
using Rok1n.Core.History;
using Rok1n.Core.Sensors;

namespace Rok1n.Server;

public sealed class Rok1nHostOptions
{
    public required string DataDirectory { get; init; }
    public required Func<ISensorSource> SourceFactory { get; init; }
    public string? WebRoot { get; init; }
    public Func<string, string>? Protect { get; init; }
    public Func<string, string>? Unprotect { get; init; }
    /// <summary>Port-Override (Tests). 0 = automatisch freien Port wählen.</summary>
    public int? PortOverride { get; init; }
}

/// <summary>
/// Startet Messung, Historie und den lokalen Webserver. Standardmäßig wird ausschließlich 127.0.0.1 gebunden;
/// nur bei ausdrücklich aktiviertem LAN-Zugriff zusätzlich alle Netzwerkschnittstellen.
/// </summary>
public sealed class Rok1nHost : IAsyncDisposable
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter() },
        NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals
    };

    private readonly Rok1nHostOptions _o;
    private WebApplication? _app;
    public SettingsStore Store { get; }
    public MonitorEngine Engine { get; }
    public HistoryStore History { get; }
    public AuthService Auth { get; }
    public WebSocketHub Hub { get; }
    public RemoteSystemsService Remotes { get; }
    public int Port { get; private set; }
    public bool LanBound { get; private set; }
    public string? LanError { get; private set; }
    public string LocalUrl => $"http://127.0.0.1:{Port}";
    public event EventHandler? Restarted;

    public Rok1nHost(Rok1nHostOptions o)
    {
        _o = o;
        Store = new SettingsStore(o.DataDirectory, o.Protect, o.Unprotect);
        History = new HistoryStore(Path.Combine(o.DataDirectory, "history.db"), Store.Settings.History);
        Rok1n.Core.Util.Log.Configure(o.DataDirectory);
        Engine = new MonitorEngine(o.SourceFactory(), () => Store.Settings, History);
        Auth = new AuthService(Store);
        Hub = new WebSocketHub(Engine, Json);
        Remotes = new RemoteSystemsService(Store, Hub, Json);
    }

    public async Task StartAsync()
    {
        Engine.Start();
        await StartWebAsync();
    }

    /// <summary>Neustart des Webservers (z. B. nach Aktivieren/Deaktivieren des LAN-Zugriffs). Die Messung läuft weiter.</summary>
    public async Task RestartWebAsync()
    {
        if (_app is not null) { await _app.StopAsync(); await _app.DisposeAsync(); _app = null; }
        await StartWebAsync();
        Restarted?.Invoke(this, EventArgs.Empty);
    }

    private async Task StartWebAsync()
    {
        var net = Store.Settings.NetworkAccess;
        var wantLan = net.LanEnabled;
        var ports = _o.PortOverride is { } po ? [po] : Enumerable.Range(net.Port, 10).ToArray();
        Exception? last = null;
        foreach (var port in ports)
        {
            foreach (var lan in wantLan ? new[] { true, false } : new[] { false })
            {
                try
                {
                    _app = Build(port, lan);
                    await _app.StartAsync();
                    Port = port == 0 ? new Uri(_app.Urls.First()).Port : port;
                    LanBound = lan;
                    LanError = wantLan && !lan ? $"LAN-Bindung fehlgeschlagen: {last?.Message}" : null;
                    return;
                }
                catch (Exception ex)
                {
                    last = ex;
                    if (_app is not null) { try { await _app.DisposeAsync(); } catch { } _app = null; }
                }
            }
        }
        throw new InvalidOperationException("Kein freier Port für den RØK1N-Server gefunden.", last);
    }

    private WebApplication Build(int port, bool lan)
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { ContentRootPath = AppContext.BaseDirectory });
        builder.Logging.ClearProviders();
        builder.Logging.SetMinimumLevel(LogLevel.Warning);
        builder.WebHost.ConfigureKestrel(k =>
        {
            k.AddServerHeader = false;
            k.Limits.MaxRequestBodySize = 2 * 1024 * 1024;
            if (lan) k.Listen(IPAddress.Any, port);
            else k.Listen(IPAddress.Loopback, port);
        });
        builder.Services.ConfigureHttpJsonOptions(j =>
        {
            j.SerializerOptions.DefaultIgnoreCondition = Json.DefaultIgnoreCondition;
            j.SerializerOptions.NumberHandling = Json.NumberHandling;
            j.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
            j.SerializerOptions.TypeInfoResolverChain.Insert(0, new System.Text.Json.Serialization.Metadata.DefaultJsonTypeInfoResolver());
        });
        // Signale (Strg+C, SIGTERM, Herunterfahren) steuert die Host-Anwendung selbst, nicht ASP.NET.
        builder.Services.AddSingleton<Microsoft.Extensions.Hosting.IHostLifetime, NullLifetime>();
        builder.Services.AddResponseCompression(o => { o.EnableForHttps = false; o.Providers.Add<BrotliCompressionProvider>(); o.Providers.Add<GzipCompressionProvider>(); });
        var app = builder.Build();
        app.UseResponseCompression();
        app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });

        app.Use(async (ctx, next) =>
        {
            ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
            ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
            ctx.Response.Headers["X-Frame-Options"] = "DENY";
            await next();
        });

        Api.Map(app, this);

        var root = _o.WebRoot ?? Path.Combine(AppContext.BaseDirectory, "wwwroot");
        if (Directory.Exists(root))
        {
            var fp = new PhysicalFileProvider(root);
            app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = fp });
            app.UseStaticFiles(new StaticFileOptions
            {
                FileProvider = fp,
                OnPrepareResponse = c =>
                {
                    var p = c.File.Name;
                    c.Context.Response.Headers.CacheControl = p.EndsWith(".html") || p == "sw.js" ? "no-cache" : "public, max-age=31536000, immutable";
                }
            });
            app.MapFallback(async ctx =>
            {
                if (ctx.Request.Path.StartsWithSegments("/api")) { ctx.Response.StatusCode = 404; return; }
                ctx.Response.ContentType = "text/html; charset=utf-8";
                ctx.Response.Headers.CacheControl = "no-cache";
                await ctx.Response.SendFileAsync(fp.GetFileInfo("index.html"));
            });
        }
        return app;
    }

    /// <summary>IPv4-Adressen der aktiven LAN-Adapter (für QR-Code/Pairing-URL).</summary>
    public static IReadOnlyList<string> LanAddresses()
    {
        var list = new List<string>();
        foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != OperationalStatus.Up || ni.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
            if (ni.Description.Contains("Virtual", StringComparison.OrdinalIgnoreCase) || ni.Description.Contains("Hyper-V", StringComparison.OrdinalIgnoreCase)) continue;
            try
            {
                foreach (var a in ni.GetIPProperties().UnicastAddresses)
                    if (a.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a.Address) && !a.Address.ToString().StartsWith("169.254."))
                        list.Add(a.Address.ToString());
            }
            catch { }
        }
        return list.Distinct().ToList();
    }

    public async ValueTask DisposeAsync()
    {
        if (_app is not null) { try { await _app.StopAsync(); } catch { } await _app.DisposeAsync(); }
        Remotes.Dispose();
        Engine.Dispose();
        History.Dispose();
    }
}

internal sealed class NullLifetime : Microsoft.Extensions.Hosting.IHostLifetime
{
    public Task WaitForStartAsync(CancellationToken cancellationToken) => Task.CompletedTask;
    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
