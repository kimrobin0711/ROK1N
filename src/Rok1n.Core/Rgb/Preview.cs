namespace Rok1n.Core.Rgb;

using Rok1n.Core.Models;

/// <summary>
/// Miniatur-Vorschau für Szenen- und Effektkarten: Tastatur (22×6), Mauspad-Rand (16) und drei Lüfterringe (je 12).
/// Gerechnet wird mit denselben Effekten wie auf der echten Hardware – nur auf einem kleinen Modell-Arbeitsplatz.
/// Positionen folgen, soweit vorhanden, der Anordnung der echten Geräte.
/// </summary>
public static class PreviewRig
{
    public const int KbCols = 22, KbRows = 6, MatLeds = 16, Fans = 3, FanLeds = 12;
    public const int Count = KbCols * KbRows + MatLeds + Fans * FanLeds;

    /// <summary>Typ der Miniatur-LED: 0 = Tastatur, 1 = Mauspad, 2 = Lüfter.</summary>
    public readonly record struct MiniLed(int Kind, double U, double V, int Fan, double Ring);

    public static readonly MiniLed[] Leds = Build();

    private static MiniLed[] Build()
    {
        var l = new List<MiniLed>(Count);
        for (int r = 0; r < KbRows; r++) for (int c = 0; c < KbCols; c++) l.Add(new(0, (c + 0.5) / KbCols, (r + 0.5) / KbRows, -1, double.NaN));
        for (int i = 0; i < MatLeds; i++)
        {
            // gleichmäßig auf dem Rechteckumfang (Seitenverhältnis 2,3 : 1)
            var p = i / (double)MatLeds; double w = 2.3, h = 1, per = 2 * (w + h), d = p * per; double u, v;
            if (d < w) { u = d / w; v = 0; } else if ((d -= w) < h) { u = 1; v = d / h; } else if ((d -= h) < w) { u = 1 - d / w; v = 1; } else { d -= w; u = 0; v = 1 - d / h; }
            l.Add(new(1, u, v, -1, double.NaN));
        }
        for (int f = 0; f < Fans; f++) for (int i = 0; i < FanLeds; i++)
        {
            var ring = i / (double)FanLeds; var a = ring * Math.PI * 2 - Math.PI / 2;
            l.Add(new(2, 0.5 + Math.Cos(a) * 0.42, (f + 0.5) / Fans + Math.Sin(a) * 0.42 / Fans, f, ring));
        }
        return [.. l];
    }
}

public sealed partial class AmbientEngine
{
    private static readonly string[] KindName = ["Keyboard", "Mousemat", "Fan"];

