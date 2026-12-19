using Rok1n.Core.Models;

namespace Rok1n.Core.Rgb;

public sealed record EffectInfo(string Id, string Name, string Category, string Description, int MinColors, int MaxColors, bool Speed = true, bool Size = false, bool Direction = false);

/// <summary>
/// Effektbibliothek. Alle Effekte sind sanft: keine Stroboskope, Pulse höchstens etwa einmal pro Sekunde.
/// Koordinaten: Schreibtisch in Zentimetern (x 0..260, y 0..110).
/// </summary>
public static class Effects
{
    public const double DeskW = 260, DeskH = 110;

    public static readonly EffectInfo[] Catalog =
    [
        new("static", "Static", "Klassisch", "Eine feste Farbe", 1, 1, Speed: false),
        new("breathing", "Breathing", "Klassisch", "Sanftes Ein- und Ausblenden", 1, 1),
        new("spectrum", "Spectrum Cycle", "Klassisch", "Alle LEDs durchlaufen gemeinsam das Farbspektrum", 0, 0),
        new("rainbow", "Rainbow", "Klassisch", "Regenbogenwelle über den Schreibtisch", 0, 0, Size: true, Direction: true),
        new("gradient", "Gradient", "Klassisch", "Farbverlauf, langsam wandernd", 2, 5, Size: true, Direction: true),
        new("wave", "Wave", "Klassisch", "Farbwellen über alle Geräte", 2, 5, Size: true, Direction: true),
        new("pulse", "Color Pulse", "Klassisch", "Ringwellen von der Schreibtischmitte", 1, 3, Size: true),
        new("comet", "Comet", "Klassisch", "Lichtkopf mit Schweif läuft über den Schreibtisch", 1, 2, Size: true, Direction: true),
        new("scanner", "Scanner", "Klassisch", "Lichtbalken pendelt hin und her", 1, 1, Size: true, Direction: true),
        new("twinkle", "Twinkle", "Klassisch", "Einzelne LEDs funkeln sanft auf", 1, 3),
        new("reactor", "Reactor Core", "RØK1N", "Puls aus dem PC-Gehäuse, der über den Schreibtisch ausläuft", 1, 2, Size: true),
        new("plasma", "Plasma Flow", "RØK1N", "Fließendes Plasma", 2, 4, Size: true),
        new("aurora", "Aurora", "RØK1N", "Polarlicht-Bänder", 2, 4, Size: true),
        new("stars", "Deep Space", "RØK1N", "Wandernde Lichtpunkte", 1, 1),
        new("matrix", "Matrix Rain", "RØK1N", "Fallende Lichtspuren", 1, 1),
        new("grid", "Cyber Grid", "RØK1N", "Wanderndes Lichtraster", 1, 2, Size: true),
        new("frost", "Arctic Frost", "RØK1N", "Kühles Schimmern", 2, 2),
        new("golden", "Golden Pulse", "RØK1N", "Warmes, langsames Goldpulsieren", 1, 1),
        new("warp", "Warp Drive", "RØK1N", "Lichtstreifen rasen aus der Mitte nach außen", 1, 2),
        new("telemetry", "Telemetrie", "Telemetry Sync", "Messwert als Farbverlauf oder Balken", 0, 0, Speed: false),
        new("paint", "Einzelne LEDs", "Editor", "Selbst gemalte Farben je Taste/LED", 0, 0, Speed: false),
        new("alert", "Warnungen", "System", "Sanftes Pulsieren bei aktiven Warnungen", 1, 1, Speed: false),
    ];

    /// <summary>Ein LED-Punkt im Raum.</summary>
    public readonly record struct Point(double X, double Y, double U, double V, int Index, string Device, string DeviceKind);

    public sealed class Ctx
    {
        public double T;
        public double CaseX = 230, CaseY = 40;
        public SystemSnapshot? Snapshot;
        public bool Stale;
        public Func<AmbientLayer, double?> Telemetry = _ => null;
    }

    private static Rgb Pal(IReadOnlyList<Rgb> p, double t)
    {
        if (p.Count == 0) return Rgb.Black;
        if (p.Count == 1) return p[0];
        t = ((t % 1) + 1) % 1 * p.Count;
        var i = (int)Math.Floor(t); var f = t - i;
        return Rgb.Lerp(p[i % p.Count], p[(i + 1) % p.Count], f * f * (3 - 2 * f));
    }
    private static double Hash(double a, double b) { var s = Math.Sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.Floor(s); }
    private static double Along(Point p, double dirDeg) { var r = dirDeg * Math.PI / 180; return (p.X * Math.Cos(r) + p.Y * Math.Sin(r)) / DeskW; }

