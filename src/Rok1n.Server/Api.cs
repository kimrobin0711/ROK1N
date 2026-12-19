using System.Globalization;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Rok1n.Core.History;
using Rok1n.Core.Models;

namespace Rok1n.Server;

internal static class Api
{
    private static readonly string Version = typeof(Api).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion?.Split('+')[0] ?? "1.0.0";

    public static void Map(WebApplication app, Rok1nHost h)
    {
        // ---------- Authentifizierung ----------
        app.Use(async (ctx, next) =>
        {
            var path = ctx.Request.Path;
            var ip = ctx.Connection.RemoteIpAddress;

            // Lokaler Einstieg: /?token=… (nur Loopback) → HttpOnly-Cookie setzen und Token aus der URL entfernen
            if (ctx.Request.Query.TryGetValue("token", out var qt) && !path.StartsWithSegments("/ws") && AuthService.IsLoopback(ctx))
            {
                if (qt.ToString() == h.Store.Settings.LocalToken)
                {
                    SetCookie(ctx, qt.ToString(), TimeSpan.FromDays(3650));
                    var q = ctx.Request.Query.Where(kv => kv.Key != "token").Select(kv => $"{kv.Key}={Uri.EscapeDataString(kv.Value.ToString())}");
                    var qs = string.Join("&", q);
                    ctx.Response.Redirect(path + (qs.Length > 0 ? "?" + qs : ""));
                    return;
                }
            }

            var protectedPath = (path.StartsWithSegments("/api") && !path.StartsWithSegments("/api/auth/pair") && !path.StartsWithSegments("/api/ping"))
                                || path.StartsWithSegments("/ws");
            if (!protectedPath) { await next(); return; }

            if (h.Auth.IsLocked(ip)) { ctx.Response.StatusCode = 429; return; }
            if (!AuthService.OriginAllowed(ctx)) { ctx.Response.StatusCode = 403; return; }
            var principal = h.Auth.Authenticate(ctx, out var device);
            if (principal == Principal.None)
            {
                if (AuthService.ExtractToken(ctx) is not null) h.Auth.RegisterFailure(ip);
                ctx.Response.StatusCode = 401;
                await ctx.Response.WriteAsJsonAsync(new { error = "unauthorized", lan = h.Store.Settings.NetworkAccess.LanEnabled });
                return;
            }
            ctx.Items["principal"] = principal;
            ctx.Items["device"] = device;
            await next();
        });

        app.MapGet("/api/ping", () => Results.Ok(new { app = "RØK1N", version = Version }));

        app.Map("/ws", async ctx =>
        {
            if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = 400; return; }
            using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
            await h.Hub.Handle(ws, ctx.Items["principal"] is Principal.Device, ctx.RequestAborted);
        });

        // Nur der Desktop selbst (lokales Token) darf Netzwerkfreigabe, Geräte und Multi-PC verwalten.
        static bool IsLocal(HttpContext c) => c.Items["principal"] is Principal.Local;

        app.MapGet("/api/status", (HttpContext ctx) => Results.Json(new
        {
            app = "RØK1N // SYSTEM CONTROL", version = Version, demo = h.Engine.IsDemo, source = h.Engine.SourceName,
            systemId = h.Store.Settings.SystemId, systemName = h.Store.Settings.SystemName,
            principal = ctx.Items["principal"]?.ToString(), port = h.Port,
            lan = new { enabled = h.Store.Settings.NetworkAccess.LanEnabled, bound = h.LanBound, error = h.LanError, addresses = Rok1nHost.LanAddresses(), pairing = h.Auth.PairingActive, firewall = h.FirewallNote, firewallManaged = h.FirewallManaged },
            capabilities = h.Engine.Latest?.Capabilities, dataDirectory = IsLocal(ctx) ? h.Store.DataDirectory : null,
            historyBytes = h.History.DatabaseBytes(), clients = h.Hub.Count, intervalMs = h.Engine.CurrentIntervalMs(),
            engine = new
            {
                stage = h.Engine.CurrentStage, lastError = h.Engine.LastError, lastErrorAt = h.Engine.LastErrorAt, consecutiveErrors = h.Engine.ConsecutiveErrors, hasSnapshot = h.Engine.Latest is not null,
                tickMs = Math.Round(h.Engine.LastTickMs, 1), maxTickMs = Math.Round(h.Engine.MaxTickMs, 1),
                timings = h.Engine.SourceTimings?.OrderByDescending(kv => kv.Value.max).Select(kv => new { area = kv.Key, lastMs = kv.Value.last, maxMs = kv.Value.max })
            },
            logFile = IsLocal(ctx) ? Rok1n.Core.Util.Log.FilePath : null
        }, Rok1nHost.Json));

