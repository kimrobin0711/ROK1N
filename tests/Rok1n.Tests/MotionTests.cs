using Rok1n.Core.Rgb;
using Xunit;

namespace Rok1n.Tests;

public class MotionTests
{
    private static readonly Effects.Point[] Pts =
    [
        new(80, 70, 0.5, 0.5, 10, "kb", "Keyboard"), new(60, 66, 0.1, 0.2, 1, "kb", "Keyboard"),
        new(100, 76, 0.9, 0.8, 90, "kb", "Keyboard"), new(98, 76, 0.5, 0.9, 1, "mat", "Mousemat"),
        new(60, 4, 0.1, 0, 3, "mb", "LedStrip", Sx: 0.1, Sy: 0.03), new(140, 4, 0.9, 0, 70, "mb", "LedStrip", Sx: 0.9, Sy: 0.03),
        new(230, 40, 0.5, 0.5, 5, "fan", "Fan", Fan: 0, Fans: 3, Ring: 0.2),
    ];
    private static double Lum(Rgb c) => (0.2126 * c.R + 0.7152 * c.G + 0.0722 * c.B) / 255;
    private static AmbientLayer Layer(string fx, string dyn) => BuiltinScenes.MotionScenes().SelectMany(s => s.Layers).First(l => l.Effect == fx) is var l0
        ? new AmbientLayer { Effect = fx, Colors = l0.Colors, Dynamics = dyn } : throw new Exception();
    private static Effects.Ctx Ctx(double t, Effects.KeyHit[]? hits = null) => new() { T = t, Hits = hits ?? [] };

    [Fact]
    public void Collection_hat_zwoelf_Szenen_mit_bekannten_Effekten()
    {
        var sc = BuiltinScenes.MotionScenes();
        Assert.Equal(12, sc.Count);
        Assert.All(sc, s => { Assert.Equal("Motion", s.Category); Assert.All(s.Layers, l => Assert.Contains(Effects.Catalog, e => e.Id == l.Effect)); });
        Assert.Equal(12, sc.Select(s => s.Layers[0].Effect).Distinct().Count());
        Assert.Contains(BuiltinScenes.All(), s => s.Id == "motion-shockwave");
    }

    [Theory]
    [InlineData("calm")] [InlineData("balanced")] [InlineData("intense")]
    public void Keine_Stroboskopeffekte(string dyn)
    {
        // WCAG-Grenze: höchstens 3 Blitze (Paare gegenläufiger Helligkeitswechsel ≥ 10 %) pro Sekunde, gemessen über 90 s bei 60 Bildern/s
        var hits = Enumerable.Range(0, 200).Select(i => new Effects.KeyHit(80, 70, "kb", 10, i * 0.45)).ToArray();
        foreach (var fx in Motion.Ids)
        {
            var l = Layer(fx, dyn); var pal = l.Colors.Select(Rgb.FromHex).ToList();
            foreach (var p in Pts)
            {
                var lum = new List<double>(); for (var f = 0; f < 90 * 60; f++) { var t = f / 60.0; lum.Add(Lum(Motion.Eval(l, pal, p, Ctx(t, hits)).c)); }
                // Wechsel erkennen: Extremwerte mit mindestens 0,1 Abstand
                var ext = new List<(int f, double v)> { (0, lum[0]) }; var dir = 0;
                for (var f = 1; f < lum.Count; f++)
                {
                    var last = ext[^1].v; var d = lum[f] - last;
                    if (dir >= 0 && lum[f] > last) { if (dir == 0 && d < 0.1) continue; if (dir > 0) ext[^1] = (f, lum[f]); else if (d >= 0.1) { ext.Add((f, lum[f])); dir = 1; } else continue; dir = 1; }
                    else if (dir <= 0 && lum[f] < last) { if (dir == 0 && -d < 0.1) continue; if (dir < 0) ext[^1] = (f, lum[f]); else if (-d >= 0.1) { ext.Add((f, lum[f])); dir = -1; } else continue; dir = -1; }
                    else if (dir > 0 && last - lum[f] >= 0.1) { ext.Add((f, lum[f])); dir = -1; }
                    else if (dir < 0 && lum[f] - last >= 0.1) { ext.Add((f, lum[f])); dir = 1; }
                }
                for (var i = 0; i < ext.Count; i++)
                {
                    var n = ext.Skip(i).TakeWhile(e => e.f - ext[i].f < 60).Count() - 1;   // Wechsel innerhalb 1 s
                    Assert.True(n / 2.0 <= 3, $"{fx} ({dyn}) an {p.DeviceKind}: {n / 2.0} Blitze/s ab {ext[i].f / 60.0:0.00} s");
                }
            }
        }
    }

    [Fact]
    public void Deterministisch_und_gemeinsame_Zeit()
    {
        foreach (var fx in Motion.Ids)
        {
            var l = Layer(fx, "balanced"); var pal = l.Colors.Select(Rgb.FromHex).ToList();
            Assert.Equal(Motion.Eval(l, pal, Pts[0], Ctx(12.34)).c, Motion.Eval(l, pal, Pts[0], Ctx(12.34)).c);
        }
    }

    [Fact]
    public void Intense_ist_lebhafter_als_Calm()
    {
        foreach (var fx in new[] { "motion-hyperspace", "motion-scanner", "motion-collision", "motion-gravity", "motion-shockwave" })
        {
            double Var(string dyn) { var l = Layer(fx, dyn); var pal = l.Colors.Select(Rgb.FromHex).ToList(); double s = 0; var prev = 0.0;
                for (var f = 0; f < 60 * 30; f++) { var v = Pts.Average(p => Lum(Motion.Eval(l, pal, p, Ctx(f / 60.0)).c)); if (f > 0) s += Math.Abs(v - prev); prev = v; } return s; }
            Assert.True(Var("intense") > Var("calm"), fx);
        }
    }

