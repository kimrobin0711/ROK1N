using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Rok1n.Core.Twin;

namespace Rok1n.Server;

/// <summary>Digital-Twin-Konfigurator: visuelle Konfiguration, Varianten, optionales lokales Blender-Rendering, Cache. Nur lokal.</summary>
internal static class TwinApi
{
    private sealed record ActiveBody(string Active);
    private sealed record KeyBody(string Key);
    private sealed record BlenderBody(string? Path);
    private sealed record RenderBody(bool Confirm, bool Desk, bool Explode, string? Quality);

    private static BlenderRenderer.BlenderInfo? _blender;
    private static DateTime _detected = DateTime.MinValue;

    public static void Map(WebApplication app, Rok1nHost h)
    {
        static bool IsLocal(HttpContext c) => c.Items["principal"] is Principal.Local;
        IResult J(object o) => Results.Json(o, Rok1nHost.Json);
        IResult Bad(string m) => Results.BadRequest(new { error = m });
        var r = h.TwinRenderer;

        BlenderRenderer.BlenderInfo? Blender(bool refresh = false)
        {
            if (refresh || DateTime.UtcNow - _detected > TimeSpan.FromMinutes(10)) { _blender = BlenderRenderer.Detect(h.Store.Settings.Ambient.BlenderPath); _detected = DateTime.UtcNow; }
            return _blender;
        }

        object State()
        {
            var s = h.Store.Settings.Ambient; var snap = h.Engine.Latest;
            var key = TwinVisualRules.Key(s.TwinVisual, BlenderRenderer.RendererVersion);
            var b = _blender;
            return new
            {
                visual = s.TwinVisual, active = s.TwinActive, key,
                rendered = r.Has(key),
                rules = new { styles = TwinVisualRules.Styles, fanTypes = TwinVisualRules.FanTypes, positions = TwinVisualRules.FanPositions },
                // automatisch erkannt – nur lesend, getrennt von den visuellen Einstellungen
                detected = new
                {
                    cpu = snap?.Cpu?.Name, gpu = snap?.Gpus.FirstOrDefault(g => !g.Integrated)?.Name ?? snap?.Gpus.FirstOrDefault()?.Name,
                    board = snap?.Board is { } bd ? $"{bd.Manufacturer} {bd.Model}".Trim() : null,
                    ramModules = snap?.Memory?.Modules.Count ?? 0,
                    fanSensors = snap?.Board?.Fans.Where(f => f.Rpm is > 0).Select(f => new { f.Name, f.Rpm }) ?? [],
                    rgbFanChannels = s.FanChannels.Sum(c => c.FanCount),
                    sensorAssignments = s.TwinSensors.Count,
                },
                blender = new { searched = _detected != DateTime.MinValue, found = b is not null, path = b?.Path, version = b?.Version, supported = b?.Supported ?? false, note = b?.Note, configured = s.BlenderPath, scripts = r.ScriptsAvailable },
                job = r.Job is { } j ? new { j.Key, j.Status, j.Step, j.StepIndex, j.StepCount, j.Progress, j.EtaSeconds, j.Device, j.Error, log = j.Log.TakeLast(6) } : null,
                cache = r.Cache().Select(c => new { c.Key, c.Created, c.Device, c.Seconds, c.Views, c.Config }),
                gaming = snap?.ActiveSession is not null,
                plans = new
                {
                    standard = BlenderRenderer.MakePlan(false, true, "standard"),
                    full = BlenderRenderer.MakePlan(true, true, "standard"),
                    high = BlenderRenderer.MakePlan(true, true, "high"),
                },
            };
        }

        app.MapGet("/api/twin", (HttpContext ctx) => IsLocal(ctx) ? J(State()) : Results.StatusCode(403));
        app.MapPost("/api/twin/visual", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            TwinVisual? v;
            try { v = await JsonSerializer.DeserializeAsync<TwinVisual>(ctx.Request.Body, Rok1nHost.Json); } catch { return Bad("Ungültige Konfiguration."); }
            if (v is null) return Bad("Ungültige Konfiguration.");
            if (TwinVisualRules.Validate(v) is { Count: > 0 } errs) return Bad(string.Join(" ", errs));
            h.Store.Update(s => s.Ambient.TwinVisual = v);
            return J(State());
        });
        app.MapPost("/api/twin/active", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await JsonSerializer.DeserializeAsync<ActiveBody>(ctx.Request.Body, Rok1nHost.Json);
            var a = b?.Active ?? "";
            var ok = a == "default" || (a.StartsWith("variant:") && System.Text.RegularExpressions.Regex.IsMatch(a[8..], "^[a-z0-9-]{1,40}$")) || (a.StartsWith("cache:") && r.Has(a[6..]));
            if (!ok) return Bad("Unbekannter Rendersatz.");
            h.Store.Update(s => s.Ambient.TwinActive = a);
            return J(State());
        });
        app.MapPost("/api/twin/blender", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await JsonSerializer.DeserializeAsync<BlenderBody>(ctx.Request.Body, Rok1nHost.Json);
            var p = b?.Path?.Trim();
            if (!string.IsNullOrEmpty(p) && (p.Length > 400 || !Path.IsPathRooted(p) || !Path.GetFileName(p).StartsWith("blender", StringComparison.OrdinalIgnoreCase))) return Bad("Bitte den vollständigen Pfad zu blender.exe angeben.");
            h.Store.Update(s => s.Ambient.BlenderPath = string.IsNullOrEmpty(p) ? null : p);
            await Task.Run(() => Blender(true));
            return J(State());
        });
        app.MapPost("/api/twin/render", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await JsonSerializer.DeserializeAsync<RenderBody>(ctx.Request.Body, Rok1nHost.Json);
            if (b is null || !b.Confirm) return Bad("Rendern nur nach ausdrücklicher Bestätigung.");
            var bl = await Task.Run(() => Blender()) ?? await Task.Run(() => Blender(true));
            if (bl is null) return Bad("Blender wurde nicht gefunden. Blender ist optional – ohne Blender stehen die vorgerenderten Varianten zur Verfügung.");
            var err = r.Start(bl, h.Store.Settings.Ambient.TwinVisual, BlenderRenderer.MakePlan(b.Desk, b.Explode, b.Quality == "high" ? "high" : "standard"));
            return err is null ? J(State()) : Bad(err);
        });
        app.MapPost("/api/twin/render/cancel", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            r.Cancel("Vom Benutzer abgebrochen – bisheriges Modell bleibt aktiv."); return J(State());
        });
        app.MapPost("/api/twin/cache/delete", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await JsonSerializer.DeserializeAsync<KeyBody>(ctx.Request.Body, Rok1nHost.Json);
            if (b is null || !r.Delete(b.Key)) return Bad("Eintrag kann nicht gelöscht werden.");
            if (h.Store.Settings.Ambient.TwinActive == "cache:" + b.Key) h.Store.Update(s => s.Ambient.TwinActive = "default");
            return J(State());
        });
    }

    /// <summary>Spiel gestartet → laufendes Rendering abbrechen (wird vom Host bei jedem Messwert aufgerufen).</summary>
    public static void GuardGaming(Rok1nHost h)
    {
        if (h.Engine.Latest?.ActiveSession is not null && h.TwinRenderer.Job is { Status: "running" })
            h.TwinRenderer.Cancel("Spiel gestartet – Rendering abgebrochen, bisheriges Modell bleibt aktiv.");
    }
}
