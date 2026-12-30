namespace Rok1n.Core.Rgb;

/// <summary>
/// Echte Tastenpositionen (ISO, volle Größe, 1 Einheit = eine Standardtaste) anhand der OpenRGB-Tastennamen.
/// OpenRGB liefert für Tastaturen nur ein Raster mit leeren Spalten; damit sähe die Tastatur verzerrt aus
/// und räumliche Effekte liefen ungleichmäßig. Tasten, die hier nicht stehen, bleiben an ihrer Rasterposition.
/// </summary>
public static class KeyboardLayout
{
    public const double W = 22.5, H = 6.5;
    public readonly record struct Key(double X, double Y, double Wd, double Ht);

    private static readonly Dictionary<string, Key> Map = Build();

    private static Dictionary<string, Key> Build()
    {
        var m = new Dictionary<string, Key>(StringComparer.OrdinalIgnoreCase);
        void K(string n, double x, double y, double w = 1, double h = 1) { m[n] = new Key(x, y, w, h); }
        // Reihe 0
        K("Escape", 0, 0);
        for (int i = 0; i < 4; i++) { K($"F{i + 1}", 2 + i, 0); K($"F{i + 5}", 6.5 + i, 0); K($"F{i + 9}", 11 + i, 0); }
        K("Print Screen", 15.25, 0); K("Scroll Lock", 16.25, 0); K("Pause/Break", 17.25, 0); K("Pause", 17.25, 0);
        // Reihe 1
        K("`", 0, 1.5);
        for (int i = 1; i <= 9; i++) K(i.ToString(), i, 1.5);
        K("0", 10, 1.5); K("-", 11, 1.5); K("=", 12, 1.5); K("Backspace", 13, 1.5, 2);
        K("Insert", 15.25, 1.5); K("Home", 16.25, 1.5); K("Page Up", 17.25, 1.5);
        K("Num Lock", 18.5, 1.5); K("Number Pad /", 19.5, 1.5); K("Number Pad *", 20.5, 1.5); K("Number Pad -", 21.5, 1.5);
        // Reihe 2
        K("Tab", 0, 2.5, 1.5);
        var q = "QWERTYUIOP"; for (int i = 0; i < q.Length; i++) K(q[i].ToString(), 1.5 + i, 2.5);
        K("[", 11.5, 2.5); K("]", 12.5, 2.5); K("\\ (ANSI)", 13.5, 2.5, 1.5);
        K("Delete", 15.25, 2.5); K("End", 16.25, 2.5); K("Page Down", 17.25, 2.5);
        K("Number Pad 7", 18.5, 2.5); K("Number Pad 8", 19.5, 2.5); K("Number Pad 9", 20.5, 2.5); K("Number Pad +", 21.5, 2.5, 1, 2);
        // Reihe 3
        K("Caps Lock", 0, 3.5, 1.75);
        var a = "ASDFGHJKL"; for (int i = 0; i < a.Length; i++) K(a[i].ToString(), 1.75 + i, 3.5);
        K(";", 10.75, 3.5); K("'", 11.75, 3.5); K("#", 12.75, 3.5); K("# (ISO)", 12.75, 3.5); K("Enter", 13.75, 3.5, 1.25);
        K("Number Pad 4", 18.5, 3.5); K("Number Pad 5", 19.5, 3.5); K("Number Pad 6", 20.5, 3.5);
        // Reihe 4
        K("Left Shift", 0, 4.5, 1.25); K("\\ (ISO)", 1.25, 4.5);
        var z = "ZXCVBNM"; for (int i = 0; i < z.Length; i++) K(z[i].ToString(), 2.25 + i, 4.5);
        K(",", 9.25, 4.5); K(".", 10.25, 4.5); K("/", 11.25, 4.5); K("Right Shift", 12.25, 4.5, 2.75);
        K("Up Arrow", 16.25, 4.5);
        K("Number Pad 1", 18.5, 4.5); K("Number Pad 2", 19.5, 4.5); K("Number Pad 3", 20.5, 4.5); K("Number Pad Enter", 21.5, 4.5, 1, 2);
        // Reihe 5
        K("Left Control", 0, 5.5, 1.25); K("Left Windows", 1.25, 5.5, 1.25); K("Left Alt", 2.5, 5.5, 1.25); K("Space", 3.75, 5.5, 6.25);
        K("Right Alt", 10, 5.5, 1.25); K("Right Fn", 11.25, 5.5, 1.25); K("Right Windows", 11.25, 5.5, 1.25); K("Menu", 12.5, 5.5, 1.25); K("Right Control", 13.75, 5.5, 1.25);
        K("Left Arrow", 15.25, 5.5); K("Down Arrow", 16.25, 5.5); K("Right Arrow", 17.25, 5.5);
        K("Number Pad 0", 18.5, 5.5, 2); K("Number Pad .", 20.5, 5.5);
        return m;
    }

