using System.Text.Json;

namespace Rok1n.Core.Rgb;

/// <summary>
/// Farbschemas: färbt eine Szene mit einem Klick um. Ablauf und Effekte bleiben gleich; jede in der Szene vorkommende
/// Farbe wird der Reihe nach auf eine Schemafarbe abgebildet (gleiche Farbe → gleiche neue Farbe), dunkle Grundtöne
/// behalten ihre Helligkeit. Telemetrie-Verläufe, gemalte Tasten und Bildschirmfarben bleiben unverändert.
/// </summary>
public static class ColorSchemes
{
    private static readonly HashSet<string> Keep = ["telemetry", "paint", "off", "alert", "screen-ambient", "screen-average"];

    public static List<AmbientLayer> Clone(IEnumerable<AmbientLayer> layers) =>
        JsonSerializer.Deserialize<List<AmbientLayer>>(JsonSerializer.Serialize(layers.ToList())) ?? [];

    public static List<AmbientLayer> Apply(IEnumerable<AmbientLayer> layers, IReadOnlyList<string> scheme)
    {
        var res = Clone(layers);
        var target = scheme.Select(Rgb.FromHex).ToList();
        if (target.Count == 0) return res;
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var l in res)
        {
            if (Keep.Contains(l.Effect)) continue;
            for (int i = 0; i < l.Colors.Count; i++)
            {
                var o = l.Colors[i].ToUpperInvariant();
                if (!map.TryGetValue(o, out var n))
                {
                    var t = target[map.Count % target.Count]; var oc = Rgb.FromHex(o);
                    double vo = Math.Max(oc.R, Math.Max(oc.G, oc.B)) / 255.0, vt = Math.Max(1.0, (double)Math.Max(t.R, Math.Max(t.G, t.B))) / 255.0;
                    // dunkle Grundfarben bleiben dunkel, nur der Farbton wechselt
                    n = (vo < 0.5 ? t.Scale(Math.Max(0.04, vo) / vt) : t).Hex;
                    map[o] = n;
                }
                l.Colors[i] = n;
            }
        }
        return res;
    }
}