        app.MapGet("/api/snapshot", () => h.Engine.Latest is { } s ? Results.Json(s, Rok1nHost.Json) : Results.StatusCode(503));

        app.MapGet("/api/sensors", () =>
        {
            // Wer die Sensorliste abfragt, braucht sie für die nächsten Sekunden → Engine liest Sensoren mit.
            h.Engine.SetClient("rest-readings", new Core.Engine.ClientState(true, true, false));
            _ = Task.Delay(8000).ContinueWith(_ => h.Engine.SetClient("rest-readings", null));
            return Results.Json(h.Engine.Readings, Rok1nHost.Json);
        });
        app.MapPost("/api/sensors/reset-stats", () => { h.Engine.ResetStats(); return Results.Ok(); });

        app.MapGet("/api/history/catalog", () => Results.Json(MetricExtractor.Catalog.Select(kv => new { key = kv.Key, label = kv.Value.Label, unit = kv.Value.Unit }), Rok1nHost.Json));

        app.MapGet("/api/history", (string metric, long? from, long? to, int? points) =>
        {
            var (f, t) = Range(from, to, TimeSpan.FromHours(1));
            var keys = metric.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(12);
            return Results.Json(keys.Select(k => h.History.Query(k, f, t, Math.Clamp(points ?? 600, 10, 4000))).ToList(), Rok1nHost.Json);
        });

        app.MapGet("/api/events", (long? from, long? to) =>
        {
            var (f, t) = Range(from, to, TimeSpan.FromDays(7));
            return Results.Json(h.History.Events(f, t), Rok1nHost.Json);
        });

