namespace Rok1n.Core.Rgb;

/// <summary>
/// RØK1N Motion Collection – Choreografie-Effekte. Alles wird je LED aus der gemeinsamen Effektzeit berechnet (keine Videos):
/// mehrphasige Abläufe mit Ruhephasen, räumliche Ausbreitung (Zentimeter auf dem Schreibtisch), Nachleuchten,
/// kontrollierter Zufall (je Zyklus neu, aber reproduzierbar), Verzögerungen je Gerät und ein Dynamik-Regler.
/// Sicherheit: keine harten Blitze – jede Helligkeitsänderung hat mindestens ~120 ms Anstieg, Impulse höchstens etwa 2 pro Sekunde,
/// Unterbrechungen dimmen auf mindestens 30 % statt auf Schwarz.
/// Geräte mit wenigen Zonen (z. B. Mauspad mit drei Zonen) bekommen genau so viele Farben, wie sie LEDs/Zonen haben – die Werte
/// werden an den echten LED-Positionen berechnet, es entstehen keine vorgetäuschten Zwischenpixel.
/// </summary>
public static class Motion
{
    public const double W = Effects.DeskW, Hh = Effects.DeskH;

    /// <summary>Dynamik: Tempo, Energie der Höhepunkte, Komplexität (Partikel, Echos), Länge der Ruhephasen.</summary>
    public readonly record struct Dyn(double Speed, double Energy, double Complexity, double Rest);

    public static Dyn DynOf(AmbientLayer l)
    {
        var d = (l.Dynamics ?? "balanced") switch { "calm" => new Dyn(0.6, 0.72, 0.45, 1.4), "intense" => new Dyn(1.4, 1.0, 1.0, 0.72), _ => new Dyn(1.0, 0.9, 0.75, 1.0) };
        return d with { Complexity = Math.Clamp(d.Complexity * Math.Clamp(l.Complexity, 0.1, 1.5), 0.1, 1.2) };
    }

    // ---------------- Hilfsfunktionen ----------------
    public static double Hash(double a, double b) { var s = Math.Sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.Floor(s); }
    private static double Smooth(double x) { x = Math.Clamp(x, 0, 1); return x * x * (3 - 2 * x); }
    private static double SStep(double a, double b, double x) => Smooth((x - a) / (b - a));
    private static double Noise(double x, double y)
    {
        double ix = Math.Floor(x), iy = Math.Floor(y), fx = x - ix, fy = y - iy; double ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
        double a = Hash(ix, iy), b = Hash(ix + 1, iy), c = Hash(ix, iy + 1), d = Hash(ix + 1, iy + 1);
        return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    }
    private static double Fbm(double x, double y) => (Noise(x, y) * 0.55 + Noise(x * 2.03 + 5.2, y * 2.03 + 1.3) * 0.3 + Noise(x * 4.1 + 9.7, y * 4.1 + 3.1) * 0.15);
    /// <summary>Weicher Impuls: Anstieg über rise Sekunden, Abklingen mit decay.</summary>
    private static double Pulse(double age, double rise, double decay) => age < 0 ? 0 : age < rise ? Smooth(age / rise) : Math.Exp(-(age - rise) / decay);
    private static double Gauss(double d, double w) => Math.Exp(-(d * d) / (w * w));
    private static double Dist(double x0, double y0, double x1, double y1) => Math.Sqrt((x0 - x1) * (x0 - x1) + (y0 - y1) * (y0 - y1));
    private static Rgb C(IReadOnlyList<Rgb> p, int i, Rgb fb) => p.Count > i ? p[i] : p.Count > 0 ? p[^1] : fb;
    private static Rgb Pal(IReadOnlyList<Rgb> p, double t)
    {
        if (p.Count == 0) return new Rgb(0, 229, 255); if (p.Count == 1) return p[0];
        t = ((t % 1) + 1) % 1 * p.Count; var i = (int)Math.Floor(t); var f = Smooth(t - i);
        return Rgb.Lerp(p[i % p.Count], p[(i + 1) % p.Count], f);
    }
    private static Rgb Add(Rgb a, Rgb b) => new((byte)Math.Min(255, a.R + b.R), (byte)Math.Min(255, a.G + b.G), (byte)Math.Min(255, a.B + b.B));
    private static Rgb Mul(Rgb c, double k) => c.Scale(Math.Clamp(k, 0, 1.6));

