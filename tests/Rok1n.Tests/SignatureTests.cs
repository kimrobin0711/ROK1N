using Rok1n.Core.Rgb;

namespace Rok1n.Tests;

public class SignatureTests
{
    [Fact]
    public void Signature_collection_is_complete_and_distinct()
    {
        var sig = BuiltinScenes.All().Where(s => s.Category == "Signature").ToList();
        Assert.Equal(18, sig.Count);
        Assert.Equal(sig.Count, sig.Select(s => s.Id).Distinct().Count());
        var fx = Effects.Catalog.Select(e => e.Id).ToHashSet();
        var metrics = Effects.Metrics.Select(m => m.key).ToHashSet();
        foreach (var s in sig)
        {
            Assert.All(s.Layers, l => Assert.Contains(l.Effect, fx));
            Assert.DoesNotContain(s.Layers, l => l.Effect is "rainbow" or "spectrum");          // keine Regenbogen-Varianten
            Assert.All(s.Layers.Where(l => l.Effect == "telemetry"), l => Assert.Contains(l.Metric!, metrics));
            Assert.False(string.IsNullOrWhiteSpace(s.Description));
        }
        // eigene Komposition: keine zwei Szenen mit identischer Ebenenfolge und Palette
        var keys = sig.Select(s => string.Join("|", s.Layers.Select(l => l.Effect + ":" + string.Join(",", l.Colors)))).ToList();
        Assert.Equal(keys.Count, keys.Distinct().Count());
    }
}