    /// <summary>Deutsche Tastennamen (Simulation) → OpenRGB-Namen nach US-Position.</summary>
    private static readonly Dictionary<string, string> De = new()
    {
        ["Esc"] = "Escape", ["Druck"] = "Print Screen", ["Rollen"] = "Scroll Lock", ["^"] = "`", ["ß"] = "-", ["´"] = "=", ["Rück"] = "Backspace",
        ["Einfg"] = "Insert", ["Pos1"] = "Home", ["BildAuf"] = "Page Up", ["Num"] = "Num Lock", ["Num /"] = "Number Pad /", ["Num *"] = "Number Pad *", ["Num -"] = "Number Pad -",
        ["Ü"] = "[", ["+"] = "]", ["Entf"] = "Delete", ["Ende"] = "End", ["BildAb"] = "Page Down", ["Num 7"] = "Number Pad 7", ["Num 8"] = "Number Pad 8", ["Num 9"] = "Number Pad 9", ["Num +"] = "Number Pad +",
        ["Feststell"] = "Caps Lock", ["Ö"] = ";", ["Ä"] = "'", ["Num 4"] = "Number Pad 4", ["Num 5"] = "Number Pad 5", ["Num 6"] = "Number Pad 6",
        ["Umschalt"] = "Left Shift", ["<"] = "\\ (ISO)", ["Y"] = "Z", ["Z"] = "Y", ["-"] = "/", ["Umschalt R"] = "Right Shift", ["Hoch"] = "Up Arrow",
        ["Num 1"] = "Number Pad 1", ["Num 2"] = "Number Pad 2", ["Num 3"] = "Number Pad 3", ["Num Enter"] = "Number Pad Enter",
        ["Strg"] = "Left Control", ["Win"] = "Left Windows", ["Alt"] = "Left Alt", ["Leertaste"] = "Space", ["AltGr"] = "Right Alt", ["Fn"] = "Right Fn", ["Menü"] = "Menu", ["Strg R"] = "Right Control",
        ["Links"] = "Left Arrow", ["Runter"] = "Down Arrow", ["Rechts"] = "Right Arrow", ["Num 0"] = "Number Pad 0", ["Num ,"] = "Number Pad .",
    };

    public static Key? Find(string ledName, bool german = false)
    {
        var n = ledName.StartsWith("Key: ", StringComparison.Ordinal) ? ledName[5..] : ledName;
        if (german && De.TryGetValue(n, out var en)) n = en;
        return Map.TryGetValue(n, out var k) ? k : null;
    }

    /// <summary>Positionen (Mitte, Breite, Höhe – relativ 0..1) für eine Tastaturzone; null, wenn zu wenige Tasten bekannt sind.</summary>
    public static (double u, double v, double w, double h)[]? Place(IReadOnlyList<string> names, (double u, double v)[] grid)
    {
        var german = names.Any(n => n == "Key: Leertaste");
        var found = names.Select(n => Find(n, german)).ToArray();
        if (found.Count(k => k is not null) < Math.Max(20, names.Count * 0.6)) return null;
        var used = new HashSet<(double, double)>();
        var res = new (double, double, double, double)[names.Count];
        var extra = new List<int>();
        // ISO-Tastaturen (z. B. HyperX Alloy Origins DE) melden auch die LEDs der ANSI-\- und ABNT-/-Position,
        // obwohl dort keine Taste sitzt. Diese LEDs werden nicht als Taste gezeigt (Breite −1 = „ohne Taste“).
        bool iso = names.Any(n => n.EndsWith("\\ (ISO)", StringComparison.Ordinal)) && names.Any(n => n.EndsWith(": #", StringComparison.Ordinal) || n.EndsWith("# (ISO)", StringComparison.Ordinal));
        bool hasAbnt = !iso && names.Any(n => n.Contains("ABNT", StringComparison.OrdinalIgnoreCase));
        for (int i = 0; i < names.Count; i++)
        {
            if (iso && (names[i].Contains("ABNT", StringComparison.OrdinalIgnoreCase) || names[i].EndsWith("\\ (ANSI)", StringComparison.Ordinal)))
            { res[i] = (0, 0, -1, -1); continue; }
            if (iso && found[i] is { } ke && names[i].EndsWith(": Enter", StringComparison.Ordinal) && used.Add((ke.X, ke.Y)))
            { res[i] = ((13.75 + 0.625) / W, (2.5 + 1) / (H + 1), 1.25 / W, 2 / (H + 1)); continue; }   // ISO-Enter über zwei Reihen
            if (found[i] is { } k && used.Add((k.X, k.Y)))
            {
                var kx = k.X; var kw = k.Wd;
                if (hasAbnt && names[i].EndsWith("Right Shift", StringComparison.OrdinalIgnoreCase)) { kx += 1; kw -= 1; }
                res[i] = ((kx + kw / 2) / W, (k.Y + k.Ht / 2) / (H + 1), kw / W, k.Ht / (H + 1));
            }
            else if (names[i].Contains("ABNT", StringComparison.OrdinalIgnoreCase) && used.Add((12.25, 4.5)))
                res[i] = ((12.25 + 0.5) / W, 5.0 / (H + 1), 1 / W, 1 / (H + 1));
            else extra.Add(i);
        }
        // unbekannte oder doppelte Tasten: eigene Reihe unter der Tastatur, damit sie sichtbar und anklickbar bleiben
        for (int j = 0; j < extra.Count; j++) res[extra[j]] = ((0.5 + j * 1.1) / W, (H + 0.5) / (H + 1), 1 / W, 0.8 / (H + 1));
        return res;
    }
}