    /// <summary>Gerätegruppe für Verzögerungen: monitor, keyboard, mousepad, case, other.</summary>
    public static string Group(Effects.Point p) => p.DeviceKind switch
    {
        "LedStrip" when !double.IsNaN(p.Sx) => "monitor",
        "Keyboard" or "Keypad" => "keyboard",
        "Mousemat" or "Mouse" => "mousepad",
        "Monitor" => "monitor",
        _ => AmbientEngine.CaseTypes.Any(t => t.ToString() == p.DeviceKind) ? "case" : "other",
    };

    public static readonly string[] Ids = ["motion-shockwave", "motion-thunderstorm", "motion-hyperspace", "motion-molten", "motion-sentience", "motion-collision",
        "motion-eclipse", "motion-glitch", "motion-bioluminescence", "motion-midas", "motion-scanner", "motion-gravity"];
    public static bool Is(string effect) => effect.StartsWith("motion-", StringComparison.Ordinal) || effect == "choreo";

    private static readonly System.Runtime.CompilerServices.ConditionalWeakTable<ChoreoPhase, Tuple<AmbientLayer, List<Rgb>>> _phaseCache = new();
    private static (AmbientLayer l, List<Rgb> pal) PhaseLayer(ChoreoPhase ph, AmbientLayer parent)
    {
        var e = _phaseCache.GetValue(ph, q => Tuple.Create(new AmbientLayer { Effect = q.Effect == "choreo" ? "off" : q.Effect, Colors = q.Colors, Dynamics = q.Dynamics, Speed = q.Speed, Size = q.Size, Complexity = q.Complexity, Direction = q.Direction,
            Brightness = 1 }, q.Colors.Select(Rgb.FromHex).ToList()));
        e.Item1.Delays = parent.Delays;
        return (e.Item1, e.Item2);
    }

    /// <summary>Dauer der Phase i im Durchlauf n (kontrollierte Variation).</summary>
    public static double PhaseDur(AmbientLayer l, int i, double n) => Math.Clamp(l.Phases![i].Duration, 0.5, 120) * (1 + Math.Clamp(l.Variation, 0, 1) * (Hash(n, i + 1) - 0.5) * 0.8);

    /// <summary>Position im Ablauf: (Phase, Zeit in der Phase, vorherige Phase, Ende erreicht).</summary>
    public static (int i, double tau, int prev, bool done) Locate(AmbientLayer l, double tb)
    {
        var ph = l.Phases!; var n = ph.Count; if (n == 0 || tb < 0) return (0, 0, -1, false);
        var order = l.Repeat == "pingpong" && n > 2 ? Enumerable.Range(0, n).Concat(Enumerable.Range(1, n - 2).Reverse()).ToArray() : Enumerable.Range(0, n).ToArray();
        double cyc = 0; for (var k = 0; k < 200; k++)
        {
            double len = 0; foreach (var o in order) len += PhaseDur(l, o, k);
            if (tb < cyc + len || (l.Repeat == "once" || l.Trigger is not null) && k == 0 && tb >= cyc + len)
            {
                if (tb >= cyc + len) return (order[^1], tb - (cyc + len), order.Length > 1 ? order[^2] : -1, true);   // tau = Zeit seit dem Ende
                double acc = cyc; for (var j = 0; j < order.Length; j++) { var d = PhaseDur(l, order[j], k); if (tb < acc + d) return (order[j], tb - acc, j > 0 ? order[j - 1] : (k > 0 || cyc > 0 ? order[^1] : -1), false); acc += d; }
            }
            cyc += len;
        }
        return (order[0], 0, -1, false);
    }