    /// <summary>Farbe und Deckung (0..1) eines Effekts an einem Punkt.</summary>
    public static (Rgb c, double a) Eval(AmbientLayer l, IReadOnlyList<Rgb> pal, Point p, Ctx x)
    {
        var t = x.T * Math.Clamp(l.Speed, 0.05, 4);
        var size = Math.Clamp(l.Size, 0.1, 5);
        Rgb C0 = pal.Count > 0 ? pal[0] : new Rgb(0, 229, 255);
        switch (l.Effect)
        {
            case "static": return (C0, 1);
            case "breathing": { var b = 0.5 - 0.5 * Math.Cos(t * Math.PI * 2 / 4); return (C0.Scale(0.12 + 0.88 * b), 1); }
            case "spectrum": return (Rgb.Hsv(t * 25, 1, 1), 1);
            case "rainbow": return (Rgb.Hsv(Along(p, l.Direction) * 360 / size - t * 45, 1, 1), 1);
            case "gradient": return (Pal(pal, Along(p, l.Direction) / size + t * 0.02), 1);
            case "wave": return (Pal(pal, Along(p, l.Direction) / size - t * 0.12), 1);
            case "pulse":
            {
                var d = Math.Sqrt(Math.Pow(p.X - DeskW / 2, 2) + Math.Pow(p.Y - DeskH / 2, 2)) / DeskW;
                var ring = (d / (0.35 * size) - t * 0.5) % 1; ring = ring < 0 ? ring + 1 : ring;
                var v = Math.Pow(Math.Max(0, Math.Cos((ring - 0.5) * Math.PI)), 6);
                return (Pal(pal, Math.Floor(t * 0.5 - d / (0.35 * size))  / Math.Max(1, pal.Count)).Scale(1), v);
            }
            case "comet":
            {
                var pos = (t * 0.18) % 1.4 - 0.2; var a = Along(p, l.Direction) - pos;
                var len = 0.18 * size;
                var v = a > 0 ? Math.Max(0, 1 - a * 30) : Math.Max(0, 1 + a / len);
                return (a > 0 ? C0 : Rgb.Lerp(pal.Count > 1 ? pal[1] : C0, C0, 1 + a / len), Math.Clamp(v, 0, 1));
            }
            case "scanner":
            {
                var ph = (t * 0.15) % 2; var pos = ph < 1 ? ph : 2 - ph; pos = pos * 1.1 - 0.05;
                var d = Math.Abs(Along(p, l.Direction) - pos) / (0.08 * size);
                return (C0, Math.Clamp(1 - d, 0, 1));
            }
            case "twinkle":
            {
                var h = Hash(p.Index + p.Device.Length * 17, p.Device.GetHashCode() % 1000);
                var ph = t * 0.35 + h * 10; var f = ph - Math.Floor(ph);
                var v = f < 0.3 ? Math.Sin(f / 0.3 * Math.PI) : 0;
                return (Pal(pal, h), v * v);
            }
            case "reactor":
            {
                var d = Math.Sqrt(Math.Pow(p.X - x.CaseX, 2) + Math.Pow(p.Y - x.CaseY, 2)) / DeskW;
                var wave = 0.5 + 0.5 * Math.Sin((d / (0.25 * size) - t * 0.9) * Math.PI * 2);
                var core = Math.Exp(-d * 3);
                return (Rgb.Lerp(pal.Count > 1 ? pal[1] : C0, C0, core), Math.Clamp(0.25 + 0.75 * wave * (0.4 + 0.6 * core), 0, 1));
            }
            case "plasma":
            {
                var u = p.X / DeskW / size * 6; var v = p.Y / DeskH / size * 3;
                var s = Math.Sin(u + t * 0.6) + Math.Sin(v * 1.3 - t * 0.4) + Math.Sin((u + v) * 0.7 + t * 0.3) + Math.Sin(Math.Sqrt(u * u + v * v) * 1.2 - t * 0.5);
                return (Pal(pal, s / 8 + 0.5), 1);
            }
            case "aurora":
            {
                var u = p.X / DeskW / size;
                var band = Math.Sin(u * 7 + t * 0.35) * 0.5 + Math.Sin(u * 13 - t * 0.22) * 0.25;
                var yv = p.Y / DeskH;
                var a = Math.Clamp(0.55 + 0.45 * Math.Sin((yv + band) * 5 - t * 0.3), 0, 1);
                return (Pal(pal, u * 0.6 + band * 0.3 + t * 0.03), 0.25 + 0.75 * a);
            }
            case "stars":
            {
                var gx = Math.Floor((p.X + t * 6) / 12); var gy = Math.Floor(p.Y / 12);
                var h = Hash(gx, gy); var tw = 0.5 + 0.5 * Math.Sin(t * 0.8 + h * 20);
                var near = Math.Abs(((p.X + t * 6) % 12 + 12) % 12 - 12 * h) < 3 ? 1 : 0;
                return (C0, h > 0.6 ? near * tw : 0);
            }
            case "matrix":
            {
                var col = Math.Floor(p.X / 2.2); var h = Hash(col, 3.3);
                var head = ((t * (0.25 + h * 0.35) + h) % 1.3) * DeskH - 10;
                var d = head - p.Y;
                return (C0, d < 0 ? 0 : Math.Max(0, 1 - d / 25));
            }
            case "grid":
            {
                var s2 = 14 * size;
                var gx = Math.Abs(((p.X + t * 8) % s2 + s2) % s2 - s2 / 2) / (s2 / 2);
                var gy = Math.Abs(((p.Y + t * 4) % s2 + s2) % s2 - s2 / 2) / (s2 / 2);
                var v = Math.Pow(Math.Max(gx, gy), 8);
                return (Rgb.Lerp(C0, pal.Count > 1 ? pal[1] : C0, gy), v);
            }
            case "frost":
            {
                var n = 0.5 + 0.5 * Math.Sin(p.X * 0.08 + t * 0.4) * Math.Sin(p.Y * 0.11 - t * 0.27);
                return (Rgb.Lerp(pal.Count > 0 ? pal[0] : new Rgb(180, 240, 255), pal.Count > 1 ? pal[1] : new Rgb(255, 255, 255), n), 1);
            }
            case "golden": { var b = 0.5 - 0.5 * Math.Cos(t * Math.PI * 2 / 5); return (C0.Scale(0.35 + 0.65 * b), 1); }
            case "warp":
            {
                var dx = p.X - DeskW / 2; var dy = (p.Y - DeskH / 2) * 2.2; var d = Math.Sqrt(dx * dx + dy * dy) / DeskW;
                var ang = Math.Atan2(dy, dx); var lane = Hash(Math.Floor(ang * 12), 7.1);
                var f = ((d * 3 - t * (0.4 + lane * 0.5)) % 1 + 1) % 1;
                return (Rgb.Lerp(C0, pal.Count > 1 ? pal[1] : new Rgb(255, 255, 255), f), f > 0.85 ? (f - 0.85) / 0.15 * Math.Min(1, d * 4) : 0);
            }
            case "telemetry":
            {
                var v = x.Telemetry(l);
                if (v is null || l.Stops is not { Count: > 0 } st) return (Rgb.Black, 0); // fehlender/veralteter Wert → keine Aussage
                var stops = st.OrderBy(s => s.Value).ToList();
                var col = Grad(stops, v.Value);
                if (l.Display == "bar")
                {
                    var f = (v.Value - stops[0].Value) / Math.Max(1e-6, stops[^1].Value - stops[0].Value);
                    return p.U <= Math.Clamp(f, 0, 1) ? (col, 1) : (Rgb.Black, 0.85);
                }
                return (col, 1);
            }
            case "paint":
            {
                if (l.Paint is { } pm && pm.TryGetValue(p.Device, out var leds) && leds.TryGetValue(p.Index, out var hex)) return (Rgb.FromHex(hex), 1);
                return (Rgb.Black, 0);
            }
            case "alert":
            {
                var crit = x.Snapshot?.Alerts.Any(a => a.Severity == Models.AlertSeverity.Critical) == true;
                var warn = crit || x.Snapshot?.Alerts.Any(a => a.Severity == Models.AlertSeverity.Warning) == true;
                if (!warn) return (Rgb.Black, 0);
                var b = 0.5 - 0.5 * Math.Cos(x.T * Math.PI * 2 / (crit ? 1.6 : 2.6));
                return (crit ? (pal.Count > 0 ? pal[0] : new Rgb(255, 30, 60)) : new Rgb(255, 150, 20), b * (crit ? 0.7 : 0.3));
            }
        }
        return (Rgb.Black, 0);
    }

