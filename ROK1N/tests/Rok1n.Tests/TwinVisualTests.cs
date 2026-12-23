using Rok1n.Core.Twin;
using Xunit;

namespace Rok1n.Tests;

public class TwinVisualTests
{
    [Fact]
    public void Standard_ist_gueltig()
    {
        Assert.Empty(TwinVisualRules.Validate(new TwinVisual()));
    }

    [Fact]
    public void Panorama_ohne_Frontluefter_und_Frontradiator()
    {
        var v = new TwinVisual(); v.Fans[0].Pos = "front";
        Assert.Contains(TwinVisualRules.Validate(v), e => e.Contains("seitlich"));
        v = new TwinVisual(); v.Cooling.RadPos = "front";
        Assert.Contains(TwinVisualRules.Validate(v), e => e.Contains("Radiator"));
    }

    [Fact]
    public void Ungueltige_Werte_werden_abgelehnt()
    {
        var v = new TwinVisual { FanType = "rainbow-unicorn" }; v.Case.Color = "rot"; v.Case.Glass = 2; v.Ram.Count = 3;
        var e = TwinVisualRules.Validate(v);
        Assert.True(e.Count >= 4);
    }

    [Fact]
    public void Schluessel_stabil_und_formabhaengig()
    {
        var a = new TwinVisual(); var b = TwinVisualRules.Clone(a);
        Assert.Equal(TwinVisualRules.Key(a, "r1"), TwinVisualRules.Key(b, "r1"));
        b.Case.Style = "tower"; b.Fans.ForEach(f => { if (f.Pos == "side") f.Pos = "front"; });
        Assert.NotEqual(TwinVisualRules.Key(a, "r1"), TwinVisualRules.Key(b, "r1"));
        Assert.NotEqual(TwinVisualRules.Key(a, "r1"), TwinVisualRules.Key(a, "r2"));   // neuer Renderer → neu rendern
        Assert.Equal(16, TwinVisualRules.Key(a, "r1").Length);
    }

    [Fact]
    public void Renderkonfiguration_in_camelCase()
    {
        var j = TwinVisualRules.ToRenderJson(new TwinVisual());
        Assert.Contains("\"fanType\"", j); Assert.Contains("\"radPos\"", j); Assert.DoesNotContain("\"FanType\"", j);
    }

    [Fact]
    public void Rendern_beim_Spielen_und_ohne_Skripte_abgelehnt()
    {
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-twin-" + Guid.NewGuid().ToString("N"));
        try
        {
            var info = new BlenderRenderer.BlenderInfo("/nicht/vorhanden/blender", "4.2.0", true, null);
            var noScripts = new BlenderRenderer(dir, Path.Combine(dir, "fehlt"), () => false);
            Assert.NotNull(noScripts.Start(info, new TwinVisual(), BlenderRenderer.MakePlan(false, true, "standard")));
            var scripts = Path.Combine(dir, "s"); Directory.CreateDirectory(scripts);
            File.WriteAllText(Path.Combine(scripts, "case.py"), ""); File.WriteAllText(Path.Combine(scripts, "pack_twin.py"), "");
            var gaming = new BlenderRenderer(dir, scripts, () => true);
            var err = gaming.Start(info, new TwinVisual(), BlenderRenderer.MakePlan(false, true, "standard"));
            Assert.NotNull(err); Assert.Contains("Spiel", err!);
            var bad = new TwinVisual(); bad.Case.Style = "kiste";
            Assert.NotNull(new BlenderRenderer(dir, scripts, () => false).Start(info, bad, BlenderRenderer.MakePlan(false, false, "standard")));
        }
        finally { try { Directory.Delete(dir, true); } catch { } }
    }

    [Fact]
    public void Plan_schaetzt_Dauer_nach_Umfang()
    {
        var a = BlenderRenderer.MakePlan(false, false, "standard"); var b = BlenderRenderer.MakePlan(true, true, "high");
        Assert.True(b.Views.Length > a.Views.Length); Assert.True(b.EstimatedMinutesGpu > a.EstimatedMinutesGpu); Assert.True(a.EstimatedMinutesCpu > a.EstimatedMinutesGpu);
    }

    [Fact]
    public void Blender_nicht_gefunden_bei_ungueltigem_Pfad()
    {
        Assert.Null(BlenderRenderer.Detect("/nicht/vorhanden/blender-xyz"));
    }
}