    private static (Rgb c, double a) Choreo(AmbientLayer l, Effects.Point p, Effects.Ctx x)
    {
        if (l.Phases is not { Count: > 0 } ph) return (Rgb.Black, 0);
        var tb = x.T;
        if (l.Trigger is { Length: > 0 } trig)
        {
            var lf = x.LastEvent(trig);
            if (lf is null) return (l.StartColor is { } sc ? Rgb.FromHex(sc).Scale(0.6) : Rgb.Black, 1);       // Startzustand bis zum ersten Auslösen
            tb = x.T - lf.Value;
        }
        var (i, tau, prev, done) = Locate(l, tb);
        (Rgb c, double a) Run(int k) { var (pl, pal) = PhaseLayer(ph[k], l); var r = Effects.Eval(pl, pal, p, x); return (r.c.Scale(Math.Clamp(ph[k].Intensity, 0, 1) * Math.Clamp(r.a, 0, 1)), 1); }
        var cur = Run(i);
        if (done) return l.EndColor is { } ec ? (Rgb.Lerp(cur.c, Rgb.FromHex(ec).Scale(0.6), Smooth(tau / 2)), 1) : cur;   // Endzustand: weich in die Endfarbe
        var tr = Math.Clamp(ph[i].Transition, 0, 10);
        if (prev >= 0 && tr > 0.05 && tau < tr) { var pv = Run(prev); cur = (Rgb.Lerp(pv.c, cur.c, Smooth(tau / tr)), 1); }
        return cur;
    }

