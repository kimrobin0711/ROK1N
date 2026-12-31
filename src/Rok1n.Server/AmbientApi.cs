using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Rok1n.Core.Rgb;

namespace Rok1n.Server;

/// <summary>AMBIENT STUDIO – Endpunkte. Nur lokal (Handy-Steuerung folgt in einer späteren Etappe mit eigener Berechtigung).</summary>
internal static class AmbientApi
{
    private sealed record EnableBody(bool Enabled);
    private sealed record IdBody(string Id);
    private sealed record TestBody(string DeviceId, int? Led, int? Count, bool? Chase = null);
    private sealed record KeyBody(string Key);
    private sealed record FanBody(string DeviceId, string Zone, bool? Remove, int? FanCount, int? LedsPerFan, bool? CounterClockwise, int? StartOffset, bool? ReverseOrder, bool? Mirrored, string? Position);
    private sealed record StripEdgeBody(string? Edge, int Leds, bool Reverse);
    private sealed record StripBody(string DeviceId, string Zone, bool? Remove, string? Name, string? Location, List<StripEdgeBody>? Edges, double? MonitorWidthCm, bool? Mirror = null, string? MirrorMode = null, int? SmoothMs = null,
        double? Brightness = null, string? ScreenEdge = null, double? ScreenDepth = null, double? ScreenSpread = null, double? BlackFilter = null, double? ScreenSaturation = null, double? PowerLimitA = null, double? MaPerLed = null, bool? Separate = null);
    private sealed record SceneFrameBody(string? Id, AmbientScene? Scene, List<double>? T);
    private sealed record DevBrightBody(string DeviceId, double Brightness);
    private sealed record ZoneSizeBody(string DeviceId, string Zone, int Size);
    private sealed record ConfirmBody(string Id, bool Confirmed);
    private sealed record FavBody(string Id, bool On);
    private sealed record SchemeBody(string? Name, List<string>? Colors);
    private sealed record RemoteBody(string? Scene, double? Brightness, bool? Enabled);
    private sealed record PreviewBody(List<string>? Scenes, Dictionary<string, List<AmbientLayer>>? Layers, bool Rig);
    private sealed record DeviceBody(string Id, bool? Enabled, double? X, double? Y, double? W, double? H, double? Rot = null);
    private sealed record LayoutBody(Dictionary<string, DevicePlacement>? Layout);
    private sealed record DeskLayoutBody(string Action, string? Name);
    private sealed record TwinSensorBody(string? Part, string? Sensor);
    private sealed record SettingsBody(bool? ReactiveKeys, bool? OpenRgbAutoStart, bool? OpenRgbEnabled, string? OpenRgbHost, int? OpenRgbPort, bool? SimulationEnabled, int? Fps, double? Brightness, bool? ReduceWhileGaming,
        bool? AutoGameEnabled, string? AutoGameScene, bool? AlertPulse, bool? NightEnabled, int? NightFrom, int? NightTo, string? NightScene, bool? BootOnEnable, bool? AudioEnabled = null, bool? AudioMicrophone = null, bool? ScreenEnabled = null, int? ScreenMonitor = null, int? ScreenFps = null, double? ScreenSaturation = null, bool? MobileLightControl = null, string? DeskSurface = null, string? StageView = null, bool? StageLabels = null, bool? MonitorDashboard = null, bool? ReducedMotion = null);
    private sealed record ReactionsBody(bool? Enabled, List<ReactionRule>? Rules, double? IdleDim);

    private static readonly HashSet<string> DeskSurfaces = ["graphite", "walnut", "oak", "white", "concrete"];
    private static DevicePlacement Clean(DevicePlacement p) => new()
    {
        X = Math.Clamp(p.X, -20, Effects.DeskW), Y = Math.Clamp(p.Y, -20, Effects.DeskH), W = Math.Clamp(p.W, 1, 200), H = Math.Clamp(p.H, 1, 120),
        Enabled = p.Enabled, Rot = Math.Round(Math.Clamp(p.Rot, -180, 180), 1),
    };