    public static Rgb Grad(IReadOnlyList<GradStop> stops, double v)
    {
        if (v <= stops[0].Value) return Rgb.FromHex(stops[0].Color);
        for (int i = 1; i < stops.Count; i++)
            if (v <= stops[i].Value) return Rgb.Lerp(Rgb.FromHex(stops[i - 1].Color), Rgb.FromHex(stops[i].Color), (v - stops[i - 1].Value) / Math.Max(1e-6, stops[i].Value - stops[i - 1].Value));
        return Rgb.FromHex(stops[^1].Color);
    }

    public static Rgb Blend(Rgb b, Rgb c, double a, string mode)
    {
        a = Math.Clamp(a, 0, 1);
        if (a <= 0) return b;
        Rgb m = mode switch
        {
            "add" => new((byte)Math.Min(255, b.R + c.R), (byte)Math.Min(255, b.G + c.G), (byte)Math.Min(255, b.B + c.B)),
            "multiply" => new((byte)(b.R * c.R / 255), (byte)(b.G * c.G / 255), (byte)(b.B * c.B / 255)),
            "screen" => new((byte)(255 - (255 - b.R) * (255 - c.R) / 255), (byte)(255 - (255 - b.G) * (255 - c.G) / 255), (byte)(255 - (255 - b.B) * (255 - c.B) / 255)),
            "max" => new(Math.Max(b.R, c.R), Math.Max(b.G, c.G), Math.Max(b.B, c.B)),
            _ => c,
        };
        return Rgb.Lerp(b, m, a);
    }

