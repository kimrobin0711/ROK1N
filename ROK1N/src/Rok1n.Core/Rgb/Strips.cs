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
    /// <summary>Zwei Streifen am selben Datensignal (Y-Kabel/Splitter): beide zeigen dasselbe. Die Kanten beschreiben dann
    /// die rechte Hälfte (oben/unten nur von der Mitte bis zum rechten Rand), der zweite Streifen liegt spiegelbildlich links.</summary>
    public bool Mirror { get; set; }
    /// <summary>Art der Spiegelung: lr = links/rechts (Kanten beschreiben die rechte Hälfte), tb = oben und unten gleichlaufend,
    /// tb-rev = oben und unten gegenläufig (Kanten beschreiben den oberen Streifen). Leer + Mirror = lr (ältere Einstellungen).</summary>
    public string MirrorMode { get; set; } = "";
    /// <summary>Weiche Übergänge: Zeitkonstante in ms, mit der jede Streifen-LED ihrer Zielfarbe folgt (0 = aus).
    /// Große, gut sichtbare Lichtflächen an der Wand wirken sonst bei harten Farb- und Helligkeitssprüngen unruhig.</summary>
    public int SmoothMs { get; set; } = 450;
    /// <summary>Helligkeit dieses logischen Geräts (wirkt auf die Ausgabe; bei parallelen Leisten gemeinsam für beide).</summary>
    public double Brightness { get; set; } = 1;
    // Screen Sync für die Leisten
    /// <summary>both | top | bottom – welche Bildkante bei parallelen Leisten oben/unten zählt.</summary>
    public string ScreenEdge { get; set; } = "both";
    /// <summary>Abtasttiefe: Anteil der Bildhöhe/-breite ab Rand (0,02–0,35).</summary>
    public double ScreenDepth { get; set; } = 0.08;
    /// <summary>Räumliche Glättung: Breite des Abtastfensters entlang der Kante (Anteil, 0–0,15).</summary>
    public double ScreenSpread { get; set; } = 0.04;
    /// <summary>Schwarzfilter: dunkler als dieser Anteil gilt als Balken – es wird weiter innen abgetastet (0 = aus).</summary>
    public double BlackFilter { get; set; } = 0.06;
    public double ScreenSaturation { get; set; } = 1.2;
    // Stromgrenze (Schutz von Anschluss und Netzteil); unabhängig von der Zahl adressierbarer LEDs
    /// <summary>Höchster Strom in A für alle physischen LEDs dieses Geräts (0 = keine Begrenzung).</summary>
    public double PowerLimitA { get; set; } = 2.5;
    /// <summary>Strom einer LED bei vollem Weiß in mA (Kolink Umbra Radiant: 1,3 A / 80 LEDs ≈ 16 mA).</summary>
    public double MaPerLed { get; set; } = 16.3;
    /// <summary>Physische Leisten an denselben Daten: 2 bei paralleler Verkabelung, sonst 1.</summary>
    public int Copies => Mirror ? 2 : 1;
    /// <summary>Getrennt: jede Leiste an einem eigenen Anschluss (diese Zone beschreibt nur eine davon).</summary>
    public bool Separate { get; set; }
    public string Wiring => Mirror ? "parallel" : Separate ? "separate" : "serial";
    public string Mode => !Mirror ? "" : MirrorMode is "tb" or "tb-rev" ? MirrorMode : "lr";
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

public static class StripPower
{
    /// <summary>Strom (A) für LEDs bei vollem Weiß je Kanal anteilig; begrenzt bei Bedarf alle LEDs gleichmäßig. Liefert (Strom vorher, Faktor).</summary>
    public static (double amps, double factor) Limit(Rgb[] buf, int start, int count, StripConfig c)
    {
        double sum = 0; int end = Math.Min(buf.Length, start + count);
        for (int i = Math.Max(0, start); i < end; i++) sum += buf[i].R + buf[i].G + buf[i].B;
        var amps = sum / 765.0 * c.MaPerLed / 1000.0 * c.Copies;
        if (c.PowerLimitA <= 0 || amps <= c.PowerLimitA) return (amps, 1);
        var f = c.PowerLimitA / amps;
        for (int i = Math.Max(0, start); i < end; i++) buf[i] = buf[i].Scale(f);
        return (amps, f);
    }
}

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
                    "bottom" => new StripPoint("bottom", c.Mode == "lr" ? 0.5 + 0.5 * (1 - t) : 1 - t, 1),
                    _ => new StripPoint("top", c.Mode == "lr" ? 0.5 + 0.5 * t : t, 0),
                };
            }
        }
        return res;
    }

    /// <summary>Spiegelbild einer LED (zweiter Streifen bei Mirror).</summary>
    public static StripPoint Mirrored(StripPoint p, string mode = "lr") => mode switch
    {
        "tb" => new(p.Edge == "top" ? "bottom" : p.Edge == "bottom" ? "top" : p.Edge, p.Mx, 1 - p.My),
        "tb-rev" => new(p.Edge == "top" ? "bottom" : p.Edge == "bottom" ? "top" : p.Edge == "left" ? "right" : p.Edge == "right" ? "left" : p.Edge, 1 - p.Mx, 1 - p.My),
        _ => new(p.Edge == "left" ? "right" : p.Edge == "right" ? "left" : p.Edge, 1 - p.Mx, p.My),
    };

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