    public static void Map(WebApplication app, Rok1nHost h)
    {
        if (h.Store.Settings.Ambient.StageViewVersion < 2) h.Store.Update(s => { s.Ambient.StageView = "photo"; s.Ambient.StageViewVersion = 2; });
        static bool IsLocal(HttpContext c) => c.Items["principal"] is Principal.Local;
        IResult J(object o) => Results.Json(o, Rok1nHost.Json);
        IResult Bad(string m) => Results.BadRequest(new { error = m });
        AmbientEngine? E() => h.Ambient;

        object State()
        {
            var e = E(); var s = h.Store.Settings.Ambient;
            e?.Preview();
            var place = e?.Placements(s) ?? new Dictionary<string, DevicePlacement>();
            var devs = e?.Devices() ?? [];
            var scenes = BuiltinScenes.All().Concat(s.CustomScenes).ToList();
            var (sid, reason) = e?.EffectiveScene(s, h.Engine.Latest, DateTime.Now) ?? (s.ActiveScene, "");
            return new
            {
                available = e is not null, demo = h.Engine.IsDemo,
                settings = new { s.Enabled, s.OpenRgbEnabled, s.OpenRgbHost, s.OpenRgbPort, s.OpenRgbAutoStart, s.SimulationEnabled, s.Fps, s.Brightness, s.ReduceWhileGaming, s.ActiveScene,
                    s.AutoGameEnabled, s.AutoGameScene, s.AlertPulse, s.NightEnabled, s.NightFrom, s.NightTo, s.NightScene, s.BootOnEnable, s.ReactiveKeys, s.FanChannels, s.Strips, s.MonitorWidthCm, s.DeviceBrightness, s.GameRules, s.FavoriteScenes, s.RecentScenes, s.KeyZones, s.AudioEnabled, s.AudioMicrophone, s.ScreenEnabled, s.ScreenMonitor, s.ScreenFps, s.ScreenSaturation, s.MobileLightControl, s.DeskSurface, s.StageView, s.StageLabels, s.MonitorDashboard, s.DeskLayouts, s.TwinSensors, s.TwinActive, s.ReducedMotion, s.ReactionsEnabled, s.Reactions, s.IdleDim },
                recentEvents = (e?.RecentEvents ?? []).Select(v => new { v.Kind, ago = Math.Round((e!.Now - v.T), 1) }).ToList(),
                effective = new { scene = sid, reason },
                stripPower = (e?.StripPowerNow ?? new Dictionary<string, (double amps, double factor)>()).ToDictionary(kv => kv.Key, kv => new { amps = Math.Round(kv.Value.amps, 2), limited = kv.Value.factor < 0.999 }),
                providers = e?.ProviderInfos() ?? [],
                openRgbRunning = e?.OpenRgbProcessRunning ?? false, openRgbExe = e?.OpenRgbExe is not null,
                conflicts = e?.Conflicts ?? [],
                devices = devs.Select(d => new
                {
                    d.Id, d.ProviderId, d.Name, d.Vendor, d.Description, type = d.Type.ToString(), d.Simulated, d.DirectCapable, support = !d.Simulated && d.DirectCapable && s.ConfirmedDevices.Contains(d.Id) ? "Confirmed" : d.Support.ToString(), supportNote = !d.Simulated && d.DirectCapable && s.ConfirmedDevices.Contains(d.Id) ? "Von dir auf deiner Hardware bestätigt" : d.SupportNote, d.MirrorNote,
                    d.MaxFps, d.HasBrightness, d.Modes, d.ActiveMode, zones = d.Zones, leds = e!.Geometry(d) is var g ? d.Leds.Select((l, i) => new object[] { l.Index, l.Name, l.Zone, g[i].U, g[i].V, g[i].Fan, double.IsNaN(g[i].Ring) ? -1 : Math.Round(g[i].Ring, 3), l.W, l.H }) : null,
                    placement = place.GetValueOrDefault(d.Id),
                    inCase = AmbientEngine.CaseTypes.Contains(d.Type),
                }),
                scenes, effects = Effects.Catalog,
                metrics = Effects.Metrics.Select(m => new { m.key, m.label, m.unit, m.min, m.max, group = MetricGroup(m.key), value = Effects.Metric(m.key, h.Engine.Latest, DateTimeOffset.UtcNow) }),
                currentGame = h.Engine.Latest?.ActiveSession?.Game,
                audio = new { available = e?.AudioFactory is not null, running = e?.Audio?.Running == true, simulated = e?.Audio?.Simulated == true, source = e?.Audio?.Source, error = e?.Audio?.Error, level = e?.Audio?.Latest?.Level, bands = e?.Audio?.Latest?.Bands },
                screen = new { available = e?.ScreenFactory is not null, running = e?.Screen?.Running == true, simulated = e?.Screen?.Simulated == true, error = e?.Screen?.Error, monitors = e?.Screen?.Monitors() ?? (e?.ScreenFactory is not null ? MonitorNames(e) : []) },
                displays = h.Engine.Latest?.Os?.Displays.Select(x => new { x.Name, x.Width, x.Height, x.RefreshHz }),
                recentGames = RecentGames(h),
            };
        }

        app.MapGet("/api/ambient", (HttpContext ctx) => IsLocal(ctx) ? J(State()) : Results.StatusCode(403));

        app.MapGet("/api/ambient/frame", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var e = E(); if (e is null) return J(new { t = 0 });
            e.Preview();
            var f = e.Frame;
            return f is null ? J(new { t = 0 }) : J(new { t = f.T, scene = f.SceneId, reason = f.SceneReason, fps = f.Fps, frameMs = f.FrameMs, d = f.Colors.ToDictionary(k => k.Key, k => Convert.ToBase64String(k.Value)) });
        });