    public static (Rgb c, double a) Eval(AmbientLayer l, IReadOnlyList<Rgb> pal, Effects.Point p, Effects.Ctx x)
    {
        var dy = DynOf(l); var size = Math.Clamp(l.Size, 0.3, 3);
        var delay = l.Delays is { Count: > 0 } dl && dl.TryGetValue(Group(p), out var dly) ? Math.Clamp(dly, -5, 5) : 0;
        var t = (x.T - delay) * Math.Clamp(l.Speed, 0.05, 4) * dy.Speed;
        double px = p.X, py = p.Y;
        Rgb c0 = C(pal, 0, new Rgb(0, 229, 255)), c1 = C(pal, 1, c0), c2 = C(pal, 2, c1);
        if (l.Effect == "choreo") return Choreo(l, p, x);
        if (x.ReducedMotion)
        {   // reduzierte Bewegung: nur langsame, ortsfeste Farb- und Helligkeitsübergänge – nichts wandert, nichts blinkt
            var k0 = 0.5 + 0.5 * Math.Sin(x.T * 0.05 + px / W * 1.2);
            return (Mul(Pal(pal, k0 * 0.6), 0.45 + 0.2 * Math.Sin(x.T * 0.18)), 1);
        }
        switch (l.Effect)
        {
            case "motion-shockwave":
            {
                var L = 9.0 * dy.Rest; var n = Math.Floor(t / L); var k = t / L - n; var tau = (k - 0.2) * L;
                var d = Dist(px, py, x.CaseX, x.CaseY);
                var charge = k < 0.2 ? Math.Pow(Smooth(k / 0.2), 2) * Math.Exp(-d / 28) : 0;
                double front = 0, glow = 0;
                if (k >= 0.2)
                {
                    var R = 280 * (1 - Math.Exp(-tau / (1.3 * size))); var wB = 13 + 8 * dy.Energy;
                    front = Gauss(d - R, wB) * Math.Exp(-tau / 4.5) * dy.Energy;
                    glow = d < R ? Math.Exp(-(R - d) / 45) * Math.Exp(-tau / 1.8) * 0.55 : 0;          // Nachleuchten hinter der Welle
                    if (dy.Complexity > 0.5 && tau > 0.55) { var R2 = 280 * (1 - Math.Exp(-(tau - 0.55) / (1.4 * size))); front += Gauss(d - R2, wB * 0.8) * Math.Exp(-tau / 3) * 0.45; }
                }
                var col = Rgb.Lerp(c0, c1, Math.Clamp(d / 200, 0, 1));
                col = Rgb.Lerp(col, new Rgb(255, 255, 255), Math.Clamp(front * Math.Exp(-Math.Max(0, tau) / 0.6) * 0.6, 0, 0.7));
                var v = Math.Max(Math.Max(charge, front + glow), 0.12 + 0.06 * Fbm(px / 60 + t * 0.05, py / 40));   // Ruhephase bleibt sichtbar
                return (Mul(col, v), 1);
            }
            case "motion-thunderstorm":
            {
                var cl = Fbm(px / 70 + t * 0.03, py / 40 - t * 0.02);
                var col = Rgb.Lerp(c0, c1, cl); var v = 0.14 + 0.2 * cl;
                var act = 0.5 + 0.5 * Math.Sin(t * 2 * Math.PI / (38 * dy.Rest) + 1);                       // ruhige Phasen zwischen den Gewittern
                var S = 2.6 / (0.7 + 0.6 * dy.Energy); var i0 = Math.Floor(t / S); double flash = 0, ring = 0;
                for (var i = i0 - 2; i <= i0; i++)
                {
                    if (Hash(i, 7) > act * 0.75 * dy.Energy + 0.05) continue;
                    var ts = i * S + Hash(i, 9) * S * 0.5; var age = t - ts; if (age < 0 || age > 3) continue;
                    double sx = Hash(i, 11) * W, sy = Hash(i, 13) * Hh, d = Dist(px, py, sx, sy);
                    var env = Pulse(age, 0.15, 0.7) + 0.5 * Pulse(age - 0.45, 0.12, 0.35) + (dy.Complexity > 0.6 ? 0.25 * Pulse(age - 0.95, 0.12, 0.35) : 0);
                    flash += env * Gauss(d, 55 * size) * (0.6 + 0.4 * Hash(i, 15));
                    ring += Gauss(d - age * 120, 12) * Math.Exp(-age / 0.9) * 0.5;
                }
                col = Rgb.Lerp(col, Rgb.Lerp(c2, new Rgb(214, 228, 255), 0.5), Math.Clamp(flash, 0, 1));
                col = Add(col, Mul(c1, ring * 0.8));
                return (Mul(col, Math.Clamp(v + flash * 0.9 + ring, 0, 1.2)), 1);
            }
            case "motion-hyperspace":
            {
                var L = 18.0 * dy.Rest; var n = Math.Floor(t / L); var k = t / L - n;
                double ox = x.MonX, oy = 4; var d = Dist(px, py, ox, oy); var ang = Math.Atan2(py - oy, px - ox);
                // Geschwindigkeit je Phase: Aufbau → Beschleunigung → Höhepunkt → Rückkehr → Ruhe
                static double Sp(double k) => k < 0.28 ? 0.15 + 0.25 * k / 0.28 : k < 0.55 ? 0.4 + 3.1 * Math.Pow((k - 0.28) / 0.27, 2) : k < 0.66 ? 3.5 : k < 0.84 ? 3.5 * (1 - Smooth((k - 0.66) / 0.18)) + 0.15 : 0.1;
                double Wp = 0; const int N = 24; for (var q = 0; q < N; q++) { var kk = k * (q + 0.5) / N; Wp += Sp(kk) * k * L / N; }
                var lane = Math.Floor((ang + Math.PI) / (Math.PI * 2) * 28); var sp = Sp(k); double streak = 0;
                for (var s = 0; s < 2; s++)
                {
                    var head = ((Hash(lane, 3 + s) + Wp * 0.06 * (0.8 + 0.4 * Hash(lane, 9 + s))) % 1) * 320;
                    var len = 6 + 34 * Math.Min(1, sp / 3);
                    var dd = head - d; streak += dd >= 0 ? Math.Exp(-dd / len) * Gauss(dd, len * 1.6) : Gauss(dd, 3);
                }
                var build = k < 0.28 ? 0.35 * Math.Exp(-d / (60 * (1 - k / 0.28) + 15)) * (0.7 + 0.3 * Math.Sin(t * 2.4)) : 0;
                var peak = k is > 0.52 and < 0.7 ? Smooth((k - 0.52) / 0.05) * (1 - Smooth((k - 0.64) / 0.06)) * 0.75 * dy.Energy : 0;
                var rest = k > 0.8 ? 0.12 * Math.Pow(0.5 + 0.5 * Math.Sin(t * 0.7 + Hash(p.Index, p.Device.Length) * 30), 6) : 0;
                var sk = k < 0.84 ? streak * Math.Min(1, 0.25 + sp / 2) : 0;
                var col = Rgb.Lerp(c0, c1, Math.Clamp(sk + peak, 0, 1)); col = Rgb.Lerp(col, c2, Math.Clamp(rest * 4, 0, 1) * 0.6);
                return (Mul(col, Math.Clamp(0.1 + build + sk * dy.Energy + peak + rest, 0, 1.1)), 1);
            }
            case "motion-molten":
            {
                double u = px / W, v = py / Hh;
                var q = Fbm(u * 2 + t * 0.05, v * 2);
                var heat = SStep(0.42, 0.82, Fbm(u * 3 - t * 0.08 + 1.7 * q, v * 2.2 + t * 0.03));
                var L = 11.0 * dy.Rest; var n = Math.Floor(t / L); var k = t / L - n;              // Ausbruch: glühender Strom aus dem Gehäuse, der abkühlt
                if (k > 0.1 && k < 0.85)
                {
                    var xf = x.CaseX - (k - 0.1) / 0.4 * 280; var lineY = Hh * (0.3 + 0.4 * Hash(n, 3)) + 10 * Math.Sin(px / 25 + n);
                    var behind = px > xf ? Math.Exp(-(px - xf) / 70) : 0; var cool = 1 - Smooth((k - 0.5) / 0.35);
                    heat = Math.Max(heat * 0.85, (Gauss(px - xf, 10) + behind * 0.7) * Gauss(py - lineY, 28 * size) * cool * dy.Energy);
                }
                heat = Math.Clamp(heat, 0, 1);
                Rgb col = heat < 0.25 ? Rgb.Lerp(new Rgb(6, 0, 0), new Rgb(90, 4, 0), heat / 0.25) : heat < 0.55 ? Rgb.Lerp(new Rgb(90, 4, 0), c0, (heat - 0.25) / 0.3)
                    : heat < 0.8 ? Rgb.Lerp(c0, c1, (heat - 0.55) / 0.25) : Rgb.Lerp(c1, c2, (heat - 0.8) / 0.2);
                return (col, 1);
            }
            case "motion-sentience":
            {
                var s = x.Snapshot; var load = Math.Clamp(Math.Max(s?.Cpu?.Load ?? 15, s?.Gpus.FirstOrDefault()?.Load ?? 0) / 100, 0, 1);
                var recent = x.Hits.Count(h => x.T - h.T is >= 0 and < 5); var act = Math.Clamp(recent / 15.0, 0, 1);
                var idle = x.Hits.Length == 0 || x.Hits.All(h => x.T - h.T > 30) ? 1.0 : 0.0;
                var bpm = Math.Min(72, 30 + 30 * load + 14 * act) * (idle > 0 ? 0.8 : 1);
                var d = Dist(px, py, x.CaseX, x.CaseY); var tl = x.T - d / 150;                          // Herzschlag breitet sich vom Gehäuse aus
                var ph = (tl * bpm / 60) % 1; if (ph < 0) ph += 1;
                var beat = Gauss(ph - 0.12, 0.11) + 0.45 * Gauss(ph - 0.38, 0.12);   // weicher Doppelschlag
                var tex = Fbm(px / 50 + t * 0.05, py / 35 - t * 0.03);
                var col = Rgb.Lerp(c0, c1, act * 0.8 + 0.2 * tex); col = Rgb.Lerp(col, c2, Math.Clamp((load - 0.6) / 0.4, 0, 1));
                double rip = 0; foreach (var h in x.Hits) { var age = x.T - h.T; if (age is < 0 or > 2.5) continue; var dh = Dist(px, py, h.X, h.Y); rip = Math.Max(rip, Gauss(dh - age * 70, 14) * Math.Exp(-age / 1.2) * 0.4); }
                var v = 0.1 + 0.08 * tex + beat * (0.22 + 0.25 * load) * dy.Energy * (idle > 0 ? 0.6 : 1);
                return (Add(Mul(col, v), Mul(c1, rip)), 1);
            }
            case "motion-collision":
            {
                var L = 11.0 * dy.Rest; var n = Math.Floor(t / L); var k = t / L - n; var flip = Hash(n, 2) > 0.5;
                Rgb A = flip ? c1 : c0, B = flip ? c0 : c1; var xm = W * (0.32 + 0.36 * Hash(n, 5)); var ym = Hh * 0.5;
                double v = 0.11; var col = px < xm ? A : B;
                if (k < 0.45)
                {
                    var a = Smooth((k - 0.05) / 0.4); var xl = -20 + (xm + 20) * a; var xr = W + 20 - (W + 20 - xm) * a;
                    var fl = Gauss(px - xl, 9) + (px < xl ? Math.Exp(-(xl - px) / 40) * 0.35 : 0);
                    var fr = Gauss(px - xr, 9) + (px > xr ? Math.Exp(-(px - xr) / 40) * 0.35 : 0);
                    col = fl > fr ? A : B; v = Math.Max(v, Math.Max(fl, fr) * dy.Energy);
                }
                else
                {
                    var tau = (k - 0.45) * L; var M = Rgb.Lerp(A, B, 0.5); M = Rgb.Lerp(M, new Rgb(255, 255, 255), 0.25);
                    var d = Dist(px, py, xm, ym); double e = 0; var imp = dy.Complexity > 0.7 ? 3 : 2;
                    for (var j = 0; j < imp; j++) { var tj = tau - j * 0.42; if (tj < 0) continue; e += Gauss(d - tj * 140, 10 + tj * 5) * Math.Exp(-tj / 1.6) * Math.Pow(0.6, j); }
                    var after = Gauss(d, 30 + tau * 10) * Pulse(tau, 0.15, 1.8) * 0.8;
                    var halves = 0.07 * (1 - Smooth((k - 0.45) / 0.2)) + 0.11;
                    col = Rgb.Lerp(px < xm ? A : B, M, Math.Clamp(e + after, 0, 1)); v = Math.Max(halves, e * dy.Energy + after);
                }
                return (Mul(col, v), 1);
            }
            case "motion-eclipse":
            {
                var basec = Pal(pal, px / W * 0.8 + t * 0.01); var L = 16.0 * dy.Rest; var n = Math.Floor(t / L); var k = t / L - n;
                var mv = Math.Clamp(k / 0.72, 0, 1); var xs = -90 + (W + 180) * mv; var ys = Hh * 0.5 + 12 * Math.Sin(n + mv * 3);
                var dxs = px - xs; var dd = Math.Sqrt(dxs * dxs + Math.Pow((py - ys) * 0.35, 2));
                var sh = k < 0.72 ? SStep(58 * size, 26 * size, dd) : 0;
                var rim = k < 0.72 ? Gauss(dxs + 40 * size, 7) * 0.95 + Gauss(dxs - 40 * size, 9) * 0.22 : 0;   // Lichtsaum: kündigt die Rückkehr an
                var col = Rgb.Lerp(Mul(basec, 0.72 * (1 - 0.93 * sh)), Rgb.Lerp(c2, new Rgb(255, 236, 190), 0.4), Math.Clamp(rim, 0, 1));
                return (col, 1);
            }
            case "motion-glitch":
            {
                var basec = Mul(Pal(pal, px / W * 0.5 + t * 0.02), 0.62 + 0.08 * Math.Sin(t * 0.4 + px / 30));
                var S = 1.4 / Math.Max(0.4, dy.Energy); var i0 = Math.Floor(t / S);
                for (var i = i0 - 1; i <= i0; i++)
                {
                    if (Hash(i, 21) > 0.45 + 0.25 * dy.Complexity) continue;
                    var ts = i * S + Hash(i, 23) * S * 0.4; var dur = 0.25 + 0.35 * Hash(i, 25); var age = t - ts; if (age < 0 || age > dur) continue;
                    var step = Math.Floor(age / 0.2);                                                    // jeder Zustand hält mindestens 200 ms
                    var segs = 6 + Math.Floor(10 * Hash(i, 27)); var seg = Math.Floor(px / (W / segs)); var h = Hash(seg + step * 7, i);
                    if (h < 0.45) { var sh = Pal(pal, px / W * 0.5 + 0.33 + 0.2 * Hash(seg, step)); basec = Mul(new Rgb(sh.G, sh.B, sh.R), 0.8); }
                    else if (h < 0.7) basec = Mul(basec, 0.32);                                         // kurze Unterbrechung, nie ganz schwarz
                    else basec = Mul(Pal(pal, (seg + 1) / segs * 0.5 + t * 0.02), 0.75);
                    break;
                }
                return (basec, 1);
            }
            case "motion-bioluminescence":
            {
                var N = (int)Math.Round(6 + 18 * dy.Complexity); double sum = 0; double cr = 0, cg = 0, cb = 0;
                var cq = Math.Floor(t / (24 * dy.Rest)); var g = Math.Sin(Math.PI * (t / (24 * dy.Rest) - cq)); g = g * g;   // Gruppen bilden sich und lösen sich wieder
                for (var j = 0; j < N; j++)
                {
                    var P = 9 + 5 * Hash(j, 1); var off = Hash(j, 2) * P; var m = Math.Floor((t + off) / P); var tau = t + off - m * P;
                    var bx = Hash(j * 3.1 + m, 5) * W; var by = Hash(j * 1.7 + m, 6) * Hh;
                    var qx = bx + 25 * Math.Sin(tau * 0.4 + j) + tau * 3 * (Hash(j, 8) - 0.5); var qy = by + 10 * Math.Cos(tau * 0.35 + j * 0.7);
                    var ci = j % 3; var gx = Hash(cq * 1.3 + ci, 31) * W; var gy = Hash(cq * 2.1 + ci, 33) * Hh;
                    qx += (gx - qx) * g * 0.7; qy += (gy - qy) * g * 0.7;
                    var env = SStep(0, 1.5, tau) * (1 - SStep(P - 2, P, tau));
                    var r = (9 + 5 * Hash(j, 4)) * size; var a = env * Gauss(Dist(px, py, qx, qy), r);
                    var pc = Pal(pal, Hash(j, 7)); cr += pc.R * a; cg += pc.G * a; cb += pc.B * a; sum += a;
                }
                var basec = Mul(c0, 0.09);
                var add = new Rgb((byte)Math.Min(255, cr), (byte)Math.Min(255, cg), (byte)Math.Min(255, cb));
                return (Add(basec, Mul(add, dy.Energy)), 1);
            }
            case "motion-midas":
            {
                var gold = c0; var pale = c1.R + c1.G + c1.B > 0 ? c1 : new Rgb(255, 236, 170);
                var v = 0.07 + 0.05 * Fbm(px / 40 + t * 0.06, py / 30);
                double e = 0, kg = 0;
                foreach (var h in x.Hits)
                {
                    var age = x.T - h.T; if (age is < 0 or > 2.8) continue; var d = Dist(px, py, h.X, h.Y);
                    e += Gauss(d - age * 95 * size, 5 + age * 4) * Math.Exp(-age / 1.1);
                    kg += Gauss(d, 4.2) * Pulse(age, 0.12, 0.9) * 1.2;                                   // Nachleuchten an der Taste
                }
                var spark = Math.Pow(0.5 + 0.5 * Math.Sin(t * 0.5 + Hash(p.Index, p.Device.Length) * 40), 16) * 0.25;
                var I = 1.15 * (1 - Math.Exp(-1.6 * (e + kg)));                                        // weich gesättigt: schnelles Tippen hält das Leuchten, statt zu flackern
                return (Mul(Rgb.Lerp(gold, pale, Math.Clamp(I * 0.6, 0, 1)), v + I * dy.Energy + spark), 1);
            }
            case "motion-scanner":
            {
                var L = 8.0 * dy.Rest; var n = Math.Floor(t / L); var k = t / L - n; double xp; int dir;
                if (k < 0.45) { xp = -15 + (W + 30) * Smooth(k / 0.45); dir = 1; } else if (k < 0.55) { xp = W + 15; dir = 1; } else { xp = W + 15 - (W + 30) * Smooth((k - 0.55) / 0.45); dir = -1; }
                var xb = xp + (py - Hh / 2) * 0.25; var d = (px - xb) * dir;                            // d < 0: bereits erfasst
                var core = Gauss(d, 4 * size) * dy.Energy;
                var trail = d < 0 ? Math.Exp(d / 35) * 0.5 : 0; var react = d < 0 ? Math.Exp(d / 12) * 0.45 : 0;
                var col = Rgb.Lerp(Rgb.Lerp(Mul(c1, 1), c2, react), new Rgb(230, 252, 255), Math.Clamp(core, 0, 1) * 0.7);
                return (Mul(col, Math.Clamp(0.1 + core + trail + react * 0.4, 0, 1.2)), 1);
            }
            case "motion-gravity":
            {
                var cx = W * (0.5 + 0.35 * Math.Sin(t * 0.11 + 1.3 * Math.Sin(t * 0.05))); var cy = Hh * (0.5 + 0.3 * Math.Sin(t * 0.13 + 2));
                var L = 8.0 * dy.Rest; var n = Math.Floor(t / L); var k = t / L - n; var d = Dist(px, py, cx, cy); var th = Math.Atan2(py - cy, px - cx);
                double v;
                if (k < 0.55) { var a = Smooth(k / 0.55); var rings = 0.5 + 0.5 * Math.Cos(2 * Math.PI * (d / (45 * size) + k * 3)); v = 0.1 + rings * Math.Exp(-d / (130 * (1 - 0.7 * a) + 10)) * (0.3 + 0.7 * a); }
                else if (k < 0.78) { var tau = (k - 0.55) / 0.23; var R = tau * 260; v = Gauss(d - R, 14 + tau * 10) * (1 - tau * 0.6) * dy.Energy + (0.5 + 0.5 * Math.Cos(3 * th - d / 20 + t * 2.2)) * Math.Exp(-d / 60) * 0.5 * (1 - tau); }
                else v = 0.12 + 0.06 * (0.5 + 0.5 * Math.Cos(3 * th - d / 25 + t * 0.6)) * Math.Exp(-d / 80);
                return (Mul(Pal(pal, d / 150 + t * 0.03), Math.Clamp(v, 0, 1.2)), 1);
            }
        }
        return (Rgb.Black, 0);
    }
}
