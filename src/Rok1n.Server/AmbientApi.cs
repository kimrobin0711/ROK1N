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
    private sealed record TestBody(string DeviceId, int? Led);
    private sealed record DeviceBody(string Id, bool? Enabled, double? X, double? Y, double? W, double? H);
    private sealed record SettingsBody(bool? OpenRgbEnabled, string? OpenRgbHost, int? OpenRgbPort, bool? SimulationEnabled, int? Fps, double? Brightness, bool? ReduceWhileGaming,
        bool? AutoGameEnabled, string? AutoGameScene, bool? AlertPulse, bool? NightEnabled, int? NightFrom, int? NightTo, string? NightScene, bool? BootOnEnable);

    public static void Map(WebApplication app, Rok1nHost h)
    {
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
                settings = new { s.Enabled, s.OpenRgbEnabled, s.OpenRgbHost, s.OpenRgbPort, s.SimulationEnabled, s.Fps, s.Brightness, s.ReduceWhileGaming, s.ActiveScene,
                    s.AutoGameEnabled, s.AutoGameScene, s.AlertPulse, s.NightEnabled, s.NightFrom, s.NightTo, s.NightScene, s.BootOnEnable },
                effective = new { scene = sid, reason },
                providers = e?.ProviderInfos() ?? [],
                openRgbRunning = e?.OpenRgbProcessRunning ?? false,
                conflicts = e?.Conflicts ?? [],
                devices = devs.Select(d => new
                {
                    d.Id, d.ProviderId, d.Name, d.Vendor, d.Description, type = d.Type.ToString(), d.Simulated, d.DirectCapable, support = d.Support.ToString(), d.SupportNote, d.MirrorNote,
                    d.MaxFps, d.HasBrightness, d.Modes, d.ActiveMode, zones = d.Zones, leds = d.Leds.Select(l => new object[] { l.Index, l.Name, l.Zone, l.U, l.V }),
                    placement = place.GetValueOrDefault(d.Id),
                    inCase = AmbientEngine.CaseTypes.Contains(d.Type),
                }),
                scenes, effects = Effects.Catalog,
                metrics = Effects.Metrics.Select(m => new { m.key, m.label, m.unit, m.min, m.max, value = Effects.Metric(m.key, h.Engine.Latest, DateTimeOffset.UtcNow) }),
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
            });
            E()?.Wake();
            return J(State());
        });

        app.MapPost("/api/ambient/scene", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<IdBody>(Rok1nHost.Json);
            if (b?.Id is not { Length: > 0 } id || !BuiltinScenes.All().Concat(h.Store.Settings.Ambient.CustomScenes).Any(x => x.Id == id)) return Bad("Unbekannte Szene");
            h.Store.Update(s => s.Ambient.ActiveScene = id);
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
            if (string.IsNullOrWhiteSpace(sc.Id) || sc.Builtin || BuiltinScenes.All().Any(x => x.Id == sc.Id)) sc.Id = "u-" + Guid.NewGuid().ToString("N")[..8];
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
                };
                s.Ambient.Layout = new Dictionary<string, DevicePlacement>(s.Ambient.Layout) { [b.Id] = p };
            });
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
            E()?.Test(b.DeviceId, b.Led);
            return Results.NoContent();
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
                devices = e?.Devices().Select(d => new { d.ProviderId, d.Name, d.Vendor, type = d.Type.ToString(), leds = d.Leds.Count, zones = d.Zones.Select(z => new { z.Name, z.Kind, z.Count }), d.Modes, d.ActiveMode, d.DirectCapable, support = d.Support.ToString(), d.SupportNote, d.Simulated, d.MaxFps }),
            };
            return Results.Text(JsonSerializer.Serialize(report, new JsonSerializerOptions(Rok1nHost.Json) { WriteIndented = true }), "application/json");
        });
    }

    private static bool IsLocalHost(string host) => host.Trim() is "127.0.0.1" or "localhost" or "::1";
}
