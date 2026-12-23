using Rok1n.Core.Rgb;

namespace Rok1n.Tests;

public class StripTests
{
    private static StripConfig Cfg(params (string e, int n, bool r)[] edges) => new() { DeviceId = "d", Zone = "JRAINBOW1", Edges = edges.Select(x => new StripEdge { Edge = x.e, Leds = x.n, Reverse = x.r }).ToList() };
    private static RgbDevice Dev(int count) => new() { Id = "d", ProviderId = "p", Name = "Board", Type = RgbDeviceType.Motherboard, Zones = [new RgbZone("JRAINBOW1", "linear", 0, count)] };

    [Fact]
    public void Layout_runs_clockwise_from_bottom_left()
    {
        var lay = StripGeometry.Layout(Cfg(("left", 10, false), ("top", 20, false), ("right", 10, false)), 40);
        Assert.Equal("left", lay[0]!.Value.Edge); Assert.True(lay[0]!.Value.My > lay[9]!.Value.My);          // links von unten nach oben
        Assert.Equal("top", lay[10]!.Value.Edge); Assert.True(lay[10]!.Value.Mx < lay[29]!.Value.Mx);        // oben von links nach rechts
        Assert.Equal("right", lay[30]!.Value.Edge); Assert.True(lay[30]!.Value.My < lay[39]!.Value.My);      // rechts von oben nach unten
    }

    [Fact]
    public void Reverse_flips_a_section_and_missing_leds_stay_unplaced()
    {
        var a = StripGeometry.Layout(Cfg(("top", 10, false)), 16); var b = StripGeometry.Layout(Cfg(("top", 10, true)), 16);
        Assert.Equal(a[0]!.Value.Mx, b[9]!.Value.Mx, 6);
        Assert.Null(a[10]); Assert.Null(a[15]);
    }

    [Fact]
    public void Validation_rejects_more_leds_than_the_zone()
    {
        Assert.Empty(StripGeometry.Validate(Cfg(("left", 14, false), ("top", 66, false), ("right", 14, false), ("bottom", 66, false)), Dev(160)));
        Assert.Contains(StripGeometry.Validate(Cfg(("top", 100, false), ("bottom", 100, false)), Dev(160)), e => e.Contains("Zonengröße"));
        Assert.NotEmpty(StripGeometry.Validate(Cfg(("diagonal", 10, false)), Dev(160)));
        Assert.NotEmpty(StripGeometry.Validate(Cfg(), Dev(160)));
    }

    [Fact]
    public void Audio_position_rises_along_the_sides_and_peaks_top_center()
    {
        Effects.Point P(string edge, double u, double v) => new(0, 0, u, v, 0, "d", "LedStrip", Edge: edge);
        Assert.Equal(0, Effects.AudioPos(P("bottom", 0.3, 1)));
        Assert.True(Effects.AudioPos(P("left", 0, 0.9)) < Effects.AudioPos(P("left", 0, 0.1)));
        Assert.True(Effects.AudioPos(P("top", 0.5, 0)) > Effects.AudioPos(P("top", 0.05, 0)));
        Assert.Equal(Effects.AudioPos(P("left", 0, 0.4)), Effects.AudioPos(P("right", 1, 0.4)), 6);      // symmetrisch
        Assert.Equal(0.25, Effects.AudioPos(new Effects.Point(0, 0, 0, 0, 0, "d", "Motherboard", Chain: 0.25)), 6);
    }

    [Fact]
    public void Audio_effects_stay_dark_without_audio()
    {
        var l = new AmbientLayer { Effect = "audio-bands", Colors = ["#FF0000", "#00FF00"] };
        var (_, a) = Effects.Eval(l, [Rgb.FromHex("#FF0000"), Rgb.FromHex("#00FF00")], new Effects.Point(0, 0, 0.5, 0.5, 0, "d", "LedStrip", Edge: "top"), new Effects.Ctx());
        Assert.Equal(0, a);
    }

    [Fact]
    public void Audio_bands_light_each_led_by_its_own_band()
    {
        var bands = new float[AudioAnalyzer.Bands]; bands[0] = 1f;                       // nur Bass
        var x = new Effects.Ctx { Audio = new AudioFrame(bands, 0.5f, DateTimeOffset.UnixEpoch, DateTimeOffset.UnixEpoch) };
        var l = new AmbientLayer { Effect = "audio-bands", Colors = ["#FF0000", "#00FF00"] };
        var pal = new List<Rgb> { Rgb.FromHex("#FF0000"), Rgb.FromHex("#00FF00") };
        var bottom = Effects.Eval(l, pal, new Effects.Point(0, 0, 0.5, 1, 0, "d", "LedStrip", Edge: "bottom"), x);
        var top = Effects.Eval(l, pal, new Effects.Point(0, 0, 0.5, 0, 1, "d", "LedStrip", Edge: "top"), x);
        Assert.True(bottom.a > 0.9); Assert.Equal(0, top.a);
    }