        // Live-Desktop-Vorschau für den 3D-Monitor: nur auf ausdrückliche Anforderung der lokalen Oberfläche, nur solange Screen Sync
        // eingeschaltet ist (läuft dann, solange die Ansicht offen ist; die Lichtszene bleibt unverändert); geliefert wird ausschließlich das vorhandene kleine Farbraster (48 × 27) – nichts wird gespeichert.
        app.MapGet("/api/ambient/screen-preview", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            if (!h.Store.Settings.Ambient.ScreenEnabled) return J(new { ok = false, reason = "off" });
            E()?.ScreenView();
            var sf = E()?.Screen?.Latest;
            if (sf is null || DateTimeOffset.UtcNow - sf.At > TimeSpan.FromSeconds(3)) return J(new { ok = false, reason = "starting", error = E()?.Screen?.Error });
            return J(new { ok = true, w = sf.W, h = sf.H, rgb = Convert.ToBase64String(sf.Rgb) });
        });

        // Galerie: Szene berechnen, ohne die Hardware zu berühren (eine oder mehrere Zeitpunkte)
        app.MapPost("/api/ambient/sceneframe", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<SceneFrameBody>(Rok1nHost.Json);
            var e = E(); if (b is null || e is null) return Bad("Ungültige Anfrage");
            var s = h.Store.Settings.Ambient;
            var sc = b.Scene ?? (string.IsNullOrEmpty(b.Id) ? null : e.Scene(s, b.Id));
            if (sc is null) return Bad("Szene nicht gefunden");
            var ts = (b.T is { Count: > 0 } ? b.T : [3.0]).Take(8).ToList();
            var frames = ts.Select(t => e.PreviewScene(sc, t, s, h.Engine.Latest).ToDictionary(k => k.Key, k => Convert.ToBase64String(k.Value))).ToList();
            return J(new { frames });
        });

        app.MapPost("/api/ambient/enable", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<EnableBody>(Rok1nHost.Json);
            if (b is null) return Bad("Ungültige Anfrage");
            h.Store.Update(s => s.Ambient.Enabled = b.Enabled);
            Rok1n.Core.Util.Log.Info(b.Enabled ? "Ambient Studio: Lichtsteuerung eingeschaltet" : "Ambient Studio: Lichtsteuerung ausgeschaltet");
            E()?.Wake();
            return J(State());
        });

        app.MapPost("/api/ambient/settings", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<SettingsBody>(Rok1nHost.Json);
            if (b is null) return Bad("Ungültige Anfrage");
            if (b.OpenRgbHost is { } host && !IsLocalHost(host)) return Bad("OpenRGB nur auf diesem PC (127.0.0.1 / localhost) – keine Verbindungen ins Netz.");
            h.Store.Update(s =>
            {
                var a = s.Ambient;
                if (b.OpenRgbEnabled is { } v1) a.OpenRgbEnabled = v1;
                if (b.OpenRgbAutoStart is { } v0) a.OpenRgbAutoStart = v0;
                if (b.ReactiveKeys is { } vr) a.ReactiveKeys = vr;
                if (b.OpenRgbHost is { } v2) a.OpenRgbHost = v2.Trim();
                if (b.OpenRgbPort is { } v3) a.OpenRgbPort = Math.Clamp(v3, 1, 65535);
                if (b.SimulationEnabled is { } v4) a.SimulationEnabled = v4;
                if (b.Fps is { } v5) a.Fps = Math.Clamp(v5, 5, 60);
                if (b.Brightness is { } v6) a.Brightness = Math.Clamp(v6, 0, 1);
                if (b.ReduceWhileGaming is { } v7) a.ReduceWhileGaming = v7;
                if (b.AutoGameEnabled is { } v8) a.AutoGameEnabled = v8;
                if (b.AutoGameScene is { } v9) a.AutoGameScene = v9;
                if (b.AlertPulse is { } v10) a.AlertPulse = v10;
                if (b.NightEnabled is { } v11) a.NightEnabled = v11;
                if (b.NightFrom is { } v12) a.NightFrom = Math.Clamp(v12, 0, 23);
                if (b.NightTo is { } v13) a.NightTo = Math.Clamp(v13, 0, 23);
                if (b.NightScene is { } v14) a.NightScene = v14;
                if (b.BootOnEnable is { } v15) a.BootOnEnable = v15;
                if (b.AudioEnabled is { } v16) a.AudioEnabled = v16;
                if (b.AudioMicrophone is { } v17) a.AudioMicrophone = v17;
                if (b.ScreenEnabled is { } v19) a.ScreenEnabled = v19;
                if (b.ScreenMonitor is { } v20) a.ScreenMonitor = Math.Clamp(v20, 0, 8);
                if (b.ScreenFps is { } v21) a.ScreenFps = Math.Clamp(v21, 5, 30);
                if (b.ScreenSaturation is { } v22) a.ScreenSaturation = Math.Clamp(v22, 0.5, 2);
                if (b.MobileLightControl is { } v23) a.MobileLightControl = v23;
                if (b.DeskSurface is { } v24 && DeskSurfaces.Contains(v24)) a.DeskSurface = v24;
                if (b.StageView is "angled" or "top" or "photo") a.StageView = b.StageView;
                if (b.StageLabels is { } v26) a.StageLabels = v26;
                if (b.MonitorDashboard is { } v27) a.MonitorDashboard = v27;
                if (b.ReducedMotion is { } v28) a.ReducedMotion = v28;
            });
            E()?.Wake();
            return J(State());
        });

        app.MapPost("/api/ambient/reactions", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<ReactionsBody>(Rok1nHost.Json);
            if (b is null) return Bad("Ungültige Anfrage");
            var known = Reactions.Kinds.Select(k => k.Kind).ToHashSet();
            if (b.Rules is { } rl && (rl.Count > 32 || rl.Any(r => !known.Contains(r.Kind)))) return Bad("Unbekannte Reaktion");
            h.Store.Update(s =>
            {
                var a = s.Ambient;
                if (b.Enabled is { } en) a.ReactionsEnabled = en;
                if (b.IdleDim is { } idl) a.IdleDim = Math.Clamp(idl, 0.1, 1);
                if (b.Rules is { } rules)
                    a.Reactions = rules.GroupBy(r => r.Kind).Select(g => g.Last()).Select(r => new ReactionRule { Kind = r.Kind, Enabled = r.Enabled,
                        Threshold = Math.Clamp(r.Threshold, 0, 1000), Hysteresis = Math.Clamp(r.Hysteresis, 0, 200), Smoothing = Math.Clamp(r.Smoothing, 0, 30), Cooldown = Math.Clamp(r.Cooldown, 0, 3600) }).ToList();
            });
            E()?.Wake();
            return J(State());
        });

        app.MapPost("/api/ambient/scene", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<IdBody>(Rok1nHost.Json);
            if (b?.Id is not { Length: > 0 } id || !BuiltinScenes.All().Concat(h.Store.Settings.Ambient.CustomScenes).Any(x => x.Id == id)) return Bad("Unbekannte Szene");
            h.Store.Update(s =>
            {
                s.Ambient.ActiveScene = id;
                if (id != "u-live") s.Ambient.RecentScenes = s.Ambient.RecentScenes.Where(x => x != id).Prepend(id).Take(8).ToList();
            });
            E()?.Wake();
            return J(State());
        });

        // Miniatur-Vorschauen (Szenenkarten, Effekt-Bibliothek, Schnellsteuerung) – echte Effekte, kleines Modell
        app.MapPost("/api/ambient/preview", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var e = E(); if (e is null) return Results.StatusCode(503);
            var b = await ctx.Request.ReadFromJsonAsync<PreviewBody>(Rok1nHost.Json);
            if (b is null) return Bad("Ungültige Anfrage");
            var s = h.Store.Settings.Ambient;
            var items = new List<(string, AmbientScene)>();
            foreach (var id in (b.Scenes ?? []).Distinct().Take(40)) { var sc = e.Scene(s, id); if (sc.Id == id) items.Add(("s:" + id, sc)); }
            foreach (var l in (b.Layers ?? []).Take(48)) items.Add(("l:" + l.Key, new AmbientScene { Id = "_p", Brightness = 1, Layers = l.Value }));
            var d = e.RenderPreviews(items).ToDictionary(k => k.Key, k => Convert.ToBase64String(k.Value));
            return Results.Json(new { rig = b.Rig ? PreviewRig.Leds.Select(m => new object[] { m.Kind, Math.Round(m.U, 4), Math.Round(m.V, 4), m.Fan }) : null, d }, Rok1nHost.Json);
        });

        // Handy-Steuerung: nur Szene, Helligkeit und An/Aus – und nur, wenn am PC ausdrücklich erlaubt
        bool MobileOk(HttpContext c) => IsLocal(c) || (c.Items["principal"] is Principal.Device && h.Store.Settings.Ambient.MobileLightControl);
        object Remote()
        {
            var s = h.Store.Settings.Ambient; var e = E();
            var scenes = BuiltinScenes.All().Concat(s.CustomScenes).Where(x => x.Id != "u-live");
            var eff = e?.EffectiveScene(s, h.Engine.Latest, DateTime.Now);
            var live = s.CustomScenes.FirstOrDefault(x => x.Id == "u-live");
            return new
            {
                allowed = true, s.Enabled, s.Brightness, scheme = live?.Scheme, activeScene = s.ActiveScene == "u-live" ? live?.Origin ?? s.ActiveScene : s.ActiveScene, modified = s.ActiveScene == "u-live",
                effective = eff is { } ef ? new { scene = ef.id, ef.reason } : null, favorites = s.FavoriteScenes,
                scenes = scenes.Select(x => new { x.Id, x.Name, x.Category, colors = x.Layers.SelectMany(l => l.Effect is "rainbow" or "spectrum" ? new List<string> { "#FF0040", "#FFD000", "#00FF80", "#00A0FF", "#A040FF" } : l.Effect == "telemetry" ? (l.Stops ?? []).Select(st => st.Color).ToList() : l.Colors).Take(5) }),
            };
        }
        // Farbschema für die aktive Szene (PC und – wenn freigegeben – Handy). Ergebnis ist die Live-Anpassung „u-live“.
        app.MapPost("/api/ambient/scheme", async (HttpContext ctx) =>
        {
            if (!MobileOk(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<SchemeBody>(Rok1nHost.Json);
            var e = E(); if (b is null || e is null) return Bad("Ungültige Anfrage");
            if (b.Colors is { Count: > 8 }) return Bad("Zu viele Farben");
            if (b.Colors is { } cl && cl.Any(c => !System.Text.RegularExpressions.Regex.IsMatch(c ?? "", "^#[0-9A-Fa-f]{6}$"))) return Bad("Ungültige Farbe");
            try {
            h.Store.Update(st =>
            {
                var a = st.Ambient;
                var live = a.CustomScenes.FirstOrDefault(x => x.Id == "u-live");
                var isLive = a.ActiveScene == "u-live" && live is not null;
                var origin = isLive ? (live!.Origin is { } oid ? e.Scene(a, oid) : null) : e.Scene(a, a.ActiveScene);
                var baseLayers = isLive ? ColorSchemes.Clone(live!.SchemeBase ?? live.Layers) : ColorSchemes.Clone(origin!.Layers);
                if (b.Colors is not { Count: > 0 })
                {
                    if (!isLive) return;
                    live!.Layers = baseLayers; live.Scheme = null; live.SchemeBase = null;
                    if (origin is not null) { live.Name = $"{origin.Name} · angepasst"; live.Description = origin.Description; }
                    // nichts anderes geändert → zurück zur Originalszene
                    if (origin is not null && origin.Id == live.Origin && System.Text.Json.JsonSerializer.Serialize(ColorSchemes.Clone(origin.Layers), Rok1nHost.Json) == System.Text.Json.JsonSerializer.Serialize(ColorSchemes.Clone(live.Layers), Rok1nHost.Json))
                    { a.CustomScenes = a.CustomScenes.Where(x => x.Id != "u-live").ToList(); a.ActiveScene = origin.Id; }
                    return;
                }
                if (!isLive)
                {
                    live = new AmbientScene { Id = "u-live", Name = $"{origin!.Name} · angepasst", Origin = origin.Id, Brightness = origin.Brightness, Category = origin.Category, Description = origin.Description };
                    a.CustomScenes = a.CustomScenes.Where(x => x.Id != "u-live").Append(live).ToList();
                    a.ActiveScene = "u-live";
                }
                live!.SchemeBase = baseLayers;
                live.Scheme = (b.Name ?? "").Trim() is { Length: > 0 and <= 30 } n ? n : "Eigene Farben";
                live.Layers = ColorSchemes.Apply(baseLayers, b.Colors);
                // Name passt zur Farbe: „Deep Space in Feuer“ (Beschreibung ohne Farbwörter steht in der Oberfläche)
                var on = origin?.Name ?? live.Name.Split(" · ")[0].Split(" in ")[0];
                live.Name = $"{on} in {live.Scheme}";
                live.Description = $"Farbschema {live.Scheme} – Ablauf wie „{on}“";
            });
            } catch (Exception ex) { Rok1n.Core.Util.Log.Warn($"Farbschema fehlgeschlagen: {ex}"); return Results.Json(new { error = "Farbschema konnte nicht angewendet werden: " + ex.Message }, Rok1nHost.Json, statusCode: 500); }
            e.Wake();
            return IsLocal(ctx) ? J(State()) : J(Remote());
        });

        app.MapGet("/api/ambient/remote", (HttpContext ctx) => MobileOk(ctx) ? J(Remote()) : Results.Json(new { allowed = false, error = "Lichtsteuerung vom Handy ist am PC nicht freigegeben (Ambient Studio › Einstellungen › Schnittstellen)." }, Rok1nHost.Json, statusCode: 403));
        app.MapPost("/api/ambient/remote", async (HttpContext ctx) =>
        {
            if (!MobileOk(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<RemoteBody>(Rok1nHost.Json);
            if (b is null) return Bad("Ungültige Anfrage");
            var e = E();
            if (b.Scene is { } id && !BuiltinScenes.All().Concat(h.Store.Settings.Ambient.CustomScenes).Any(x => x.Id == id && x.Id != "u-live")) return Bad("Unbekannte Szene");
            h.Store.Update(s =>
            {
                if (b.Scene is { } sid) { s.Ambient.ActiveScene = sid; s.Ambient.RecentScenes = s.Ambient.RecentScenes.Where(x => x != sid).Prepend(sid).Take(8).ToList(); }
                if (b.Brightness is { } br) s.Ambient.Brightness = Math.Clamp(br, 0, 1);
                if (b.Enabled is { } en) s.Ambient.Enabled = en;
            });
            if (b.Enabled is { } en2) Rok1n.Core.Util.Log.Info(en2 ? "Ambient Studio: Lichtsteuerung vom Handy eingeschaltet" : "Ambient Studio: Lichtsteuerung vom Handy ausgeschaltet");
            e?.Wake();
            return J(Remote());
        });

        app.MapPost("/api/ambient/keyzones", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<List<KeyZone>>(Rok1nHost.Json);
            if (b is null || b.Count > 40 || b.Any(z => z.Leds.Count > 400)) return Bad("Ungültige Tastengruppen");
            h.Store.Update(s => s.Ambient.KeyZones = b.Select(z => new KeyZone { DeviceId = z.DeviceId, Name = z.Name.Trim()[..Math.Min(30, z.Name.Trim().Length)], Leds = z.Leds.Distinct().ToList() }).Where(z => z.Name.Length > 0).ToList());
            return J(State());
        });

        app.MapPost("/api/ambient/favorite", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<FavBody>(Rok1nHost.Json);
            if (b is null) return Bad("Ungültige Anfrage");
            h.Store.Update(s => s.Ambient.FavoriteScenes = b.On ? s.Ambient.FavoriteScenes.Append(b.Id).Distinct().Take(12).ToList() : s.Ambient.FavoriteScenes.Where(x => x != b.Id).ToList());
            return J(State());
        });

        app.MapPost("/api/ambient/gamerules", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<List<GameRule>>(Rok1nHost.Json);
            if (b is null || b.Count > 20) return Bad("Ungültige Regeln");
            h.Store.Update(s => s.Ambient.GameRules = b.Select(r => new GameRule { Match = r.Match.Trim()[..Math.Min(60, r.Match.Trim().Length)], Scene = r.Scene, Enabled = r.Enabled }).ToList());
            E()?.Wake();
            return J(State());
        });

        // Szene speichern (nur eigene; mitgelieferte werden als Kopie gespeichert)
        app.MapPut("/api/ambient/scenes", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            AmbientScene? sc;
            try { sc = await ctx.Request.ReadFromJsonAsync<AmbientScene>(Rok1nHost.Json); } catch (JsonException ex) { return Bad("Ungültige Szene: " + ex.Message); }
            if (sc is null || string.IsNullOrWhiteSpace(sc.Name)) return Bad("Die Szene braucht einen Namen.");
            if (sc.Layers.Count > 16) return Bad("Höchstens 16 Ebenen.");
            if (sc.Layers.Any(l => Effects.Catalog.All(e => e.Id != l.Effect))) return Bad("Unbekannter Effekt.");
            if (string.IsNullOrWhiteSpace(sc.Id) || sc.Builtin || BuiltinScenes.All().Any(x => x.Id == sc.Id) || !sc.Id.StartsWith("u-")) sc.Id = "u-" + Guid.NewGuid().ToString("N")[..8];
            if (sc.Layers.Any(l => l.LedMask is { } m && m.Values.Sum(v => v.Count) > 4000)) return Bad("LED-Maske zu groß.");
            if (sc.Layers.Any(l => l.Sequence is { Count: > 400 })) return Bad("Lauflicht zu lang.");
            if (sc.Layers.Any(l => l.Phases is { Count: > 12 })) return Bad("Höchstens 12 Phasen je Choreografie.");
            if (sc.Layers.Any(l => l.Phases is { } ph && ph.Any(p => p.Effect == "choreo" || Effects.Catalog.All(e => e.Id != p.Effect)))) return Bad("Unbekannter Effekt in einer Phase.");
            foreach (var l in sc.Layers.Where(l => l.Phases is not null))
                foreach (var p in l.Phases!) { p.Duration = Math.Clamp(p.Duration, 0.5, 120); p.Transition = Math.Clamp(p.Transition, 0, 10); p.Speed = Math.Clamp(p.Speed, 0.05, 4); p.Intensity = Math.Clamp(p.Intensity, 0, 1); p.Size = Math.Clamp(p.Size, 0.3, 3); p.Complexity = Math.Clamp(p.Complexity, 0.1, 1.5); p.Colors = p.Colors.Take(6).ToList(); if (p.Dynamics is not ("calm" or "balanced" or "intense")) p.Dynamics = "balanced"; }
            sc.Builtin = false;
            sc.Name = sc.Name.Trim()[..Math.Min(40, sc.Name.Trim().Length)];
            foreach (var l in sc.Layers) { l.Opacity = Math.Clamp(l.Opacity, 0, 1); l.Speed = Math.Clamp(l.Speed, 0.05, 4); l.Size = Math.Clamp(l.Size, 0.1, 5); l.Brightness = Math.Clamp(l.Brightness, 0, 1); l.Colors = l.Colors.Take(8).ToList(); }
            h.Store.Update(s =>
            {
                // neue Liste statt Änderung an Ort und Stelle: die Licht-Engine liest parallel
                var list = s.Ambient.CustomScenes.Where(x => x.Id != sc.Id).ToList(); list.Add(sc);
                s.Ambient.CustomScenes = list;
            });
            E()?.Wake();
            return J(new { id = sc.Id, state = State() });
        });

        app.MapDelete("/api/ambient/scenes/{id}", (HttpContext ctx, string id) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            h.Store.Update(s =>
            {
                s.Ambient.CustomScenes = s.Ambient.CustomScenes.Where(x => x.Id != id).ToList();
                if (s.Ambient.ActiveScene == id) s.Ambient.ActiveScene = "gaming-reactor";
                if (s.Ambient.AutoGameScene == id) s.Ambient.AutoGameScene = "gaming-reactor";
                if (s.Ambient.NightScene == id) s.Ambient.NightScene = "oled-black";
                s.Ambient.FavoriteScenes = s.Ambient.FavoriteScenes.Where(x => x != id).ToList();
                s.Ambient.RecentScenes = s.Ambient.RecentScenes.Where(x => x != id).ToList();
                s.Ambient.GameRules = s.Ambient.GameRules.Where(r => r.Scene != id).ToList();
            });
            return J(State());
        });

        app.MapPost("/api/ambient/device", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<DeviceBody>(Rok1nHost.Json);
            var e = E();
            if (b is null || e is null) return Bad("Ungültige Anfrage");
            var cur = e.Placements(h.Store.Settings.Ambient).GetValueOrDefault(b.Id);
            if (cur is null) return Bad("Gerät nicht gefunden");
            h.Store.Update(s =>
            {
                var p = new DevicePlacement
                {
                    X = Math.Clamp(b.X ?? cur.X, -20, Effects.DeskW), Y = Math.Clamp(b.Y ?? cur.Y, -20, Effects.DeskH),
                    W = Math.Clamp(b.W ?? cur.W, 1, 200), H = Math.Clamp(b.H ?? cur.H, 1, 120), Enabled = b.Enabled ?? cur.Enabled,
                    Rot = Math.Round(Math.Clamp(b.Rot ?? cur.Rot, -180, 180), 1),
                };
                s.Ambient.Layout = new Dictionary<string, DevicePlacement>(s.Ambient.Layout) { [b.Id] = p };
            });
            E()?.Wake();
            return J(State());
        });

        // mehrere Positionen auf einmal (Rückgängig, gespeichertes Layout)
        app.MapPost("/api/ambient/layout", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<LayoutBody>(Rok1nHost.Json);
            if (b?.Layout is not { Count: <= 64 } lay) return Bad("Ungültige Anfrage");
            h.Store.Update(s => s.Ambient.Layout = lay.ToDictionary(kv => kv.Key, kv => Clean(kv.Value)));
            E()?.Wake();
            return J(State());
        });

        app.MapPost("/api/ambient/twin", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<TwinSensorBody>(Rok1nHost.Json);
            if (b is null) return Bad("Ungültige Anfrage");
            string? err = null;
            h.Store.Update(s => { err = TwinConfig.Set(s.Ambient.TwinSensors, b.Part, b.Sensor); });
            return err is not null ? Bad(err) : J(State());
        });
        app.MapPost("/api/ambient/desklayouts", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<DeskLayoutBody>(Rok1nHost.Json);
            var e = E(); if (b is null || e is null) return Bad("Ungültige Anfrage");
            var name = (b.Name ?? "").Trim();
            if (name.Length is 0 or > 40) return Bad("Name fehlt oder ist zu lang");
            string? err = null;
            h.Store.Update(s =>
            {
                var a = s.Ambient;
                switch (b.Action)
                {
                    case "save":
                        if (a.DeskLayouts.Count >= 20 && !a.DeskLayouts.Any(x => x.Name == name)) { err = "Höchstens 20 Layouts"; return; }
                        var snap = e.Placements(a).ToDictionary(kv => kv.Key, kv => Clean(kv.Value));
                        a.DeskLayouts = a.DeskLayouts.Where(x => x.Name != name).Append(new DeskLayout { Name = name, Layout = snap }).ToList();
                        break;
                    case "apply":
                        var l = a.DeskLayouts.FirstOrDefault(x => x.Name == name); if (l is null) { err = "Layout nicht gefunden"; return; }
                        a.Layout = l.Layout.ToDictionary(kv => kv.Key, kv => Clean(kv.Value));
                        break;
                    case "delete": a.DeskLayouts = a.DeskLayouts.Where(x => x.Name != name).ToList(); break;
                    default: err = "Unbekannte Aktion"; break;
                }
            });
            if (err is not null) return Bad(err);
            E()?.Wake();
            return J(State());
        });

        app.MapPost("/api/ambient/layout/reset", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            h.Store.Update(s => s.Ambient.Layout = []);
            return J(State());
        });

        app.MapPost("/api/ambient/test", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<TestBody>(Rok1nHost.Json);
            if (b is null) return Bad("Ungültige Anfrage");
            E()?.Test(b.DeviceId, b.Led, b.Count ?? 1, b.Chase == true);
            return Results.NoContent();
        });

        app.MapPost("/api/ambient/rescan", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            E()?.Rescan();
            await Task.Delay(1500);
            return J(State());
        });

        app.MapPost("/api/ambient/confirm", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<ConfirmBody>(Rok1nHost.Json);
            if (b is null) return Bad("Ungültige Anfrage");
            h.Store.Update(s => s.Ambient.ConfirmedDevices = b.Confirmed ? s.Ambient.ConfirmedDevices.Append(b.Id).Distinct().ToList() : s.Ambient.ConfirmedDevices.Where(x => x != b.Id).ToList());
            Rok1n.Core.Util.Log.Info($"Ambient Studio: Gerät {(b.Confirmed ? "bestätigt" : "Bestätigung entfernt")}");
            return J(State());
        });

        // Taste in der Vorschau ausprobieren (ohne echte Tastatur) – nur lokal, nur wenn reaktive Effekte an sind
        app.MapPost("/api/ambient/simkey", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<KeyBody>(Rok1nHost.Json);
            if (b?.Key is not { Length: > 0 and < 32 }) return Bad("Ungültige Taste");
            E()?.KeyPress(b.Key);
            return Results.NoContent();
        });

        // Zone als LED-Streifen hinter dem Monitor festlegen (nur Darstellung/Lichtverteilung)
        app.MapPost("/api/ambient/strip", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<StripBody>(Rok1nHost.Json);
            if (b is null || string.IsNullOrEmpty(b.DeviceId) || string.IsNullOrEmpty(b.Zone)) return Bad("Ungültige Anfrage");
            if (b.Remove != true)
            {
                var s0 = h.Store.Settings.Ambient.Strips.FirstOrDefault(x => x.DeviceId == b.DeviceId && x.Zone == b.Zone);
                var cfg = new StripConfig { DeviceId = b.DeviceId, Zone = b.Zone, Name = (b.Name ?? "LED-Streifen").Trim(), Location = b.Location ?? "monitor",
                    Edges = (b.Edges ?? []).Select(e => new StripEdge { Edge = e.Edge ?? "top", Leds = e.Leds, Reverse = e.Reverse }).ToList(), Mirror = b.Mirror == true, MirrorMode = b.MirrorMode is "tb" or "tb-rev" ? b.MirrorMode : "", SmoothMs = Math.Clamp(b.SmoothMs ?? s0?.SmoothMs ?? 450, 0, 3000),
                    Brightness = Math.Clamp(b.Brightness ?? s0?.Brightness ?? 1, 0, 1), ScreenEdge = (b.ScreenEdge ?? s0?.ScreenEdge) is "top" or "bottom" ? (b.ScreenEdge ?? s0!.ScreenEdge) : "both",
                    ScreenDepth = Math.Clamp(b.ScreenDepth ?? s0?.ScreenDepth ?? 0.08, 0.02, 0.35), ScreenSpread = Math.Clamp(b.ScreenSpread ?? s0?.ScreenSpread ?? 0.04, 0, 0.15),
                    BlackFilter = Math.Clamp(b.BlackFilter ?? s0?.BlackFilter ?? 0.06, 0, 0.3), ScreenSaturation = Math.Clamp(b.ScreenSaturation ?? s0?.ScreenSaturation ?? 1.2, 0.5, 2),
                    PowerLimitA = Math.Clamp(b.PowerLimitA ?? s0?.PowerLimitA ?? 2.5, 0, 10), MaPerLed = Math.Clamp(b.MaPerLed ?? s0?.MaPerLed ?? 16.3, 1, 80), Separate = b.Mirror != true && (b.Separate ?? s0?.Separate ?? false) };
                var err = StripGeometry.Validate(cfg, E()?.Devices().FirstOrDefault(d => d.Id == b.DeviceId));
                if (err.Count > 0) return Bad(string.Join(" ", err));
                h.Store.Update(s =>
                {
                    s.Ambient.Strips = s.Ambient.Strips.Where(c => !(c.DeviceId == b.DeviceId && c.Zone == b.Zone)).Append(cfg).ToList();
                    // Eine Zone ist entweder Lüfteranschluss oder Streifen
                    s.Ambient.FanChannels = s.Ambient.FanChannels.Where(c => !(c.DeviceId == b.DeviceId && c.Zone == b.Zone)).ToList();
                    if (b.MonitorWidthCm is { } mw) s.Ambient.MonitorWidthCm = Math.Clamp(mw, 40, 140);
                });
            }
            else h.Store.Update(s => s.Ambient.Strips = s.Ambient.Strips.Where(c => !(c.DeviceId == b.DeviceId && c.Zone == b.Zone)).ToList());
            E()?.Wake();
            return J(State());
        });

        // Zonengröße über OpenRGB ändern (offizielle SDK-Anfrage; nichts wird in das Gerät geschrieben)
        // Helligkeit je Gerät (wirkt auf die Ausgabe, zusätzlich zur Szene)
        app.MapPost("/api/ambient/devicebrightness", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<DevBrightBody>(Rok1nHost.Json);
            if (b is null || string.IsNullOrEmpty(b.DeviceId)) return Bad("Ungültige Anfrage");
            h.Store.Update(s => { if (b.Brightness >= 0.999) s.Ambient.DeviceBrightness.Remove(b.DeviceId); else s.Ambient.DeviceBrightness[b.DeviceId] = Math.Clamp(b.Brightness, 0, 1); });
            E()?.Wake();
            return J(State());
        });

        app.MapPost("/api/ambient/zonesize", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<ZoneSizeBody>(Rok1nHost.Json);
            if (b is null || string.IsNullOrEmpty(b.DeviceId) || string.IsNullOrEmpty(b.Zone)) return Bad("Ungültige Anfrage");
            if (E() is not { } eng) return Bad("Ambient Studio ist nicht aktiv.");
            if (eng.ResizeZone(b.DeviceId, b.Zone, b.Size) is { } err) return Bad(err);
            await Task.Delay(1800);
            return J(State());
        });

        app.MapPost("/api/ambient/fanchannel", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<FanBody>(Rok1nHost.Json);
            if (b is null || string.IsNullOrEmpty(b.DeviceId) || string.IsNullOrEmpty(b.Zone)) return Bad("Ungültige Anfrage");
            h.Store.Update(s =>
            {
                var list = s.Ambient.FanChannels.Where(c => !(c.DeviceId == b.DeviceId && c.Zone == b.Zone)).ToList();
                if (b.Remove != true)
                {
                    var cur = s.Ambient.FanChannels.FirstOrDefault(c => c.DeviceId == b.DeviceId && c.Zone == b.Zone) ?? new FanChannelConfig { DeviceId = b.DeviceId, Zone = b.Zone };
                    list.Add(new FanChannelConfig
                    {
                        DeviceId = b.DeviceId, Zone = b.Zone,
                        FanCount = Math.Clamp(b.FanCount ?? cur.FanCount, 1, 12), LedsPerFan = Math.Clamp(b.LedsPerFan ?? cur.LedsPerFan, 1, 120),
                        CounterClockwise = b.CounterClockwise ?? cur.CounterClockwise, StartOffset = Math.Clamp(b.StartOffset ?? cur.StartOffset, 0, 119),
                        ReverseOrder = b.ReverseOrder ?? cur.ReverseOrder, Mirrored = b.Mirrored ?? cur.Mirrored,
                        Position = b.Position is "front" or "top" or "rear" or "bottom" or "side" or "cooler" or "radiator" ? b.Position : cur.Position,
                    });
                    s.Ambient.Strips = s.Ambient.Strips.Where(c => !(c.DeviceId == b.DeviceId && c.Zone == b.Zone)).ToList();   // Zone ist jetzt Lüfteranschluss
                }
                s.Ambient.FanChannels = list;
            });
            E()?.Wake();
            return J(State());
        });

        app.MapPost("/api/ambient/boot", (HttpContext ctx) => { if (!IsLocal(ctx)) return Results.StatusCode(403); E()?.PlayBoot(); return Results.NoContent(); });

        // Bereinigter Diagnosebericht: keine Seriennummern, keine Gerätepfade
        app.MapGet("/api/ambient/report", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var e = E(); var s = h.Store.Settings.Ambient;
            var report = new
            {
                generated = DateTimeOffset.Now, version = typeof(AmbientApi).Assembly.GetName().Version?.ToString(),
                enabled = s.Enabled, providers = e?.ProviderInfos(), conflicts = e?.Conflicts, openRgbRunning = e?.OpenRgbProcessRunning,
                frame = e?.Frame is { } f ? new { f.Fps, f.FrameMs, f.SceneId } : null,
                devices = e?.Devices().Select(d => new { d.ProviderId, d.Name, d.Vendor, type = d.Type.ToString(), leds = d.Leds.Count, zones = d.Zones.Select(z => new { z.Name, z.Kind, z.Count }), d.Modes, d.ActiveMode, d.DirectCapable, support = d.Support.ToString(), confirmedByUser = s.ConfirmedDevices.Contains(d.Id), d.SupportNote, d.Simulated, d.MaxFps }),
            };
            return Results.Text(JsonSerializer.Serialize(report, new JsonSerializerOptions(Rok1nHost.Json) { WriteIndented = true }), "application/json");
        });
    }

    private static IReadOnlyList<string> MonitorNames(AmbientEngine e)
    {
        try { using var c = e.ScreenFactory!(); return c.Monitors(); } catch { return []; }
    }

    private static List<string> RecentGames(Rok1nHost h)
    {
        try { return h.History.Sessions(80).Select(x => x.Game).Where(g => !string.IsNullOrWhiteSpace(g)).Distinct().Take(12).ToList(); } catch { return []; }
    }

    private static string MetricGroup(string key) => key switch
    {
        _ when key.EndsWith(".temp") || key is "gpu.hotspot" or "gpu.memtemp" => "Temperaturen",
        _ when key.EndsWith(".load") || key == "ssd.activity" => "Auslastung",
        "fps" or "fps.low1" or "frametime" or "session.min" => "Gaming",
        _ when key.EndsWith(".power") => "Energie",
        _ when key.StartsWith("net.") => "Netzwerk",
        _ => "Systemzustand",
    };

    private static bool IsLocalHost(string host) => host.Trim() is "127.0.0.1" or "localhost" or "::1";
}