    [Fact]
    public void Reduzierte_Bewegung_aendert_sich_nur_langsam()
    {
        foreach (var fx in Motion.Ids)
        {
            var l = Layer(fx, "intense"); var pal = l.Colors.Select(Rgb.FromHex).ToList(); double maxStep = 0;
            for (var f = 1; f < 60 * 20; f++) foreach (var p in Pts)
            {
                var a = Lum(Motion.Eval(l, pal, p, new Effects.Ctx { T = (f - 1) / 60.0, ReducedMotion = true }).c);
                var b = Lum(Motion.Eval(l, pal, p, new Effects.Ctx { T = f / 60.0, ReducedMotion = true }).c);
                maxStep = Math.Max(maxStep, Math.Abs(a - b));
            }
            Assert.True(maxStep < 0.01, $"{fx}: {maxStep}");
        }
    }

    [Fact]
    public void Kontrollierter_Zufall_wiederholt_sich_nicht_je_Zyklus()
    {
        // Collision: Treffpunkt wandert je Zyklus – zwei Zyklen sehen an derselben Stelle verschieden aus
        var l = Layer("motion-collision", "balanced"); var pal = l.Colors.Select(Rgb.FromHex).ToList();
        var a = Enumerable.Range(0, 30).Select(i => Motion.Eval(l, pal, new Effects.Point(i * 9, 50, 0, 0, i, "x", "Keyboard"), Ctx(5.6)).c).ToList();
        var b = Enumerable.Range(0, 30).Select(i => Motion.Eval(l, pal, new Effects.Point(i * 9, 50, 0, 0, i, "x", "Keyboard"), Ctx(5.6 + 11)).c).ToList();
        Assert.NotEqual(a, b);
    }

    [Fact]
    public void Midas_reagiert_auf_Tastendruck()
    {
        var l = Layer("motion-midas", "balanced"); var pal = l.Colors.Select(Rgb.FromHex).ToList();
        var quiet = Lum(Motion.Eval(l, pal, Pts[0], Ctx(10)).c);
        var hit = Lum(Motion.Eval(l, pal, Pts[0], Ctx(10.15, [new Effects.KeyHit(80, 70, "kb", 10, 10.0)])).c);
        Assert.True(hit > quiet + 0.2);
    }

    [Fact]
    public void Verzoegerung_je_Geraetegruppe()
    {
        var l = Layer("motion-scanner", "balanced"); var pal = l.Colors.Select(Rgb.FromHex).ToList();
        var d = new AmbientLayer { Effect = l.Effect, Colors = l.Colors, Delays = new() { ["keyboard"] = 1.5 } };
        Assert.Equal(Motion.Eval(l, pal, Pts[0], Ctx(10)).c, Motion.Eval(d, pal, Pts[0], Ctx(11.5)).c);
    }
}

public class ChoreoTests
{
    private static AmbientLayer L(string repeat = "loop", string? trig = null) => new()
    {
        Effect = "choreo", Repeat = repeat, Trigger = trig, StartColor = "#112233", EndColor = "#FF0000",
        Phases = [new() { Effect = "static", Duration = 4, Transition = 0, Colors = ["#00FF00"] }, new() { Effect = "static", Duration = 2, Transition = 1, Colors = ["#0000FF"] }, new() { Effect = "static", Duration = 3, Transition = 1, Colors = ["#FFFFFF"] }],
    };
    private static readonly Effects.Point P = new(80, 70, 0.5, 0.5, 1, "kb", "Keyboard");

    [Fact]
    public void Phasen_Reihenfolge_und_Wiederholung()
    {
        var l = L();
        Assert.Equal(0, Motion.Locate(l, 1).i); Assert.Equal(1, Motion.Locate(l, 4.5).i); Assert.Equal(2, Motion.Locate(l, 7).i); Assert.Equal(0, Motion.Locate(l, 9.5).i);
        var pp = L("pingpong");   // 0,1,2,1,0,…
        Assert.Equal(1, Motion.Locate(pp, 9.5).i); Assert.Equal(0, Motion.Locate(pp, 11.5).i);
        var once = L("once"); Assert.True(Motion.Locate(once, 20).done);
    }

    [Fact]
    public void Weiche_Ueberblendung_und_Endzustand()
    {
        var l = L(); var c = Effects.Eval(l, [], P, new Effects.Ctx { T = 4.5 }).c;   // Hälfte der Überblendung grün → blau
        Assert.True(c.G > 20 && c.B > 20);
        var once = L("once"); var end = Effects.Eval(once, [], P, new Effects.Ctx { T = 30 }).c;
        Assert.Equal(Rgb.FromHex("#FF0000").Scale(0.6), end);
    }

    [Fact]
    public void Ausloeser_Startzustand_dann_Ablauf()
    {
        var l = L(trig: "game.start");
        Assert.Equal(Rgb.FromHex("#112233").Scale(0.6), Effects.Eval(l, [], P, new Effects.Ctx { T = 50 }).c);
        var c = Effects.Eval(l, [], P, new Effects.Ctx { T = 51, LastEvent = k => k == "game.start" ? 50 : null }).c;
        Assert.Equal(Rgb.FromHex("#00FF00"), c);
    }

    [Fact]
    public void Variation_aendert_Dauern_je_Durchlauf()
    {
        var l = L(); l.Variation = 1;
        Assert.NotEqual(Motion.PhaseDur(l, 0, 0), Motion.PhaseDur(l, 0, 1));
    }
}
