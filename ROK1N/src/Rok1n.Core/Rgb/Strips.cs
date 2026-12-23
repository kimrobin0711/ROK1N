namespace Rok1n.Core.Rgb;

/// <summary>
/// Eine LED-Zone, die als LED-Streifen an einem bestimmten Ort sitzt (z. B. hinter dem Monitor).
/// Nur Darstellung und Lichtverteilung: die Zone selbst und ihre LED-Anzahl kommen aus der Hardware (OpenRGB).
/// </summary>
public sealed class StripConfig
{
    public string DeviceId { get; set; } = "";
    public string Zone { get; set; } = "";
    public string Name { get; set; } = "LED-Streifen";
    /// <summary>monitor (hinter dem Monitor)</summary>
    public string Location { get; set; } = "monitor";
    /// <summary>Kanten in Verkabelungsreihenfolge; LEDs laufen Kante für Kante.</summary>
    public List<StripEdge> Edges { get; set; } = [];
}

/// <summary>Eine Kante des Monitors (von vorn gesehen). Standardrichtung im Uhrzeigersinn:
/// links unten→oben, oben links→rechts, rechts oben→unten, unten rechts→links. Reverse dreht um.</summary>
public sealed class StripEdge
{
    public string Edge { get; set; } = "top";   // left | top | right | bottom
    public int Leds { get; set; }
    public bool Reverse { get; set; }
}

/// <summary>Lage einer Streifen-LED am Monitor: Mx 0 = linker Rand … 1 = rechter Rand, My 0 = oben … 1 = unten.</summary>
public readonly record struct StripPoint(string Edge, double Mx, double My);

public static class StripGeometry
{
    public static readonly string[] EdgeNames = ["left", "top", "right", "bottom"];

    /// <summary>Position jeder LED der Zone (null für LEDs ohne Kante, z. B. wenn die Kanten weniger LEDs ergeben als die Zone hat).</summary>
    public static StripPoint?[] Layout(StripConfig c, int zoneCount)
    {
        var res = new StripPoint?[Math.Max(0, zoneCount)];
        int k = 0;
        foreach (var e in c.Edges)
        {
            var n = Math.Max(0, e.Leds);
            for (int j = 0; j < n && k < res.Length; j++, k++)
            {
                var t = (j + 0.5) / n; if (e.Reverse) t = 1 - t;
                res[k] = e.Edge switch
                {
                    "left" => new StripPoint("left", 0, 1 - t),
                    "right" => new StripPoint("right", 1, t),
                    "bottom" => new StripPoint("bottom", 1 - t, 1),
                    _ => new StripPoint("top", t, 0),
                };
            }
        }
        return res;
    }

    /// <summary>Prüfung einer Konfiguration – liefert verständliche Fehlermeldungen.</summary>
    public static List<string> Validate(StripConfig c, RgbDevice? d)
    {
        var e = new List<string>();
        if (d is null) { e.Add("Gerät nicht gefunden."); return e; }
        var z = d.Zones.FirstOrDefault(x => x.Name == c.Zone);
        if (z is null) e.Add($"Zone „{c.Zone}“ gibt es bei {d.Name} nicht.");
        if (c.Location != "monitor") e.Add("Ort wird nicht unterstützt.");
        if (c.Edges.Count is 0 or > 8) e.Add("Mindestens eine und höchstens acht Kanten angeben.");
        if (c.Edges.Any(x => !EdgeNames.Contains(x.Edge))) e.Add("Unbekannte Kante.");
        if (c.Edges.Any(x => x.Leds is < 1 or > 600)) e.Add("Jede Kante braucht 1 bis 600 LEDs.");
        if (z is not null && c.Edges.Sum(x => x.Leds) > z.Count) e.Add($"Die Kanten ergeben {c.Edges.Sum(x => x.Leds)} LEDs, die Zone hat aber nur {z.Count}. Erst die Zonengröße erhöhen.");
        if (string.IsNullOrWhiteSpace(c.Name) || c.Name.Length > 40) e.Add("Name 1–40 Zeichen.");
        return e;
    }
}
