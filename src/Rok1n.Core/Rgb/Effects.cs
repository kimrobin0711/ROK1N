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
        new("off", "Aus", "Klassisch", "LEDs bleiben dunkel – guter Startpunkt für eigene Effekte", 0, 0, Speed: false),
        new("static", "Static", "Klassisch", "Eine feste Farbe", 1, 1, Speed: false),
        new("breathing", "Breathing", "Klassisch", "Sanftes Ein- und Ausblenden – bei mehreren Farben wechselt sie in jeder dunklen Phase", 1, 6),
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
        new("react-glow", "Tastenleuchten", "Tasten-Reaktion", "Gedrückte Taste leuchtet auf und klingt nach (Effektgröße = Nachleuchtdauer)", 1, 2, Size: true),
        new("react-neighbors", "Nachbartasten", "Tasten-Reaktion", "Gedrückte Taste und ihre Nachbarn leuchten", 1, 2, Size: true),
        new("react-ripple", "Lichtwelle", "Tasten-Reaktion", "Kreisförmige Welle vom Tastendruck aus – läuft über alle Geräte", 1, 2, Size: true),
        new("react-explode", "Explosion", "Tasten-Reaktion", "Lichtausbreitung, die schnell verblasst", 1, 2, Size: true),
        new("react-wave", "Querwelle", "Tasten-Reaktion", "Senkrechte Lichtbahn läuft vom Tastendruck nach links und rechts", 1, 2, Size: true),
        new("react-heat", "Heatmap", "Tasten-Reaktion", "Häufig gedrückte Tasten werden wärmer (klingt langsam ab, nur im Arbeitsspeicher)", 2, 4),
        new("fan-ring", "Rotierender Farbring", "Lüfter", "Farbverlauf dreht sich um jeden Lüfterring", 1, 5),
        new("fan-helix", "Doppelhelix", "Lüfter", "Zwei gegenläufige Lichtpunkte je Lüfter", 1, 2),
        new("fan-radar", "Radar", "Lüfter", "Lichtstrahl mit Nachleuchten kreist", 1, 1),
        new("fan-turbine", "Turbine", "Lüfter", "Mehrere Lichtsegmente rotieren wie Rotorblätter", 1, 2),
        new("fan-orbit", "Orbit", "Lüfter", "Ein Lichtpunkt umkreist alle Lüfter nacheinander", 1, 2),
        new("fan-counter", "Gegenläufig", "Lüfter", "Benachbarte Lüfter drehen in entgegengesetzte Richtungen", 1, 3),
        new("fan-cascade", "Kaskade", "Lüfter", "Lüfter leuchten zeitversetzt nacheinander auf", 1, 3),
        new("fan-reactor", "Reaktor", "Lüfter", "Pulsierender Ring mit Energiestoß von Lüfter zu Lüfter", 1, 2),
        new("audio-spectrum", "Equalizer", "Audio", "Frequenzbänder als Balken – tiefe Töne links, hohe rechts", 2, 4),
        new("audio-pulse", "Beat-Puls", "Audio", "Helligkeit folgt der Lautstärke, sanftes Aufleuchten im Takt", 1, 3),
        new("audio-bands", "Klangband", "Audio", "Jede LED bekommt ihr eigenes Frequenzband – Bässe unten, Höhen oben in der Mitte", 2, 4),
        new("audio-vu", "Pegelanzeige", "Audio", "Die Lautstärke füllt die LEDs von unten nach oben, wie ein Aussteuerungsmesser", 2, 3),
        new("spatial-sweep", "Raumwelle", "Raum", "Eine weiche Lichtwelle wandert über den ganzen Arbeitsplatz – hinter dem Monitor links beginnend, über Tastatur und Mauspad bis ins Gehäuse", 1, 3, Size: true),
        new("audio-ripple", "Bass-Welle", "Audio", "Jeder Bass-Schlag schickt eine Welle aus dem Gehäuse über den Tisch", 1, 2, Size: true),
        new("screen-ambient", "Bildschirmränder", "Bildschirm", "Jede LED übernimmt die Farbe des Bildschirmbereichs über ihr", 0, 0, Speed: false),
        new("screen-average", "Bildschirm-Stimmung", "Bildschirm", "Alle LEDs in der vorherrschenden Farbe des Bildes", 0, 0, Speed: false),
        new("telemetry", "Telemetrie", "Telemetry Sync", "Messwert als Farbverlauf oder Balken", 0, 0, Speed: false),
        new("sequence", "Lauflicht (Reihenfolge)", "Editor", "Tasten leuchten in einer selbst festgelegten Reihenfolge nacheinander auf (Effektgröße = Schweiflänge)", 1, 2, Size: true),
        new("paint", "Einzelne LEDs", "Editor", "Selbst gemalte Farben je Taste/LED", 0, 0, Speed: false),
        new("alert", "Warnungen", "System", "Sanftes Pulsieren bei aktiven Warnungen", 1, 1, Speed: false),
        new("motion-shockwave", "Shockwave", "Motion", "Aufladen im Gehäuse, Energiewelle über den ganzen Arbeitsplatz, Nachleuchten, Echo", 2, 3, Size: true),
        new("motion-thunderstorm", "Thunderstorm", "Motion", "Wolken, weiche Entladungen mit Nachimpulsen, Energiewellen und ruhige Phasen", 2, 3, Size: true),
        new("motion-hyperspace", "Hyperspace", "Motion", "Aufbau, Beschleunigung, Höhepunkt, Rückkehr, Ruhe", 2, 3),
        new("motion-molten", "Molten Core", "Motion", "Glutströme mit Ausbrüchen aus dem Gehäuse, die abkühlen", 3, 3, Size: true),
        new("motion-sentience", "Sentience", "Motion", "Herzschlag nach Systemlast, Tastendrücke als Wellen, ruhiger bei Inaktivität", 2, 3),
        new("motion-collision", "Collision", "Motion", "Zwei Wellen treffen sich, Mischfarbe und Energieimpulse", 2, 2),
        new("motion-eclipse", "Eclipse", "Motion", "Wandernde Verdunkelung mit Lichtsaum", 2, 3, Size: true),
        new("motion-glitch", "System Glitch", "Motion", "Segmentierte Farbverschiebungen, Zustände halten mindestens 200 ms", 2, 3),
        new("motion-bioluminescence", "Bioluminescence", "Motion", "Wandernde Lichtpartikel, die Gruppen bilden", 2, 3, Size: true),
        new("motion-midas", "Midas Touch", "Motion", "Goldene Impulse von jedem Tastendruck", 1, 2, Size: true),
        new("motion-scanner", "System Scanner", "Motion", "Scan-Strahl mit Nachleuchten, Zonen reagieren an ihrer Position", 2, 3, Size: true),
        new("motion-gravity", "Gravity Well", "Motion", "Zusammenziehen zu einem wandernden Mittelpunkt, Ausbreiten", 2, 3, Size: true),
        new("choreo", "Choreografie", "Motion", "Eigene Lichtchoreografie aus mehreren Phasen mit Überblendungen (Motion Director)", 0, 0, Speed: false),
    ];

    /// <summary>Ein LED-Punkt im Raum.</summary>
    /// <param name="Sx">Bildschirmposition (0…1) für Screen Sync, z. B. bei Streifen hinter dem Monitor – sonst NaN.</param>
    public readonly record struct Point(double X, double Y, double U, double V, int Index, string Device, string DeviceKind, int Fan = -1, int Fans = 0, double Ring = double.NaN, double Sx = double.NaN, double Sy = double.NaN, double Chain = double.NaN, string Edge = "", double Sx2 = double.NaN, double Sy2 = double.NaN, int StripIdx = -1);
    /// <summary>Tastendruck mit Position auf dem Schreibtisch.</summary>
    public readonly record struct KeyHit(double X, double Y, string Device, int Led, double T);

    public sealed class Ctx
    {
        public double T;
        public double CaseX = 230, CaseY = 40;
        public SystemSnapshot? Snapshot;
        public bool Stale;
        public Func<AmbientLayer, double?> Telemetry = _ => null;
        public KeyHit[] Hits = [];
        /// <summary>Heatmap: "Gerät|LED" → 0..1</summary>
        public Dictionary<string, double> Heat = [];
        /// <summary>Mittlere Gehäuselüfter-Drehzahl (für drehzahlgekoppelte Lichtgeschwindigkeit), null = unbekannt.</summary>
        public double? CaseRpm;
        /// <summary>Audio Reactor – null, wenn aus oder veraltet (dann bleibt die Ebene durchsichtig).</summary>
        public AudioFrame? Audio;
        /// <summary>Screen Sync – null, wenn aus oder veraltet.</summary>
        public ScreenFrame? Screen;
        public Rgb ScreenAvg;
        /// <summary>Screen-Sync-Einstellungen der LED-Leisten (Point.StripIdx)</summary>
        public List<StripConfig> StripScreens = [];
        public double ScreenSat = 1.25;
        /// <summary>Mitte des Monitors auf dem Schreibtisch (cm).</summary>
        public double MonX = DeskW / 2;
        /// <summary>Reduzierte Bewegung (Einstellung).</summary>
        public bool ReducedMotion;
        /// <summary>Kürzlich ausgelöste reaktive Ereignisse.</summary>
        public IReadOnlyList<MotionEvent> Events = [];
        /// <summary>Zeitpunkt des letzten Auslösens je Ereignisart (für Choreografie-Auslöser).</summary>
        public Func<string, double?> LastEvent = _ => null;
    }

    /// <summary>Lage einer LED für Audio-Effekte: 0 unten … 1 oben (Mitte). Streifen am Monitor laufen an den Seiten hoch und treffen sich oben,
    /// Lüfterringe von unten nach oben, sonstige LED-Ketten von Anfang bis Ende der Zone.</summary>
    /// <summary>Screen Sync für eine Leisten-LED: Fenster an der zugehörigen Bildkante (Tiefe, Breite), Schwarzfilter, Kantenwahl, Sättigung.</summary>
    public static Rgb StripScreen(ScreenFrame sc, Point p, StripConfig c)
    {
        var both = !double.IsNaN(p.Sx2);
        bool useA = true, useB = both;
        if (both && c.ScreenEdge is "top" or "bottom")
        {   // bei oben/unten gespiegelten Leisten nur die gewünschte Bildkante
            var aTop = p.Sy < 0.5; useA = (c.ScreenEdge == "top") == aTop; useB = !useA;
        }
        double r = 0, g = 0, b = 0; int n = 0;
        void Add(double sx, double sy) { var v = Window(sc, sx, sy, c); r += v.R; g += v.G; b += v.B; n++; }
        if (useA) Add(p.Sx, p.Sy);
        if (useB) Add(p.Sx2, double.IsNaN(p.Sy2) ? p.Sy : p.Sy2);
        if (n == 0) return Rgb.Black;
        return Saturate(new Rgb((byte)(r / n), (byte)(g / n), (byte)(b / n)), Math.Clamp(c.ScreenSaturation, 0.5, 2));
    }

    private static Rgb Window(ScreenFrame sc, double sx, double sy, StripConfig c)
    {
        sx = Math.Clamp(sx, 0, 1); sy = Math.Clamp(sy, 0, 1);
        // nächste Bildkante bestimmt die Richtung nach innen; Zeilen/Spalten werden vom Rand aus gezählt
        var dl = sx; var dr = 1 - sx; var dt = sy; var db = 1 - sy; var m = Math.Min(Math.Min(dl, dr), Math.Min(dt, db));
        var horiz = m == dt || m == db; bool fromStart = horiz ? m == dt : m == dl;
        int lines = horiz ? sc.H : sc.W, along = horiz ? sc.W : sc.H;
        var spread = Math.Clamp(c.ScreenSpread, 0, 0.15) * (horiz ? 1 : (double)sc.W / Math.Max(1, sc.H));
        var u = horiz ? sx : sy;
        int a0 = Math.Clamp((int)Math.Floor((u - spread) * along), 0, along - 1), a1 = Math.Clamp((int)Math.Ceiling((u + spread) * along), a0 + 1, along);
        int depth = Math.Max(1, (int)Math.Round(Math.Clamp(c.ScreenDepth, 0.02, 0.35) * lines));
        var black = Math.Clamp(c.BlackFilter, 0, 0.3) * 255;
        (double r, double g, double b) Line(int k)
        {
            var li = fromStart ? k : lines - 1 - k; double r = 0, g = 0, b = 0; int n = 0;
            for (int q = a0; q < a1; q++) { var o = ((horiz ? li * sc.W + q : q * sc.W + li)) * 3; r += sc.Rgb[o]; g += sc.Rgb[o + 1]; b += sc.Rgb[o + 2]; n++; }
            return n == 0 ? (0, 0, 0) : (r / n, g / n, b / n);
        }
        // Schwarzfilter: dunkle Randzeilen (Balken) überspringen, höchstens bis zur Bildmitte
        int start = 0;
        if (black > 0)
        {
            while (start < lines / 2) { var (r0, g0, b0) = Line(start); if (Math.Max(r0, Math.Max(g0, b0)) >= black) break; start++; }
            if (start >= lines / 2) return Rgb.Black;
        }
        double R = 0, G = 0, B = 0; int cnt = 0;
        for (int k = start; k < Math.Min(lines, start + depth); k++) { var (r1, g1, b1) = Line(k); R += r1; G += g1; B += b1; cnt++; }
        return cnt == 0 ? Rgb.Black : new Rgb((byte)(R / cnt), (byte)(G / cnt), (byte)(B / cnt));
    }

    public static double AudioPos(Point p)
    {
        if (p.Edge is "left" or "right") return 0.5 * (1 - Math.Clamp(p.V, 0, 1));
        if (p.Edge == "top") return 0.5 + (0.5 - Math.Abs(Math.Clamp(p.U, 0, 1) - 0.5));
        if (p.Edge == "bottom") return 0.0;
        if (!double.IsNaN(p.Ring)) return Math.Abs(p.Ring - 0.5) * 2;
        if (!double.IsNaN(p.Chain)) return Math.Clamp(p.Chain, 0, 1);
        return double.IsNaN(p.V) ? 0.5 : Math.Clamp(1 - p.V, 0, 1);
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
    /// <summary>Effekt plus Grundlicht der Ebene (falls eingestellt).</summary>
    public static (Rgb c, double a) EvalWithBase(AmbientLayer l, IReadOnlyList<Rgb> pal, Point p, Ctx x)
    {
        var r = Eval(l, pal, p, x);
        if (l.Base <= 0) return r;
        var bc = (l.BaseColor is { } h ? Rgb.FromHex(h) : pal.Count > 0 ? pal[0] : new Rgb(0, 229, 255)).Scale(Math.Clamp(l.Base, 0, 0.6));
        var c = r.c.Scale(Math.Clamp(r.a, 0, 1));
        return (new Rgb(Math.Max(c.R, bc.R), Math.Max(c.G, bc.G), Math.Max(c.B, bc.B)), 1);
    }

    public static (Rgb c, double a) Eval(AmbientLayer l, IReadOnlyList<Rgb> pal, Point p, Ctx x)
    {
        if (Motion.Is(l.Effect)) return Motion.Eval(l, pal, p, x);
        var t = x.T * Math.Clamp(l.Speed, 0.05, 4);
        var size = Math.Clamp(l.Size, 0.1, 5);
        Rgb C0 = pal.Count > 0 ? pal[0] : new Rgb(0, 229, 255);
        switch (l.Effect)
        {
            case "off": return (Rgb.Black, 1);
            case "static": return (C0, 1);
            case "breathing": { var b = 0.5 - 0.5 * Math.Cos(t * Math.PI * 2 / 4); var n = Math.Max(1, pal.Count); var c = n == 1 ? C0 : pal[(int)Math.Floor(t / 4) % n]; return (c.Scale(0.12 + 0.88 * b), 1); }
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
            // ---------------- Tasten-Reaktion ----------------
            case "react-glow" or "react-neighbors":
            {
                var dur = 0.4 + 1.6 * size; double best = 0;
                foreach (var h in x.Hits)
                {
                    var age = x.T - h.T; if (age < 0 || age > dur) continue;
                    var hit = l.Effect == "react-glow" ? h.Device == p.Device && h.Led == p.Index
                        : Math.Sqrt(Math.Pow(h.X - p.X, 2) + Math.Pow(h.Y - p.Y, 2)) < 3.2;
                    if (hit) best = Math.Max(best, Math.Pow(1 - age / dur, 1.5));
                }
                return (Rgb.Lerp(pal.Count > 1 ? pal[1] : C0, C0, best), best);
            }
            case "react-ripple" or "react-explode":
            {
                double best = 0; var life = 1.2 * size;
                foreach (var h in x.Hits)
                {
                    var age = x.T - h.T; if (age < 0 || age > life) continue;
                    var d = Math.Sqrt(Math.Pow(h.X - p.X, 2) + Math.Pow(h.Y - p.Y, 2));
                    var r = age * 45 * Math.Clamp(l.Speed, 0.2, 3);
                    var fade = 1 - age / life;
                    var v = l.Effect == "react-ripple" ? Math.Exp(-Math.Pow((d - r) / 3.5, 2)) * fade : (d < r ? fade * fade : 0);
                    best = Math.Max(best, v);
                }
                return (Rgb.Lerp(pal.Count > 1 ? pal[1] : C0, C0, best), Math.Clamp(best, 0, 1));
            }
            case "react-wave":
            {
                double best = 0; var life = 1.0 * size;
                foreach (var h in x.Hits)
                {
                    var age = x.T - h.T; if (age < 0 || age > life) continue;
                    var r = age * 60 * Math.Clamp(l.Speed, 0.2, 3);
                    var v = Math.Exp(-Math.Pow((Math.Abs(p.X - h.X) - r) / 3, 2)) * (1 - age / life);
                    best = Math.Max(best, v);
                }
                return (C0, Math.Clamp(best, 0, 1));
            }
            case "react-heat":
            {
                var v = x.Heat.GetValueOrDefault(p.Device + "|" + p.Index);
                if (v <= 0) return (Rgb.Black, 0);
                return (Pal(pal, Math.Min(0.999, v) * (pal.Count - 1) / Math.Max(1, pal.Count)), Math.Clamp(0.35 + v, 0, 1));
            }
            // ---------------- Lüfter (Ring-Koordinaten; ohne Lüfter-Zuordnung entlang der Zone) ----------------
            case "fan-ring" or "fan-helix" or "fan-radar" or "fan-turbine" or "fan-orbit" or "fan-counter" or "fan-cascade" or "fan-reactor":
            {
                var ring = double.IsNaN(p.Ring) ? p.U : p.Ring;
                var fan = Math.Max(0, p.Fan); var fans = Math.Max(1, p.Fans);
                var spd = l.Speed * (x.CaseRpm is { } rpm && l.RpmSync ? Math.Clamp(rpm / 1200, 0.3, 2.5) : 1);
                var tt = x.T * Math.Clamp(spd, 0.05, 6);
                static double Dist(double a, double b) { var d = Math.Abs(a - b) % 1; return Math.Min(d, 1 - d); }
                switch (l.Effect)
                {
                    case "fan-ring": return (Pal(pal, ring - tt * 0.3), 1);
                    case "fan-helix":
                    {
                        var a = Math.Exp(-Math.Pow(Dist(ring, tt * 0.4 % 1) / 0.07, 2)); var b = Math.Exp(-Math.Pow(Dist(ring, (1 - tt * 0.4 % 1) % 1) / 0.07, 2));
                        return (a >= b ? C0 : pal.Count > 1 ? pal[1] : C0, Math.Max(a, b));
                    }
                    case "fan-radar":
                    {
                        var head = tt * 0.35 % 1; var behind = (head - ring + 1) % 1;
                        return (C0, behind < 0.6 ? Math.Pow(1 - behind / 0.6, 2) : 0);
                    }
                    case "fan-turbine":
                    {
                        var v = 0.5 + 0.5 * Math.Cos((ring - tt * 0.6) * Math.PI * 2 * 3);
                        return (Rgb.Lerp(pal.Count > 1 ? pal[1] : Rgb.Black, C0, v), Math.Pow(v, 2));
                    }
                    case "fan-orbit":
                    {
                        var pos = tt * 0.25 % fans; var cur = (int)Math.Floor(pos); var ph = pos - cur;
                        var v = fan == cur ? Math.Exp(-Math.Pow(Dist(ring, ph) / 0.08, 2)) : 0;
                        return (C0, v);
                    }
                    case "fan-counter":
                    {
                        var dir = fan % 2 == 0 ? 1 : -1;
                        return (Pal(pal, ring * 1 + dir * tt * 0.3), 1);
                    }
                    case "fan-cascade":
                    {
                        var ph = (tt * 0.35 - (double)fan / fans) % 1; ph = ph < 0 ? ph + 1 : ph;
                        var v = ph < 0.5 ? Math.Sin(ph / 0.5 * Math.PI) : 0;
                        return (Pal(pal, (double)fan / fans), 0.08 + 0.92 * v);
                    }
                    case "fan-reactor":
                    {
                        var pulse = 0.55 + 0.45 * Math.Sin(tt * Math.PI * 2 * 0.4);
                        var pos = tt * 0.5 % fans; var surge = Math.Exp(-Math.Pow((fan - pos) / 0.35, 2));
                        return (Rgb.Lerp(C0, pal.Count > 1 ? pal[1] : new Rgb(255, 255, 255), surge), Math.Clamp(pulse * 0.7 + surge * 0.6, 0, 1));
                    }
                }
                return (Rgb.Black, 0);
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
            case "sequence":
            {
                if (l.Sequence is not { Count: > 0 } seq) return (Rgb.Black, 0);
                var k = seq.IndexOf(p.Index);
                if (k < 0) return (Rgb.Black, 0);
                var n = seq.Count; var tail = Math.Max(1, size * 2); var gap = Math.Max(1, tail);
                var pos = (t * 4) % (n + gap);
                var dd = pos - k;
                if (dd < 0 || dd >= tail) return (Rgb.Black, 0);
                var f = dd / tail;
                return (pal.Count > 1 ? Rgb.Lerp(pal[0], pal[1], f) : C0, Math.Clamp(1 - f, 0, 1));
            }
            case "paint":
            {
                if (l.Paint is { } pm && pm.TryGetValue(p.Device, out var leds) && leds.TryGetValue(p.Index, out var hex)) return (Rgb.FromHex(hex), 1);
                return (Rgb.Black, 0);
            }
            case "audio-spectrum":
            {
                if (x.Audio is not { } au) return (Rgb.Black, 0);
                var b = Math.Clamp((int)(p.U * AudioAnalyzer.Bands), 0, AudioAnalyzer.Bands - 1);
                var e = au.Bands[b];
                var hgt = double.IsNaN(p.V) ? 0.5 : 1 - p.V;
                if (hgt > e + 0.04) return (Rgb.Black, 0.9);
                if (pal.Count < 2) return (C0, 1);
                var tt = Math.Clamp(hgt, 0, 1) * (pal.Count - 1); var ii = Math.Min(pal.Count - 2, (int)tt);
                return (Rgb.Lerp(pal[ii], pal[ii + 1], tt - ii), 1);
            }
            case "spatial-sweep":
            {
                // gemeinsame Effektzeit, eine Welle über die Tischbreite (Gerätelage aus der Anordnung, LED-Leisten an ihrer Lage am Monitor)
                var px = Math.Clamp(p.X / DeskW, -0.2, 1.2); const double period = 7.0;
                var front = (t % period) / period * 1.5 - 0.25; var w = 0.10 * size;
                var a = Math.Exp(-Math.Pow((px - front) / w, 2));
                return (Pal(pal, Math.Clamp(px, 0, 1)), Math.Clamp(a, 0, 1));
            }
            case "audio-bands":
            case "audio-vu":
            {
                if (x.Audio is not { } au) return (Rgb.Black, 0);
                var h = AudioPos(p);   // 0 = unten (Bass) … 1 = oben Mitte (Höhen)
                if (l.Effect == "audio-bands")
                {
                    var fb = h * (AudioAnalyzer.Bands - 1); var b0 = Math.Min(AudioAnalyzer.Bands - 2, (int)fb);
                    var e = au.Bands[b0] + (au.Bands[b0 + 1] - au.Bands[b0]) * (fb - b0);
                    return (Pal(pal, h), Math.Clamp((e - 0.05) / 0.55, 0, 1));
                }
                var lv = Math.Clamp(au.Level * 1.25, 0, 1);
                if (h > lv) return (Rgb.Black, 0.85);
                return (Pal(pal, h), Math.Clamp(1 - (lv - h) * 0.6, 0.35, 1));
            }
            case "audio-pulse":
            {
                if (x.Audio is not { } au) return (Rgb.Black, 0);
                var since = (au.At - au.LastBeat).TotalSeconds;
                var flash = since is >= 0 and < 2 ? Math.Exp(-since * 4) : 0;   // klingt in ~0,4 s ab – kein Stroboskop
                var col = Pal(pal, (au.LastBeat.ToUnixTimeMilliseconds() / 500.0) % Math.Max(1, pal.Count) / Math.Max(1, pal.Count));
                return (col, Math.Clamp(0.12 + au.Level * 0.7 + flash * 0.35, 0, 1));
            }
            case "audio-ripple":
            {
                if (x.Audio is not { } au) return (Rgb.Black, 0);
                var since = (au.At - au.LastBeat).TotalSeconds; if (since is < 0 or > 2.5) return (Rgb.Black, 0);
                var d = Math.Sqrt(Math.Pow(p.X - x.CaseX, 2) + Math.Pow((p.Y - x.CaseY) * 1.4, 2)) / DeskW;
                var front = since * 0.9 * Math.Clamp(l.Speed, 0.2, 3); var w = 0.06 * size;
                var a = Math.Exp(-Math.Pow((d - front) / w, 2)) * Math.Max(0, 1 - since / 2.5);
                return (Rgb.Lerp(C0, pal.Count > 1 ? pal[1] : C0, Math.Clamp(d, 0, 1)), a);
            }
            case "screen-ambient":
            {
                if (x.Screen is not { } sc) return (Rgb.Black, 0);
                if (p.StripIdx >= 0 && p.StripIdx < x.StripScreens.Count) return (StripScreen(sc, p, x.StripScreens[p.StripIdx]), 1);
                var sx = Math.Clamp(double.IsNaN(p.Sx) ? p.X / DeskW : p.Sx, 0, 0.999); var sy = Math.Clamp(!double.IsNaN(p.Sy) ? p.Sy : double.IsNaN(p.V) ? 0.5 : p.V, 0, 0.999);
                int cx = (int)(sx * sc.W), cy = (int)(sy * sc.H); var o = (cy * sc.W + cx) * 3;
                var px = new Rgb(sc.Rgb[o], sc.Rgb[o + 1], sc.Rgb[o + 2]);
                if (!double.IsNaN(p.Sx2))
                {   // gespiegelter zweiter Streifen: Mittel aus beiden Bildrändern
                    var cy2 = double.IsNaN(p.Sy2) ? cy : (int)(Math.Clamp(p.Sy2, 0, 0.999) * sc.H); var o2 = (cy2 * sc.W + (int)(Math.Clamp(p.Sx2, 0, 0.999) * sc.W)) * 3; px = Rgb.Lerp(px, new Rgb(sc.Rgb[o2], sc.Rgb[o2 + 1], sc.Rgb[o2 + 2]), 0.5);
                }
                return (Saturate(px, x.ScreenSat), 1);
            }
            case "screen-average":
                return x.Screen is null ? (Rgb.Black, 0) : (Saturate(x.ScreenAvg, x.ScreenSat), 1);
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

    private static Rgb Saturate(Rgb c, double k)
    {
        var avg = (c.R + c.G + c.B) / 3.0;
        byte F(byte v) => (byte)Math.Clamp(avg + (v - avg) * k, 0, 255);
        return new Rgb(F(c.R), F(c.G), F(c.B));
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
