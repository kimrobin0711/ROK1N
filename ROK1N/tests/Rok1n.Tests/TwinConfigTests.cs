using Rok1n.Core.Rgb;
using Xunit;

namespace Rok1n.Tests;

public class TwinConfigTests
{
    [Fact]
    public void Setzt_und_entfernt_Zuordnung()
    {
        var m = new Dictionary<string, string>();
        Assert.Null(TwinConfig.Set(m, "radiator", "/lpc/nct6687d/0/temperature/3"));
        Assert.Equal("/lpc/nct6687d/0/temperature/3", m["radiator"]);
        Assert.Null(TwinConfig.Set(m, "radiator", null));
        Assert.Empty(m);
    }

    [Theory]
    [InlineData("unbekannt", "/cpu/0/temperature/2", "Unbekanntes Bauteil")]
    [InlineData("", "/cpu/0/temperature/2", "Unbekanntes Bauteil")]
    [InlineData("cpu", "ohne-schraegstrich", "Ungültige Sensor-ID")]
    [InlineData("cpu", "/a\nb", "Ungültige Sensor-ID")]
    public void Lehnt_Ungueltiges_ab(string part, string sensor, string fehler)
    {
        var m = new Dictionary<string, string>();
        Assert.Equal(fehler, TwinConfig.Set(m, part, sensor));
        Assert.Empty(m);
    }

    [Fact]
    public void Lange_IDs_werden_abgelehnt()
    {
        var m = new Dictionary<string, string>();
        Assert.Equal("Ungültige Sensor-ID", TwinConfig.Set(m, "gpu", "/" + new string('x', 250)));
    }
}
