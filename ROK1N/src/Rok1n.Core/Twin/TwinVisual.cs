using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Rok1n.Core.Twin;

/// <summary>Manuell konfigurierte, rein visuelle Eigenschaften des digitalen Zwillings (Gehäuse, Lüfter, Kühlung …).
/// Automatisch erkannte Hardwaredaten (Sensoren, RGB-Geräte) liegen getrennt davon und werden hier nie vorgetäuscht.
/// RGB-Zuordnungen (Lüfter-Einrichtung) und Sensorzuordnungen sind NICHT Teil des Render-Schlüssels – sie ändern nur die Laufzeitdarstellung.</summary>
public sealed class TwinVisual
{
    public TwinCase Case { get; set; } = new();
    public TwinGpu Gpu { get; set; } = new();
    public TwinCooling Cooling { get; set; } = new();
    public string FanType { get; set; } = "infinity";
    public List<TwinFan> Fans { get; set; } =
    [
        new() { Pos = "side", Dir = "in" }, new() { Pos = "side", Dir = "in" }, new() { Pos = "rear", Dir = "out" },
        new() { Pos = "top", Dir = "out" }, new() { Pos = "top", Dir = "out" },
    ];
    public TwinRam Ram { get; set; } = new();
    public bool Ledbars { get; set; } = true;
}
public sealed class TwinCase { public string Style { get; set; } = "panorama"; public string Color { get; set; } = "#121317"; public double Glass { get; set; } = 0.15; }
public sealed class TwinGpu { public string Mount { get; set; } = "horizontal"; }
public sealed class TwinCooling { public string Type { get; set; } = "aio"; public int Radiator { get; set; } = 240; public string RadPos { get; set; } = "top"; }
public sealed class TwinFan
{
    public string Pos { get; set; } = "side";
    public int Size { get; set; } = 120;
    public string Dir { get; set; } = "in";
    /// <summary>null = globaler Lüftertyp</summary>
    public string? Type { get; set; }
}
public sealed class TwinRam { public int Count { get; set; } = 2; }

public static class TwinVisualRules
{
    public static readonly string[] Styles = ["panorama", "tower", "compact"];
    public static readonly string[] FanTypes = ["infinity", "classic", "dual", "bladeglow", "minimal", "lcd"];
    public static readonly string[] FanPositions = ["side", "front", "rear", "top"];
    private static readonly JsonSerializerOptions Canon = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };

    /// <summary>Prüft und begrenzt alle Werte. Liefert eine Liste verständlicher Fehler (leer = gültig).</summary>
    public static List<string> Validate(TwinVisual v)
    {
        var e = new List<string>();
        if (!Styles.Contains(v.Case.Style)) e.Add("Unbekannte Gehäuseform.");
        if (!System.Text.RegularExpressions.Regex.IsMatch(v.Case.Color ?? "", "^#[0-9a-fA-F]{6}$")) e.Add("Gehäusefarbe als #RRGGBB angeben.");
        if (v.Case.Glass is < 0 or > 1 || double.IsNaN(v.Case.Glass)) e.Add("Glastönung muss zwischen 0 und 1 liegen.");
        if (v.Gpu.Mount is not ("horizontal" or "vertical")) e.Add("GPU-Montage: horizontal oder vertikal.");
        if (v.Cooling.Type is not ("aio" or "air")) e.Add("Kühlung: AIO oder Luft.");
        if (v.Cooling.Radiator is not (240 or 280 or 360)) e.Add("Radiatorgröße: 240, 280 oder 360 mm.");
        if (v.Cooling.RadPos is not ("top" or "front")) e.Add("Radiator: oben oder vorne.");
        if (v.Cooling.RadPos == "front" && v.Case.Style == "panorama") e.Add("Im Panoramagehäuse ist vorne Glas – der Radiator sitzt oben.");
        if (!FanTypes.Contains(v.FanType)) e.Add("Unbekannter Lüftertyp.");
        if (v.Fans.Count > 10) e.Add("Höchstens 10 Lüfter.");
        foreach (var f in v.Fans)
        {
            if (!FanPositions.Contains(f.Pos)) { e.Add($"Unbekannte Lüfterposition „{f.Pos}“."); break; }
            if (f.Size is not (120 or 140)) { e.Add("Lüftergröße: 120 oder 140 mm."); break; }
            if (f.Dir is not ("in" or "out")) { e.Add("Lüfterrichtung: Einblasen oder Ausblasen."); break; }
            if (f.Type is not null && !FanTypes.Contains(f.Type)) { e.Add("Unbekannter Lüftertyp."); break; }
        }
        if (v.Case.Style == "panorama" && v.Fans.Any(f => f.Pos == "front")) e.Add("Im Panoramagehäuse sitzen die Ansauglüfter seitlich, nicht vorne.");
        if (v.Case.Style != "panorama" && v.Fans.Any(f => f.Pos == "side")) e.Add("Seitliche Lüfter gibt es nur im Panoramagehäuse.");
        if (v.Fans.Count(f => f.Pos is "side" or "front") > 3) e.Add("Höchstens 3 Ansauglüfter.");
        if (v.Fans.Count(f => f.Pos == "rear") > 1) e.Add("Höchstens 1 Lüfter hinten.");
        if (v.Fans.Count(f => f.Pos == "top") > 3) e.Add("Höchstens 3 Lüfter oben.");
        if (v.Ram.Count is not (2 or 4)) e.Add("2 oder 4 RAM-Module.");
        return e;
    }

    /// <summary>Konfiguration im Format des Renderskripts (case.py --config).</summary>
    public static string ToRenderJson(TwinVisual v) => JsonSerializer.Serialize(new
    {
        @case = new { style = v.Case.Style, color = v.Case.Color.ToLowerInvariant(), glass = Math.Round(v.Case.Glass, 2) },
        gpu = new { mount = v.Gpu.Mount },
        cooling = new { type = v.Cooling.Type, radiator = v.Cooling.Radiator, radPos = v.Cooling.RadPos },
        fanType = v.FanType,
        fans = v.Fans.Select(f => new { pos = f.Pos, size = f.Size, dir = f.Dir, type = f.Type }),
        ram = new { count = v.Ram.Count },
        ledbars = v.Ledbars,
    }, Canon);

    /// <summary>Render-Schlüssel: nur, was die gerenderten Bilder verändert. Farben der RGB-Szenen und Sensorzuordnungen gehören nicht dazu.</summary>
    public static string Key(TwinVisual v, string rendererVersion)
    {
        var h = SHA256.HashData(Encoding.UTF8.GetBytes(rendererVersion + "\n" + ToRenderJson(v)));
        return Convert.ToHexString(h, 0, 8).ToLowerInvariant();
    }

    public static TwinVisual Clone(TwinVisual v) => JsonSerializer.Deserialize<TwinVisual>(JsonSerializer.Serialize(v))!;
}