        app.MapGet("/api/energy", (string? range) =>
        {
            var now = DateTimeOffset.Now;
            var (from, bucket) = (range ?? "day") switch
            {
                "week" => (now.Date.AddDays(-6), 86400),
                "month" => (now.Date.AddDays(-29), 86400),
                "year" => (new DateTime(now.Year, now.Month, 1).AddMonths(-11), 86400 * 30),
                _ => (now.AddHours(-23).Date.AddHours(now.AddHours(-23).Hour), 3600)
            };
            var e = h.Store.Settings.Energy;
            var buckets = h.History.QueryEnergy(new DateTimeOffset(from), now, 3600);
            // Lokale Kalendergrenzen für Tages-/Monats-Buckets
            var grouped = buckets.GroupBy(b =>
            {
                var local = DateTimeOffset.FromUnixTimeSeconds(b.T).ToLocalTime();
                return range switch { "year" => new DateTimeOffset(local.Year, local.Month, 1, 0, 0, 0, local.Offset), "week" or "month" => new DateTimeOffset(local.Date, local.Offset), _ => new DateTimeOffset(local.Year, local.Month, local.Day, local.Hour, 0, 0, local.Offset) };
            }).Select(g => new
            {
                t = g.Key.ToUnixTimeSeconds(), measuredWh = Math.Round(g.Sum(x => x.MeasuredWh), 2), estimatedWh = Math.Round(g.Sum(x => x.EstimatedWh), 2), gamingWh = Math.Round(g.Sum(x => x.GamingWh), 2),
                // null = Altdaten ohne Zeiterfassung (vor 1.1.0)
                recordedSeconds = g.All(x => x.RecordedSeconds is null) ? (double?)null : Math.Round(g.Sum(x => x.RecordedSeconds ?? 0)),
                measuredSeconds = g.All(x => x.MeasuredSeconds is null) ? (double?)null : Math.Round(g.Sum(x => x.MeasuredSeconds ?? 0))
            }).ToList();
            var totalEst = grouped.Sum(x => x.estimatedWh);
            var measuredKnown = grouped.Any(x => x.measuredSeconds is > 0 || (x.measuredSeconds is null && x.measuredWh > 0));
            // Grundlage für Durchschnitt und Hochrechnung: nur Tage mit erfasster Aufzeichnungszeit
            var allHours = h.History.QueryEnergy(DateTimeOffset.UnixEpoch, now, 3600);
            var daysRec = allHours.Where(x => x.RecordedSeconds is > 0)
                .GroupBy(x => DateTimeOffset.FromUnixTimeSeconds(x.T).ToLocalTime().Date)
                .Select(g => (wh: g.Sum(x => x.EstimatedWh), sec: g.Sum(x => x.RecordedSeconds ?? 0))).ToList();
            var recordedHoursAll = daysRec.Sum(d => d.sec) / 3600;
            const int minDaysAvg = 3, minDaysProjection = 7; const double minHoursProjection = 24;
            double? avgDaily = daysRec.Count >= minDaysAvg ? Math.Round(daysRec.Sum(d => d.wh) / 1000 / daysRec.Count, 3) : null;
            var canProject = daysRec.Count >= minDaysProjection && recordedHoursAll >= minHoursProjection;
            var power = h.History.Query("power.est", now.AddDays(-30), now, 30);
            return Results.Json(new
            {
                range = range ?? "day", bucketSeconds = bucket, price = e.PricePerKwh, currency = e.Currency, buckets = grouped,
                totals = new
                {
                    measuredKwh = measuredKnown ? Math.Round(grouped.Sum(x => x.measuredWh) / 1000, 3) : (double?)null,
                    estimatedKwh = Math.Round(totalEst / 1000, 3),
                    gamingKwh = Math.Round(grouped.Sum(x => x.gamingWh) / 1000, 3), cost = Math.Round(totalEst / 1000 * e.PricePerKwh, 2),
                    recordedHours = grouped.Any(x => x.recordedSeconds is not null) ? Math.Round(grouped.Sum(x => x.recordedSeconds ?? 0) / 3600, 2) : (double?)null,
                    avgDailyKwh = avgDaily,
                    projectedYearKwh = canProject ? Math.Round(avgDaily!.Value * 365, 1) : (double?)null,
                    projectedYearCost = canProject ? Math.Round(avgDaily!.Value * 365 * e.PricePerKwh, 2) : (double?)null,
                    basisDays = daysRec.Count, basisHours = Math.Round(recordedHoursAll, 1),
                    projectionNote = canProject
                        ? $"Grundlage: {daysRec.Count} Tage mit insgesamt {recordedHoursAll:0} h Aufzeichnung (Ø je aufgezeichnetem Tag × 365)"
                        : $"Hochrechnung erst ab {minDaysProjection} Tagen und {minHoursProjection:0} h Aufzeichnung – bisher {daysRec.Count} Tag(e), {(recordedHoursAll < 1 ? $"{recordedHoursAll * 60:0} min" : $"{recordedHoursAll:0.#} h")}",
                    avgPowerW = power.Avg is { } a ? Math.Round(a, 1) : (double?)null, peakPowerW = power.Max is { } m ? Math.Round(m, 1) : (double?)null
                },
                isEstimate = true,
                method = h.Engine.Latest?.Power?.EstimateMethod
            }, Rok1nHost.Json);
        });

        app.MapGet("/api/sessions", (string? game, int? limit) =>
        {
            var e = h.Store.Settings.Energy;
            return Results.Json(h.History.Sessions(Math.Clamp(limit ?? 200, 1, 2000), game).Select(s => new
            {
                s.Id, s.Game, s.Executable, s.Start, s.End, s.Detection, s.AvgFps, s.Low1, s.Low01, s.Frames, s.AvgCpuLoad, s.AvgGpuLoad, s.MaxCpuTemp, s.MaxGpuTemp, s.AvgPowerW, s.EnergyWh,
                durationSeconds = (s.End ?? DateTimeOffset.UtcNow.ToUnixTimeSeconds()) - s.Start,
                cost = s.EnergyWh is { } wh ? Math.Round(wh / 1000 * e.PricePerKwh, 3) : (double?)null, active = s.End is null
            }), Rok1nHost.Json);
        });
        app.MapDelete("/api/sessions/{id:long}", (long id) => { h.History.DeleteSession(id); return Results.Ok(); });
        app.MapGet("/api/games", () => Results.Json(h.History.Sessions(5000).Where(s => s.End is not null).GroupBy(s => s.Game).Select(g => new
        {
            game = g.Key, sessions = g.Count(), totalSeconds = g.Sum(s => s.End!.Value - s.Start),
            avgFps = g.Where(s => s.AvgFps is not null).Select(s => s.AvgFps!.Value).DefaultIfEmpty().Average() is var a && a > 0 ? Math.Round(a, 1) : (double?)null,
            energyKwh = Math.Round(g.Sum(s => s.EnergyWh ?? 0) / 1000, 3),
            cost = Math.Round(g.Sum(s => s.EnergyWh ?? 0) / 1000 * h.Store.Settings.Energy.PricePerKwh, 2),
            maxGpuTemp = g.Max(s => s.MaxGpuTemp), lastPlayed = g.Max(s => s.Start)
        }).OrderByDescending(x => x.lastPlayed), Rok1nHost.Json));

        app.MapGet("/api/alerts/history", () => Results.Json(h.Engine.Alerts.History, Rok1nHost.Json));

        app.MapGet("/api/export", (string? format, string? metric, long? from, long? to, string? kind) =>
        {
            var (f, t) = Range(from, to, TimeSpan.FromDays(1));
            var stamp = DateTime.Now.ToString("yyyyMMdd-HHmm");
            if (kind == "sessions")
            {
                var sessions = h.History.Sessions(10000);
                if (format == "json") return Results.File(JsonSerializer.SerializeToUtf8Bytes(sessions, Rok1nHost.Json), "application/json", $"rok1n-sessions-{stamp}.json");
                var sb = new StringBuilder("id;game;executable;start;end;avg_fps;low1;avg_cpu_load;avg_gpu_load;max_cpu_temp;max_gpu_temp;avg_power_w_est;energy_wh_est\n");
                foreach (var s in sessions)
                    sb.AppendLine(string.Join(';', s.Id, Csv(s.Game), Csv(s.Executable), Iso(s.Start), s.End is { } en ? Iso(en) : "", N(s.AvgFps), N(s.Low1), N(s.AvgCpuLoad), N(s.AvgGpuLoad), N(s.MaxCpuTemp), N(s.MaxGpuTemp), N(s.AvgPowerW), N(s.EnergyWh)));
                return Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray(), "text/csv", $"rok1n-sessions-{stamp}.csv");
            }
            var keys = (metric ?? string.Join(',', MetricExtractor.Catalog.Keys)).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            var series = keys.Select(k => h.History.Query(k, f, t, 20000)).Where(s => s.Points.Count > 0).ToList();
            if (format == "json")
                return Results.File(JsonSerializer.SerializeToUtf8Bytes(new { system = h.Store.Settings.SystemName, from = f, to = t, demo = h.Engine.IsDemo, series }, Rok1nHost.Json), "application/json", $"rok1n-history-{stamp}.json");
            var csv = new StringBuilder("timestamp;metric;unit;avg;min;max\n");
            foreach (var s in series) foreach (var p in s.Points) csv.AppendLine($"{Iso(p.T)};{s.Metric};{s.Unit};{N(p.Avg)};{N(p.Min)};{N(p.Max)}");
            return Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(csv.ToString())).ToArray(), "text/csv", $"rok1n-history-{stamp}.csv");
        });

        // ---------- Einstellungen ----------
        app.MapGet("/api/settings", (HttpContext ctx) =>
        {
            var s = h.Store.Settings;
            return Results.Json(new
            {
                s.SystemName, s.SystemId, s.Polling, s.Thresholds, s.TemperatureOverrides, s.Energy, s.Gaming, s.History, s.PingTarget, s.Ui,
                networkAccess = new { s.NetworkAccess.LanEnabled, s.NetworkAccess.Port, s.NetworkAccess.AllowRemoteAgents }
            }, Rok1nHost.Json);
        });

        app.MapPut("/api/settings", async (HttpContext ctx) =>
        {
            var body = await JsonNode.ParseAsync(ctx.Request.Body) as JsonObject;
            if (body is null) return Results.BadRequest();
            var device = ctx.Items["principal"] is Principal.Device;
            h.Store.Update(s =>
            {
                T? Get<T>(string n) => body.TryGetPropertyValue(n, out var v) && v is not null ? v.Deserialize<T>(Rok1nHost.Json) : default;
                if (Get<string>("systemName") is { Length: > 0 and <= 60 } name) s.SystemName = name;
                if (Get<string>("pingTarget") is { Length: > 0 and <= 255 } pt) s.PingTarget = pt;
                if (Get<ThresholdSettings>("thresholds") is { } th)
                {
                    // Temperaturgrenzen werden ausschließlich über temperatureOverrides gesetzt.
                    var cur = s.Thresholds;
                    (th.CpuTempWarn, th.CpuTempCritical, th.GpuTempWarn, th.GpuTempCritical, th.GpuHotspotWarn, th.GpuHotspotCritical) = (cur.CpuTempWarn, cur.CpuTempCritical, cur.GpuTempWarn, cur.GpuTempCritical, cur.GpuHotspotWarn, cur.GpuHotspotCritical);
                    (th.StorageTempWarn, th.StorageTempCritical, th.VramTempWarn, th.VramTempCritical, th.RamTempWarn, th.RamTempCritical) = (cur.StorageTempWarn, cur.StorageTempCritical, cur.VramTempWarn, cur.VramTempCritical, cur.RamTempWarn, cur.RamTempCritical);
                    (th.VrmTempWarn, th.VrmTempCritical, th.ChipsetTempWarn, th.ChipsetTempCritical) = (cur.VrmTempWarn, cur.VrmTempCritical, cur.ChipsetTempWarn, cur.ChipsetTempCritical);
                    th.SustainSeconds = Math.Clamp(th.SustainSeconds, 1, 120);
                    s.Thresholds = th;
                }
                if (Get<Dictionary<string, TempOverride>>("temperatureOverrides") is { } ov)
                    s.TemperatureOverrides = ov.Where(kv => Rok1n.Core.Thermal.ThermalProfiles.Keys.Contains(kv.Key))
                        .Select(kv => (kv.Key, o: new TempOverride { Warn = Valid(kv.Value.Warn), Critical = Valid(kv.Value.Critical) }))
                        .Where(x => (x.o.Warn is null || x.o.Critical is null || x.o.Warn < x.o.Critical) && (x.o.Warn is not null || x.o.Critical is not null))
                        .ToDictionary(x => x.Key, x => x.o);
                static double? Valid(double? v) => v is >= 20 and <= 130 ? v : null;
                if (Get<EnergySettings>("energy") is { } en) s.Energy = en;
                if (Get<PollingSettings>("polling") is { } po) s.Polling = Sanitize(po);
                if (Get<HistorySettings>("history") is { } hi) { s.History.Enabled = hi.Enabled; s.History.FineRetentionHours = Math.Clamp(hi.FineRetentionHours, 1, 720); s.History.MinuteRetentionDays = Math.Clamp(hi.MinuteRetentionDays, 1, 365); s.History.HourRetentionDays = Math.Clamp(hi.HourRetentionDays, 7, 3650); }
                if (!device && Get<GamingSettings>("gaming") is { } ga) s.Gaming = ga; // Pfade nur lokal änderbar
                if (Get<JsonObject>("ui") is { } ui) s.Ui = ui;
            });
            h.Engine.Wake();
            return Results.Ok();
        });

        app.MapPut("/api/ui", async (HttpContext ctx) =>
        {
            if (await JsonNode.ParseAsync(ctx.Request.Body) is not JsonObject ui) return Results.BadRequest();
            h.Store.Update(s => s.Ui = ui);
            return Results.Ok();
        });

        // ---------- LAN / Pairing ----------
        app.MapPost("/api/lan", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var body = await ctx.Request.ReadFromJsonAsync<JsonElement>();
            var enable = body.TryGetProperty("enabled", out var e) && e.GetBoolean();
            if (body.TryGetProperty("port", out var p) && p.TryGetInt32(out var port) && port is >= 1024 and <= 65535) h.Store.Settings.NetworkAccess.Port = port;
            h.Store.Update(s => s.NetworkAccess.LanEnabled = enable);
            if (!enable) h.Auth.CancelPairing();
            _ = Task.Run(async () => { await Task.Delay(300); await h.RestartWebAsync(); });
            return Results.Ok(new { enabled = enable, restarting = true });
        });

        app.MapPost("/api/lan/pairing", (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            if (!h.Store.Settings.NetworkAccess.LanEnabled || !h.LanBound) return Results.BadRequest(new { error = "LAN-Zugriff ist nicht aktiv" });
            var (code, expires) = h.Auth.CreatePairingCode();
            var urls = Rok1nHost.LanAddresses().Select(a => $"http://{a}:{h.Port}/pair#{code}").ToList();
            return Results.Json(new { code, expires, urls }, Rok1nHost.Json);
        });

        app.MapPost("/api/auth/pair", async (HttpContext ctx) =>
        {
            if (h.Auth.IsLocked(ctx.Connection.RemoteIpAddress)) return Results.StatusCode(429);
            JsonElement body;
            try { body = await ctx.Request.ReadFromJsonAsync<JsonElement>(); } catch { return Results.BadRequest(); }
            var code = body.TryGetProperty("code", out var c) ? c.GetString() ?? "" : "";
            var name = body.TryGetProperty("deviceName", out var n) ? n.GetString() ?? "" : "";
            if (!AuthService.IsLoopback(ctx) && !h.Store.Settings.NetworkAccess.LanEnabled) return Results.StatusCode(403);
            var (ok, token, dev) = h.Auth.Pair(code, name);
            if (!ok) { h.Auth.RegisterFailure(ctx.Connection.RemoteIpAddress); return Results.Unauthorized(); }
            SetCookie(ctx, token!, TimeSpan.FromDays(365));
            return Results.Json(new { token, deviceId = dev!.Id }, Rok1nHost.Json);
        });

        app.MapGet("/api/devices", (HttpContext ctx) => IsLocal(ctx)
            ? Results.Json(h.Store.State.Devices.Select(d => new { d.Id, d.Name, d.Created, d.LastSeen, d.LastIp }), Rok1nHost.Json)
            : Results.StatusCode(403));
        app.MapDelete("/api/devices/{id}", (HttpContext ctx, string id) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            h.Store.State.Devices.RemoveAll(d => d.Id == id); h.Store.Save();
            return Results.Ok();
        });

        // ---------- Multi-PC ----------
        app.MapGet("/api/systems", () => Results.Json(new
        {
            local = new { id = h.Store.Settings.SystemId, name = h.Store.Settings.SystemName, latest = h.Engine.Latest },
            remotes = h.Remotes.Status()
        }, Rok1nHost.Json));
        app.MapPost("/api/systems", async (HttpContext ctx) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            var b = await ctx.Request.ReadFromJsonAsync<JsonElement>();
            string S(string n) => b.TryGetProperty(n, out var v) ? v.GetString() ?? "" : "";
            var (ok, err, cfg) = await h.Remotes.Add(S("name"), S("url"), S("code"), ctx.RequestAborted);
            return ok ? Results.Json(new { cfg!.Id, cfg.Name, cfg.BaseUrl }, Rok1nHost.Json) : Results.BadRequest(new { error = err });
        });
        app.MapDelete("/api/systems/{id}", (HttpContext ctx, string id) =>
        {
            if (!IsLocal(ctx)) return Results.StatusCode(403);
            h.Store.Update(s => s.RemoteSystems.RemoveAll(r => r.Id == id));
            return Results.Ok();
        });
        app.MapGet("/api/systems/{id}/proxy/{**rest}", async (HttpContext ctx, string id, string rest) =>
        {
            var allowed = new[] { "history", "events", "energy", "sessions", "games", "status" };
            if (!allowed.Any(a => rest.StartsWith(a))) return Results.StatusCode(403);
            var resp = await h.Remotes.Proxy(id, "/api/" + rest + ctx.Request.QueryString, ctx.RequestAborted);
            if (resp is null) return Results.NotFound();
            return Results.Stream(await resp.Content.ReadAsStreamAsync(), resp.Content.Headers.ContentType?.ToString() ?? "application/json");
        });
    }

    private static PollingSettings Sanitize(PollingSettings p)
    {
        p.ActiveIntervalMs = Math.Clamp(p.ActiveIntervalMs, 250, 10000);
        p.BackgroundIntervalMs = Math.Clamp(p.BackgroundIntervalMs, 1000, 60000);
        p.GamingIntervalMs = Math.Clamp(p.GamingIntervalMs, 250, 10000);
        p.ProcessScanEvery = Math.Clamp(p.ProcessScanEvery, 1, 30);
        p.StaticInfoRefreshMinutes = Math.Clamp(p.StaticInfoRefreshMinutes, 1, 120);
        return p;
    }

    private static void SetCookie(HttpContext ctx, string token, TimeSpan maxAge) =>
        ctx.Response.Cookies.Append(AuthService.CookieName, token, new CookieOptions
        {
            HttpOnly = true, SameSite = SameSiteMode.Strict, Path = "/", MaxAge = maxAge, Secure = ctx.Request.IsHttps, IsEssential = true
        });

    private static (DateTimeOffset, DateTimeOffset) Range(long? from, long? to, TimeSpan def)
    {
        var t = to is { } tt ? DateTimeOffset.FromUnixTimeSeconds(tt) : DateTimeOffset.UtcNow;
        var f = from is { } ff ? DateTimeOffset.FromUnixTimeSeconds(ff) : t - def;
        if (f > t) (f, t) = (t, f);
        return (f, t);
    }

    private static string Iso(long unix) => DateTimeOffset.FromUnixTimeSeconds(unix).ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss");
    private static string N(double? v) => v is { } x ? x.ToString("0.###", CultureInfo.InvariantCulture) : "";
    private static string Csv(string? s) => s is null ? "" : s.Contains(';') || s.Contains('"') ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;
}