    /// <summary>Rendert Miniaturen für mehrere Ebenen-Sätze (Szenen oder einzelne Effekte) zum aktuellen Zeitpunkt.</summary>
    public Dictionary<string, byte[]> RenderPreviews(IReadOnlyList<(string key, AmbientScene scene)> items)
    {
        var s = _settings(); var snap = _latest(); var now = DateTimeOffset.UtcNow;
        var place = Placements(s);
        var devs = Devices();
        RgbDevice? Real(RgbDeviceType t) => devs.FirstOrDefault(d => d.Type == t);
        var kb = Real(RgbDeviceType.Keyboard); var mat = Real(RgbDeviceType.Mousemat);
        var fanDev = devs.FirstOrDefault(d => s.FanChannels.Any(c => c.DeviceId == d.Id)) ?? devs.FirstOrDefault(d => CaseTypes.Contains(d.Type));
        DevicePlacement P(RgbDevice? d, DevicePlacement def) => d is not null && place.TryGetValue(d.Id, out var p) ? p : def;
        var pk = P(kb, new() { X = 34, Y = 62, W = 46, H = 16 }); var pm = P(mat, new() { X = 92, Y = 52, W = 92, H = 40 });
        var pc = P(fanDev, new() { X = 210, Y = 26, W = 28, H = 40 });
        // Miniatur-LED → nächstgelegene echte LED (für gemalte Tasten und LED-Masken)
        var map = new (RgbDevice? dev, int idx)[PreviewRig.Count];
        int Nearest(RgbDevice d, double u, double v) { var best = -1; var bd = double.MaxValue; foreach (var led in d.Leds) { var dd = Math.Pow(led.U - u, 2) + Math.Pow((led.V - v) * 0.4, 2); if (dd < bd) { bd = dd; best = led.Index; } } return best; }
        for (int i = 0; i < PreviewRig.Count; i++)
        {
            var m = PreviewRig.Leds[i];
            var d = m.Kind == 0 ? kb : m.Kind == 1 ? mat : fanDev;
            map[i] = (d, d is null || d.Leds.Count == 0 ? -1 : Nearest(d, m.U, m.V));
        }
        var ctx = new Effects.Ctx { T = Now, Snapshot = snap, CaseX = pc.X + pc.W / 2, CaseY = pc.Y + pc.H / 2, ReducedMotion = s.ReducedMotion };
        var rpms = snap?.Board?.Fans.Where(f => f.Rpm is > 100 && !f.Name.Contains("Pump", StringComparison.OrdinalIgnoreCase)).Select(f => f.Rpm!.Value).ToList();
        ctx.CaseRpm = rpms is { Count: > 0 } ? rpms.Average() : null;
        var stale = snap is null || (now - snap.Timestamp).TotalSeconds > 8;
        ctx.Telemetry = l => stale || l.Metric is null ? null : Effects.Metric(l.Metric, snap, now);
        FillCaptures(ctx, s, now);
        // Effektkacheln sollen zeigen, wie der Effekt aussieht – auch wenn gerade keine Musik/kein Bild erfasst wird
        ctx.Audio ??= PreviewSignals.Audio(now);
        if (ctx.Screen is null) { ctx.Screen = PreviewSignals.Screen(now); ctx.ScreenSat = 1.2; ctx.ScreenAvg = Rgb.Hsv((now.ToUnixTimeMilliseconds() / 1000.0 * 12) % 360, 0.8, 0.8); }
        var master = Math.Clamp(s.Brightness, 0.35, 1);
        var res = new Dictionary<string, byte[]>();
        foreach (var (key, scene) in items)
        {
            var layers = scene.Layers.Where(l => l.Enabled).ToList();
            if (layers.Any(l => l.Solo)) layers = layers.Where(l => l.Solo).ToList();
            var pals = layers.Select(l => (IReadOnlyList<Rgb>)l.Colors.Select(Rgb.FromHex).ToList()).ToArray();
            var buf = new byte[PreviewRig.Count * 3];
            for (int i = 0; i < PreviewRig.Count; i++)
            {
                var m = PreviewRig.Leds[i]; var pl = m.Kind == 0 ? pk : m.Kind == 1 ? pm : pc;
                var (rd, ri) = map[i];
                var pt = new Effects.Point(pl.X + m.U * pl.W, pl.Y + m.V * pl.H, m.U, m.V, ri, rd?.Id ?? "", KindName[m.Kind], m.Fan, m.Kind == 2 ? PreviewRig.Fans : 0, m.Ring);
                var c = Rgb.Black;
                for (int li = 0; li < layers.Count; li++)
                {
                    var l = layers[li];
                    if (!PreviewMask(l, m.Kind, rd)) continue;
                    if (l.LedMask is { Count: > 0 } lm && (rd is null || !lm.TryGetValue(rd.Id, out var idxs) || !idxs.Contains(ri))) continue;
                    var (lc, a) = Effects.EvalWithBase(l, pals[li], pt, ctx);
                    c = Effects.Blend(c, lc.Scale(Math.Clamp(l.Brightness, 0, 1)), a * Math.Clamp(l.Opacity, 0, 1), l.Blend);
                }
                c = c.Scale(master * Math.Clamp(scene.Brightness, 0, 1));
                buf[i * 3] = c.R; buf[i * 3 + 1] = c.G; buf[i * 3 + 2] = c.B;
            }
            res[key] = buf;
        }
        return res;
    }

    private static bool PreviewMask(AmbientLayer l, int kind, RgbDevice? real)
    {
        if (l.Devices is null || l.Devices.Count == 0) return true;
        foreach (var m in l.Devices)
        {
            if (real is not null && m == real.Id) return true;
            if (m == "@case" && kind == 2) return true;
            if (m == "@desk" && kind != 2) return true;
            if (m.StartsWith("@type:"))
            {
                var t = m[6..];
                if (kind == 0 && t.Equals("Keyboard", StringComparison.OrdinalIgnoreCase)) return true;
                if (kind == 1 && t.Equals("Mousemat", StringComparison.OrdinalIgnoreCase)) return true;
                if (kind == 2 && real is not null && t.Equals(real.Type.ToString(), StringComparison.OrdinalIgnoreCase)) return true;
            }
        }
        return false;
    }
}
