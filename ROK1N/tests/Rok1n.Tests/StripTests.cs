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
}
