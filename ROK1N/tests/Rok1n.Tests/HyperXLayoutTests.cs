using Rok1n.Core.Rgb;
using Xunit.Abstractions;

namespace Rok1n.Tests;


public class HyperXLayoutDumpTests(ITestOutputHelper o)
{
    [Fact]
    public void Dump()
    {
        var names = File.ReadAllLines(Path.Combine(AppContext.BaseDirectory, "Data", "hyperx-alloy-origins-leds.txt"));
        var p = KeyboardLayout.Place(names, new (double, double)[names.Length])!;
        var outp = Environment.GetEnvironmentVariable("ROK1N_LAYOUT_OUT");
        if (outp is not null) File.WriteAllText(outp, System.Text.Json.JsonSerializer.Serialize(names.Select((n, i) => new { n, u = p[i].u, v = p[i].v, w = p[i].w, h = p[i].h })));
        for (int i = 0; i < names.Length; i++) o.WriteLine($"{names[i],-24} u={p[i].u * 22.5:F2} v={p[i].v * 7.5:F2} w={p[i].w * 22.5:F2} h={p[i].h * 7.5:F2}");
    }
}

public class HyperXIsoLayoutTests
{
    [Fact]
    public void HyperX_alloy_origins_de_has_no_extra_row_and_right_shift_in_place()
    {
        var names = File.ReadAllLines(Path.Combine(AppContext.BaseDirectory, "Data", "hyperx-alloy-origins-leds.txt"));
        Assert.Equal(107, names.Length);
        var p = KeyboardLayout.Place(names, new (double, double)[names.Length])!;
        var vMax = 6.5 / 7.5;  // unterste echte Reihe endet bei 6.5 von 7.5 Höhen-Einheiten
        for (int i = 0; i < names.Length; i++) if (p[i].w > 0) Assert.True(p[i].v < vMax, $"{names[i]} liegt in einer Zusatzreihe");
        var rs = p[Array.IndexOf(names, "Key: Right Shift")];
        Assert.Equal(2.75, rs.w * 22.5, 2);
        Assert.Equal(4.5 + 0.5, rs.v * 7.5, 2);
        Assert.True(p[Array.IndexOf(names, "Key: / (ABNT)")].w < 0);
        Assert.True(p[Array.IndexOf(names, "Key: \\ (ANSI)")].w < 0);
        Assert.Equal(2, p[Array.IndexOf(names, "Key: Enter")].h * 7.5, 2);
    }
}

public class PlacementRotationTests
{
    [Fact]
    public void At_rotates_around_center()
    {
        var p = new Rok1n.Core.Rgb.DevicePlacement { X = 0, Y = 0, W = 40, H = 10 };
        Assert.Equal((0.0, 0.0), p.At(0, 0));
        p.Rot = 90;
        var (x, y) = p.At(0, 0.5);                 // linke Mitte → nach 90° oben in der Mitte
        Assert.Equal(20, x, 6); Assert.Equal(-15, y, 6);
        var (cx, cy) = p.At(0.5, 0.5); Assert.Equal(20, cx, 6); Assert.Equal(5, cy, 6);
    }
}

public class BaseLightAndBreathingTests
{
    [Fact]
    public void Base_light_keeps_minimum_glow_and_breathing_cycles_colors()
    {
        var ctx = new Rok1n.Core.Rgb.Effects.Ctx { T = 0 };
        var p = new Rok1n.Core.Rgb.Effects.Point(10, 10, 0.5, 0.5, 0, "k", "Keyboard");
        var eq = new Rok1n.Core.Rgb.AmbientLayer { Effect = "audio-spectrum", Colors = ["#00FF00"], Base = 0.2, BaseColor = "#0000FF" };
        var (c, a) = Rok1n.Core.Rgb.Effects.EvalWithBase(eq, [new Rok1n.Core.Rgb.Rgb(0, 255, 0)], p, ctx);   // ohne Audio: nur Grundlicht
        Assert.Equal(1, a); Assert.Equal(0, c.R); Assert.InRange(c.B, 45, 56);
        var br = new Rok1n.Core.Rgb.AmbientLayer { Effect = "breathing", Colors = ["#FF0000", "#0000FF"] };
        var pal = new[] { new Rok1n.Core.Rgb.Rgb(255, 0, 0), new Rok1n.Core.Rgb.Rgb(0, 0, 255) };
        var c1 = Rok1n.Core.Rgb.Effects.Eval(br, pal, p, new Rok1n.Core.Rgb.Effects.Ctx { T = 2 }).c;
        var c2 = Rok1n.Core.Rgb.Effects.Eval(br, pal, p, new Rok1n.Core.Rgb.Effects.Ctx { T = 6 }).c;
        Assert.True(c1.R > 200 && c1.B == 0); Assert.True(c2.B > 200 && c2.R == 0);
    }
}