    [Fact]
    public void Mirrored_strips_describe_the_right_half()
    {
        var c = Cfg(("right", 28, true), ("top", 52, true)); c.Mirror = true;
        var lay = StripGeometry.Layout(c, 80);
        Assert.True(lay[0]!.Value.My > lay[27]!.Value.My);                                  // rechts von unten nach oben
        Assert.InRange(lay[28]!.Value.Mx, 0.95, 1.0); Assert.InRange(lay[79]!.Value.Mx, 0.5, 0.52);   // oben vom Rand zur Mitte
        var m = StripGeometry.Mirrored(lay[0]!.Value); Assert.Equal("left", m.Edge); Assert.Equal(0, m.Mx, 6);
    }

    [Fact]
    public void Top_and_bottom_strips_share_the_signal()
    {
        var c = Cfg(("top", 80, false)); c.Mirror = true; c.MirrorMode = "tb";
        var p = StripGeometry.Layout(c, 80)[10]!.Value;
        Assert.Equal("top", p.Edge);
        var m = StripGeometry.Mirrored(p, c.Mode); Assert.Equal("bottom", m.Edge); Assert.Equal(p.Mx, m.Mx, 6); Assert.Equal(1, m.My, 6);
        var r = StripGeometry.Mirrored(p, "tb-rev"); Assert.Equal(1 - p.Mx, r.Mx, 6);
        Assert.Equal(1.0 / 160, StripGeometry.Layout(c, 80)[0]!.Value.Mx, 6);   // volle Breite, nicht halbiert
    }

    [Fact]
    public void Power_limit_dims_evenly_and_counts_parallel_strips()
    {
        var buf = Enumerable.Repeat(new Rgb(255, 255, 255), 80).ToArray();
        var c = new StripConfig { Mirror = true, MirrorMode = "tb", PowerLimitA = 2.0, MaPerLed = 16.3 };
        var (amps, f) = StripPower.Limit(buf, 0, 80, c);
        Assert.Equal(80 * 16.3 * 2 / 1000, amps, 3);                 // 160 physische LEDs bei Vollweiß ≈ 2,6 A
        Assert.True(f < 1); Assert.True(buf[0].R < 255 && buf[0].R == buf[79].R);
        var (amps2, _) = StripPower.Limit(buf, 0, 80, c); Assert.True(amps2 <= 2.0 + 0.02);
        var off = new StripConfig { PowerLimitA = 0 }; var b2 = Enumerable.Repeat(new Rgb(255, 255, 255), 10).ToArray();
        Assert.Equal(1, StripPower.Limit(b2, 0, 10, off).factor);
    }

    [Fact]
    public void Screen_sync_skips_black_bars_and_respects_edge_choice()
    {
        // 16×9: oben 2 Zeilen schwarz (Balken), darunter rot; unten blau
        int W = 16, H = 9; var px = new byte[W * H * 3];
        for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { var o = (y * W + x) * 3; if (y >= 2 && y < 5) px[o] = 220; if (y >= 7) px[o + 2] = 220; }
        var f = new ScreenFrame(W, H, px, DateTimeOffset.UtcNow);
        var c = new StripConfig { ScreenDepth = 0.12, BlackFilter = 0.1, ScreenSaturation = 1 };
        var p = new Effects.Point(0, 0, 0.5, 0, 0, "d", "LedStrip", Sx: 0.5, Sy: 0.03, Edge: "top", Sx2: 0.5, Sy2: 0.97);
        c.ScreenEdge = "top"; var top = Effects.StripScreen(f, p, c); Assert.True(top.R > 150 && top.B < 40);     // Balken übersprungen → rot
        c.ScreenEdge = "bottom"; var bot = Effects.StripScreen(f, p, c); Assert.True(bot.B > 150 && bot.R < 40);
        c.ScreenEdge = "both"; var both = Effects.StripScreen(f, p, c); Assert.True(both.R > 60 && both.B > 60);
    }
}
