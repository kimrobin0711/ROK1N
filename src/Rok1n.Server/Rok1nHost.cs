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
    /// <summary>Ordner mit den Renderskripten (Standard: render/ neben der App).</summary>
    public string? RenderScripts { get; init; }
    public required Func<ISensorSource> SourceFactory { get; init; }
    public string? WebRoot { get; init; }
    public Func<string, string>? Protect { get; init; }
    public Func<string, string>? Unprotect { get; init; }
    /// <summary>Port-Override (Tests). 0 = automatisch freien Port wählen.</summary>
    public int? PortOverride { get; init; }
    /// <summary>Wird nach jedem (Neu-)Start des Webservers aufgerufen: (LAN gebunden, Port) → Hinweis zur Firewall oder null.</summary>
    public Func<bool, int, string?>? OnLanChanged { get; init; }
    /// <summary>Startet den Lüfter-Wächterprozess (Desktop-App): Markierungsdatei → gestartet. Ohne Wächter kein Expertenmodus auf echter Hardware.</summary>
    public Func<string, bool>? StartFanWatchdog { get; init; }
    /// <summary>Audio Reactor / Screen Sync (nur Windows). Im Demo-Modus werden Simulationen verwendet.</summary>
    public Func<Rok1n.Core.Rgb.IAudioCapture>? AudioFactory { get; init; }
    public Func<Rok1n.Core.Rgb.IScreenCapture>? ScreenFactory { get; init; }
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
        Engine.SnapshotReady += (_, _) =>
        {
            if (!_fansChecked) { _fansChecked = true; InitFans(); if (Ambient is null)
                {
                    var amb = new Rok1n.Core.Rgb.AmbientEngine(() => Store.Settings.Ambient, () => Engine.Latest, _o.DataDirectory, Engine.IsDemo);
                    amb.AudioFactory = Engine.IsDemo ? () => new Rok1n.Core.Rgb.SimulatedAudio() : _o.AudioFactory;
                    amb.ScreenFactory = Engine.IsDemo ? () => new Rok1n.Core.Rgb.SimulatedScreen() : _o.ScreenFactory;
                    Ambient = amb;
                } }
            // Solange gesteuert wird: alle 5 s prüfen, ob der Wächter noch läuft (sonst neu starten, notfalls freigeben)
            if (Fans is { Controlling: true } f && !Engine.IsDemo && _o.StartFanWatchdog is { } start && DateTime.UtcNow - _lastWatchdogCheck > TimeSpan.FromSeconds(5))
            {
                _lastWatchdogCheck = DateTime.UtcNow;
                if (!start(f.MarkerPath)) f.ReleaseAll("Wächterprozess fehlt");
            }
        };
        // Digital Twin: optionales lokales Blender-Rendering (Skripte liegen neben der App unter tools/photo-render/)
        var scripts = o.RenderScripts ?? Environment.GetEnvironmentVariable("ROK1N_RENDER") ?? Path.Combine(AppContext.BaseDirectory, "tools", "photo-render");
        TwinRenderer = new Rok1n.Core.Twin.BlenderRenderer(o.DataDirectory, scripts, () => Engine.Latest?.ActiveSession is not null);
        TwinRenderer.Completed += key => Store.Update(s => s.Ambient.TwinActive = "cache:" + key);   // neuer Rendersatz automatisch in allen Ansichten
        Engine.SnapshotReady += (_, _) => TwinApi.GuardGaming(this);
        Rok1n.Core.Util.PowerEvents.Suspending += OnSuspend;
        Rok1n.Core.Util.PowerEvents.Resuming += OnResume;
    }

    // ---------- Expertenmodus Lüfter ----------
    private bool _fansChecked;
    private DateTime _lastWatchdogCheck;
    public Rok1n.Core.Fans.FanControlService? Fans { get; private set; }
    /// <summary>AMBIENT STUDIO – Licht-Engine (steuert Hardware nur nach ausdrücklichem Einschalten).</summary>
    public Rok1n.Core.Rgb.AmbientEngine? Ambient { get; private set; }
    public Rok1n.Core.Twin.BlenderRenderer TwinRenderer { get; }
    public string FansDataMarker => Path.Combine(_o.DataDirectory, "fan-control.active");

    /// <summary>Grund, warum der Expertenmodus nicht verfügbar ist (null = verfügbar).</summary>
    public string? FansUnavailableReason =>
        Fans is not null ? null
        : !_fansChecked ? "Die Sensoren werden noch initialisiert."
        : Engine.FanHardware is null && !Engine.IsDemo && File.Exists(FansDataMarker)
            ? "Achtung: RØK1N wurde beendet, während es Lüfter gesteuert hat. Ohne Administratorrechte kann es sie nicht an das BIOS zurückgeben – bitte mit Adminrechten neu starten (oder Windows neu starten)."
        : Engine.FanHardware is null ? (Engine.IsDemo ? "Keine Lüfteranschlüsse gefunden." : "Steuerbare Lüfter gibt es nur mit Administratorrechten und LibreHardwareMonitor (PawnIO).")
        : "Der Expertenmodus braucht die Desktop-App (Wächterprozess). Im reinen Agent-Betrieb ist er gesperrt.";

    private void InitFans()
    {
        try
        {
            var hw = Engine.FanHardware;
            if (hw is null) return;
            if (!Engine.IsDemo && _o.StartFanWatchdog is null) return;
            // Im Demo-Modus liegt die Markierung woanders, damit sie nie einen echten Wächter auslöst
            var fans = new Rok1n.Core.Fans.FanControlService(hw, Engine.IsDemo ? FansDataMarker + ".demo" : FansDataMarker);
            fans.Activated += (_, _) =>
            {
                if (Engine.IsDemo) return;
                _lastWatchdogCheck = DateTime.UtcNow;
                if (!_o.StartFanWatchdog!(fans.MarkerPath)) { Rok1n.Core.Util.Log.Warn("Lüftersteuerung: Wächterprozess ließ sich nicht starten – Steuerung abgebrochen"); fans.ReleaseAll("kein Wächter"); }
            };
            Fans = fans;
            Engine.Fans = fans;
            var fx = Store.Settings.FanExpert;
            if (fx.Enabled && fx.Active && fx.Curves.Count > 0)
            {
                var ch = fans.Channels();
                var valid = fx.Curves.Where(c => ch.FirstOrDefault(x => x.Id == c.ChannelId) is { } k
                    && Rok1n.Core.Fans.FanRules.Validate(c, k.Kind, Store.Settings.Thresholds).Count == 0).ToList();
                if (valid.Count > 0) { fans.Apply(valid); Rok1n.Core.Util.Log.Info($"Lüftersteuerung: {valid.Count} gespeicherte Kurve(n) beim Start übernommen"); }
            }
        }
        catch (Exception ex) { Rok1n.Core.Util.Log.Warn("Lüftersteuerung nicht verfügbar: " + ex.Message); }
    }

    private void OnSuspend(object? s, EventArgs e) { Fans?.Suspend(); Rok1n.Core.Util.Log.Info("Lüftersteuerung: Standby – an das BIOS zurückgegeben"); }
    private void OnResume(object? s, EventArgs e) { Fans?.Resume(DateTimeOffset.UtcNow); Engine.Wake(); }

    public async Task StartAsync()
    {
        Engine.Start();
        await StartWebAsync();
    }

    /// <summary>Neustart des Webservers (z. B. nach Aktivieren/Deaktivieren des LAN-Zugriffs). Die Messung läuft weiter.</summary>
    /// <summary>Ergebnis der automatischen Firewall-Regel (Desktop-App), null = nichts zu melden.</summary>
    public string? FirewallNote { get; private set; }
    public bool FirewallManaged => _o.OnLanChanged is not null;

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
                    try { FirewallNote = _o.OnLanChanged?.Invoke(lan, Port); } catch (Exception ex) { FirewallNote = "Firewall: " + ex.Message; }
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
        FanApi.Map(app, this);
        AmbientApi.Map(app, this);
        TwinApi.Map(app, this);
        // lokal gerenderte Zwillings-Sätze (Cache im Datenordner)
        app.UseStaticFiles(new StaticFileOptions
        {
            FileProvider = new PhysicalFileProvider(TwinRenderer.CacheDir), RequestPath = "/twin-cache", ServeUnknownFileTypes = false, ContentTypeProvider = GlbTypes(),
            OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = "no-cache",
        });

        static Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider GlbTypes() { var t = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider(); t.Mappings[".glb"] = "model/gltf-binary"; t.Mappings[".hdr"] = "image/vnd.radiance"; return t; }
        var root = _o.WebRoot ?? Path.Combine(AppContext.BaseDirectory, "wwwroot");
        if (Directory.Exists(root))
        {
            var fp = new PhysicalFileProvider(root);
            app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = fp });
            var types = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
            types.Mappings[".glb"] = "model/gltf-binary"; types.Mappings[".hdr"] = "image/vnd.radiance";   // Modelle der 3D-Ansicht
            app.UseStaticFiles(new StaticFileOptions
            {
                FileProvider = fp, ContentTypeProvider = types,
                OnPrepareResponse = c =>
                {
                    // Nur die Build-Dateien unter /assets tragen einen Inhalts-Hash im Namen und dürfen dauerhaft im Cache bleiben.
                    // Modelle, Manifeste und die Zwillings-Registry behalten ihren Namen über Versionen hinweg → immer nachfragen (ETag).
                    var immutable = c.Context.Request.Path.StartsWithSegments("/assets");
                    c.Context.Response.Headers.CacheControl = immutable ? "public, max-age=31536000, immutable" : "no-cache";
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
        Rok1n.Core.Util.PowerEvents.Suspending -= OnSuspend;
        Rok1n.Core.Util.PowerEvents.Resuming -= OnResume;
        try { Ambient?.Dispose(); } catch { }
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