    /// <summary>Verfügbare Messwerte für Telemetry Sync. Liefert null, wenn der Wert fehlt.</summary>
    public static readonly (string key, string label, string unit, double min, double max)[] Metrics =
    [
        ("cpu.temp", "CPU-Temperatur", "°C", 30, 90), ("gpu.temp", "GPU-Temperatur", "°C", 30, 85), ("gpu.hotspot", "GPU-Hotspot", "°C", 30, 100),
        ("gpu.memtemp", "VRAM-Temperatur", "°C", 30, 100), ("ram.temp", "RAM-Temperatur", "°C", 25, 60), ("ssd.temp", "SSD-Temperatur", "°C", 25, 75),
        ("cpu.load", "CPU-Auslastung", "%", 0, 100), ("gpu.load", "GPU-Auslastung", "%", 0, 100), ("ram.load", "RAM-Auslastung", "%", 0, 100),
        ("vram.load", "VRAM-Auslastung", "%", 0, 100), ("ssd.activity", "SSD-Aktivität", "%", 0, 100), ("net.down", "Netzwerk Download", "Mbit/s", 0, 500),
        ("net.up", "Netzwerk Upload", "Mbit/s", 0, 100), ("cpu.power", "CPU-Leistung", "W", 0, 150), ("gpu.power", "GPU-Leistung", "W", 0, 250),
        ("fps", "FPS", "fps", 0, 240), ("fps.low1", "1 % Low", "fps", 0, 240), ("frametime", "Frametime", "ms", 0, 33), ("fan.cpu", "CPU-Lüfter", "U/min", 0, 2500),
        ("health", "Health-Score", "", 0, 100), ("session.min", "Gaming-Session", "min", 0, 240),
    ];

    public static double? Metric(string key, SystemSnapshot? s, DateTimeOffset now)
    {
        if (s is null) return null;
        var g = s.Gpus.FirstOrDefault();
        double? v = key switch
        {
            "cpu.temp" => s.Cpu?.PackageTemp, "gpu.temp" => g?.Temp, "gpu.hotspot" => g?.HotspotTemp, "gpu.memtemp" => g?.MemoryTemp,
            "ram.temp" => s.Memory?.Temp, "ssd.temp" => s.Storage.Select(d => d.Temp).Where(d => d.HasValue).DefaultIfEmpty().Max(),
            "cpu.load" => s.Cpu?.Load, "gpu.load" => g?.Load, "ram.load" => s.Memory?.Load, "vram.load" => g?.MemoryLoad,
            "ssd.activity" => s.Storage.Select(d => d.Activity).Where(d => d.HasValue).DefaultIfEmpty().Max(),
            "net.down" => s.Network?.DownBps * 8 / 1e6, "net.up" => s.Network?.UpBps * 8 / 1e6,
            "cpu.power" => s.Cpu?.Power, "gpu.power" => g?.Power,
            "fps" => s.Frames?.Fps, "fps.low1" => s.Frames?.Low1, "frametime" => s.Frames?.FrameTimeMs,
            "fan.cpu" => s.Board?.Fans.FirstOrDefault(f => f.Name.Contains("CPU", StringComparison.OrdinalIgnoreCase))?.Rpm,
            "health" => s.Health?.Score, "session.min" => s.ActiveSession is { } a ? a.DurationSeconds / 60 : null,
            _ => null,
        };
        return v is double d && double.IsFinite(d) ? d : null;
    }
}
