using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Rok1n.Core.Fans;
using Rok1n.Core.Models;

namespace Rok1n.Server;

/// <summary>
/// Expertenmodus Lüfter. Alle Endpunkte nur lokal (nie über LAN/Handy), alle Änderungen landen im Diagnoseprotokoll.
/// </summary>
internal static class FanApi
{
    private sealed record EnableBody(bool Acknowledge);
    private sealed record TestBody(List<FanCurve>? Curves);

    public static void Map(WebApplication app, Rok1nHost h)
    {
        static bool IsLocal(HttpContext c) => c.Items["principal"] is Principal.Local;
        ThresholdSettings Th() => h.Engine.Latest?.Thresholds ?? h.Store.Settings.Thresholds;

        object State()
        {
            var fx = h.Store.Settings.FanExpert;
            return new
            {
                available = h.Fans is not null, reason = h.FansUnavailableReason, pendingRelease = h.Fans is null && !h.Engine.IsDemo && File.Exists(h.FansDataMarker), demo = h.Engine.IsDemo,
                fx.Enabled, fx.AcknowledgedAt, fx.Active, fx.Curves,
                rules = new { FanRules.PumpMin, FanRules.CpuMin, FanRules.CaseMin, testSeconds = FanRules.TestDuration.TotalSeconds, cpuWarn = Th().CpuTempWarn, gpuWarn = Th().GpuTempWarn },
                channels = h.Fans?.Channels().Select(c => new { c.Id, c.Name, kind = c.Kind.ToString().ToLowerInvariant(), c.Rpm, c.Percent, min = FanRules.MinPercent(c.Kind) }),
                testCurves = h.Fans?.TestCurves,
                status = h.Engine.Latest?.FanControl,
            };
        }
        IResult Json(object o) => Results.Json(o, Rok1nHost.Json);
        IResult Bad(string m) => Results.BadRequest(new { error = m });

        app.MapGet("/api/fans", (HttpContext ctx) => IsLocal(ctx) ? Json(State()) : Results.StatusCode(403));

        app.MapPost("/api/fans/enable", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<EnableBody>(Rok1nHost.Json);
            if (b?.Acknowledge != true) return Bad("Der Warnhinweis muss bestätigt werden.");
            h.Store.Update(s => { s.FanExpert.Enabled = true; s.FanExpert.AcknowledgedAt = DateTimeOffset.Now; });
            Rok1n.Core.Util.Log.Info("Lüftersteuerung: Expertenmodus eingeschaltet (Warnhinweis bestätigt)");
            return Json(State());
        });

        app.MapPost("/api/fans/disable", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            h.Fans?.ReleaseAll("Expertenmodus ausgeschaltet");
            h.Store.Update(s => { s.FanExpert.Enabled = false; s.FanExpert.Active = false; });
            h.Engine.Wake();
            Rok1n.Core.Util.Log.Info("Lüftersteuerung: Expertenmodus ausgeschaltet");
            return Json(State());
        });

        app.MapPost("/api/fans/test", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            if (!h.Store.Settings.FanExpert.Enabled) return Bad("Der Expertenmodus ist aus.");
            if (h.Fans is null) return Bad(h.FansUnavailableReason ?? "Nicht verfügbar.");
            var b = await ctx.Request.ReadFromJsonAsync<TestBody>(Rok1nHost.Json);
            var curves = b?.Curves ?? [];
            if (curves.Count == 0) return Bad("Keine Kurve übergeben.");
            var ch = h.Fans.Channels();
            var errors = new List<object>();
            foreach (var c in curves)
            {
                var k = ch.FirstOrDefault(x => x.Id == c.ChannelId);
                if (k is null) { errors.Add(new { channelId = c.ChannelId, errors = new[] { "Anschluss nicht gefunden." } }); continue; }
                var e = FanRules.Validate(c, k.Kind, Th());
                if (e.Count > 0) errors.Add(new { channelId = c.ChannelId, errors = e });
            }
            if (curves.Select(c => c.ChannelId).Distinct().Count() != curves.Count) return Bad("Pro Anschluss nur eine Kurve.");
            if (errors.Count > 0) return Results.Json(new { error = "Kurve abgelehnt", details = errors }, Rok1nHost.Json, statusCode: 400);
            h.Fans.StartTest(curves, DateTimeOffset.UtcNow);
            h.Engine.Wake();
            Rok1n.Core.Util.Log.Info("Lüftersteuerung: Testlauf " + string.Join("; ", curves.Select(c => $"{ch.First(x => x.Id == c.ChannelId).Name} [{c.Source}] " + string.Join(" ", c.Points.Select(p => $"{p.T:0}°/{p.P:0}%")))));
            return Json(State());
        });

        app.MapPost("/api/fans/confirm", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var c = h.Fans?.ConfirmTest();
            if (c is null) return Bad("Kein Testlauf aktiv (vielleicht schon abgelaufen).");
            h.Store.Update(s => { s.FanExpert.Curves = c; s.FanExpert.Active = true; });
            return Json(State());
        });

        app.MapPost("/api/fans/cancel", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            h.Fans?.CancelTest();
            h.Engine.Wake();
            return Json(State());
        });

        app.MapPost("/api/fans/release", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            h.Fans?.ReleaseAll("auf Wunsch");
            h.Store.Update(s => s.FanExpert.Active = false);
            h.Engine.Wake();
            return Json(State());
        });

        app.MapPost("/api/fans/resume", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var fx = h.Store.Settings.FanExpert;
            if (!fx.Enabled || h.Fans is null || fx.Curves.Count == 0) return Bad("Keine bestätigten Kurven vorhanden.");
            var ch = h.Fans.Channels();
            if (fx.Curves.Any(c => ch.FirstOrDefault(x => x.Id == c.ChannelId) is not { } k || FanRules.Validate(c, k.Kind, Th()).Count > 0))
                return Bad("Gespeicherte Kurven passen nicht mehr (Anschlüsse oder Warnschwellen geändert). Bitte neu testen.");
            h.Fans.Apply(fx.Curves);
            h.Store.Update(s => s.FanExpert.Active = true);
            h.Engine.Wake();
            Rok1n.Core.Util.Log.Info("Lüftersteuerung: bestätigte Kurven wieder übernommen");
            return Json(State());
        });
    }
}
