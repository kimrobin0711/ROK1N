namespace Rok1n.Core.Rgb;

/// <summary>
/// Einrichtung eines ARGB-Kanals mit Lüftern (z. B. JRAINBOW1): wie viele Lüfter, wie viele LEDs je Lüfter, Richtung, Startpunkt.
/// Dient nur der Darstellung und den Licht-Effekten – an Lüfterdrehzahlen ändert das nichts.
/// </summary>
public sealed class FanChannelConfig
{
    public string DeviceId { get; set; } = "";
    public string Zone { get; set; } = "";
    public int FanCount { get; set; } = 3;
    public int LedsPerFan { get; set; } = 8;
    /// <summary>Lichtlauf gegen den Uhrzeigersinn.</summary>
    public bool CounterClockwise { get; set; }
    /// <summary>LED-Versatz: welche LED oben (12 Uhr) sitzt.</summary>
    public int StartOffset { get; set; }
    /// <summary>Lüfter in umgekehrter Reihenfolge verkabelt.</summary>
    public bool ReverseOrder { get; set; }
    /// <summary>Hub spiegelt: alle Lüfter zeigen dieselben LEDs (nicht einzeln steuerbar).</summary>
    public bool Mirrored { get; set; }
    /// <summary>front | top | rear | bottom | side | cooler | radiator</summary>
    public string Position { get; set; } = "front";
}

/// <summary>Geometrie je LED inklusive Lüfter-Zuordnung (für Ring-Effekte).</summary>
public readonly record struct LedGeo(double U, double V, int Fan, int Fans, double Ring);

public static class FanGeometry
{
    /// <summary>LED-Geometrie eines Geräts; konfigurierte Lüfter-Kanäle werden als Lüfterringe nebeneinander bzw. untereinander gelegt.</summary>
    public static LedGeo[] Layout(RgbDevice d, IReadOnlyList<FanChannelConfig> cfgs, double w = 1, double h = 1)
    {
        var res = new LedGeo[d.Leds.Count];
        for (int i = 0; i < d.Leds.Count; i++) res[i] = new LedGeo(d.Leds[i].U, d.Leds[i].V, -1, 0, double.NaN);
        var mine = cfgs.Where(c => c.DeviceId == d.Id).ToList();
        if (mine.Count == 0) return res;
        var zones = d.Zones.Where(z => z.Count > 0).ToList();
        for (int zi = 0; zi < d.Zones.Count; zi++)
        {
            var z = d.Zones[zi];
            var c = mine.FirstOrDefault(x => x.Zone == z.Name);
            if (c is null || z.Count == 0) continue;
            var lpf = Math.Max(1, c.LedsPerFan);
            var fans = Math.Max(1, c.FanCount);
            // Band dieses Kanals im Gerät (wie in RgbGeometry: Zonen untereinander)
            double v0 = (double)zi / d.Zones.Count, v1 = (double)(zi + 1) / d.Zones.Count;
            var vertical = c.Position is "front" or "rear" or "radiator" or "side";
            for (int k = 0; k < z.Count; k++)
            {
                var fan = c.Mirrored ? 0 : Math.Min(fans - 1, k / lpf);
                var idxInFan = c.Mirrored ? k % lpf : k - fan * lpf;
                if (c.ReverseOrder && !c.Mirrored) fan = fans - 1 - fan;
                var ring = ((idxInFan + c.StartOffset) % lpf + lpf) % lpf / (double)lpf;
                if (c.CounterClockwise) ring = (1 - ring) % 1;
                // Lüfter nebeneinander (oben/unten) bzw. untereinander (vorne/hinten)
                // Kreise in echten Zentimetern (Gerätebreite w, -tiefe h), damit Ringe rund bleiben
                double cu, cv, rp;
                if (vertical) { cu = 0.5; cv = v0 + (v1 - v0) * (fan + 0.5) / fans; rp = Math.Min((v1 - v0) / fans * h, w) * 0.42; }
                else { cu = (fan + 0.5) / fans; cv = (v0 + v1) / 2; rp = Math.Min(w / fans, (v1 - v0) * h) * 0.42; }
                var a = ring * Math.PI * 2 - Math.PI / 2;
                res[z.Start + k] = new LedGeo(Math.Round(cu + Math.Cos(a) * rp / Math.Max(1e-6, w), 4), Math.Round(cv + Math.Sin(a) * rp / Math.Max(1e-6, h), 4), fan, fans, ring);
            }
        }
        return res;
    }
}

/// <summary>
/// Tastendrücke für reaktive Effekte. Gespeichert wird nur, WELCHE Taste-Position wann gedrückt wurde – nie Text,
/// nur im Arbeitsspeicher, nur wenige Sekunden (Heatmap: nur Zähler je Taste, langsam abklingend). Keine Übertragung.
/// </summary>
public sealed class KeyActivity
{
    public readonly record struct Press(string Key, double T);
    private readonly object _l = new();
    private readonly Queue<Press> _recent = new();
    private readonly Dictionary<string, double> _heat = [];
    private double _heatT;

    public void Add(string key, double t)
    {
        lock (_l)
        {
            _recent.Enqueue(new Press(key, t));
            while (_recent.Count > 48) _recent.Dequeue();
            Decay(t);
            _heat[key] = _heat.GetValueOrDefault(key) + 1;
        }
    }

    public Press[] Recent(double now, double maxAge = 6)
    {
        lock (_l)
        {
            while (_recent.Count > 0 && now - _recent.Peek().T > maxAge) _recent.Dequeue();
            return [.. _recent];
        }
    }

    /// <summary>Heatmap-Werte 0..1 (Halbwertszeit 45 s).</summary>
    public Dictionary<string, double> Heat(double now)
    {
        lock (_l)
        {
            Decay(now);
            var max = _heat.Count > 0 ? Math.Max(4, _heat.Values.Max()) : 1;
            return _heat.ToDictionary(k => k.Key, k => Math.Min(1, k.Value / max));
        }
    }

    private void Decay(double now)
    {
        var dt = now - _heatT; _heatT = now;
        if (dt <= 0) return;
        var f = Math.Pow(0.5, dt / 45);
        foreach (var k in _heat.Keys.ToList()) { var v = _heat[k] * f; if (v < 0.05) _heat.Remove(k); else _heat[k] = v; }
    }

    public void Clear() { lock (_l) { _recent.Clear(); _heat.Clear(); } }
}

/// <summary>Scancode (Set 1, positionsbezogen) → OpenRGB-Tastenname. Unabhängig vom Tastaturlayout: es zählt die Position.</summary>
public static class KeyNames
{
    private static readonly Dictionary<int, string> Map = new()
    {
        [0x01] = "Escape", [0x3B] = "F1", [0x3C] = "F2", [0x3D] = "F3", [0x3E] = "F4", [0x3F] = "F5", [0x40] = "F6", [0x41] = "F7", [0x42] = "F8", [0x43] = "F9", [0x44] = "F10", [0x57] = "F11", [0x58] = "F12",
        [0x29] = "`", [0x02] = "1", [0x03] = "2", [0x04] = "3", [0x05] = "4", [0x06] = "5", [0x07] = "6", [0x08] = "7", [0x09] = "8", [0x0A] = "9", [0x0B] = "0", [0x0C] = "-", [0x0D] = "=", [0x0E] = "Backspace",
        [0x0F] = "Tab", [0x10] = "Q", [0x11] = "W", [0x12] = "E", [0x13] = "R", [0x14] = "T", [0x15] = "Y", [0x16] = "U", [0x17] = "I", [0x18] = "O", [0x19] = "P", [0x1A] = "[", [0x1B] = "]", [0x2B] = "#",
        [0x3A] = "Caps Lock", [0x1E] = "A", [0x1F] = "S", [0x20] = "D", [0x21] = "F", [0x22] = "G", [0x23] = "H", [0x24] = "J", [0x25] = "K", [0x26] = "L", [0x27] = ";", [0x28] = "'", [0x1C] = "Enter",
        [0x2A] = "Left Shift", [0x56] = "\\ (ISO)", [0x2C] = "Z", [0x2D] = "X", [0x2E] = "C", [0x2F] = "V", [0x30] = "B", [0x31] = "N", [0x32] = "M", [0x33] = ",", [0x34] = ".", [0x35] = "/", [0x36] = "Right Shift",
        [0x1D] = "Left Control", [0x38] = "Left Alt", [0x39] = "Space",
        [0x46] = "Scroll Lock", [0x45] = "Num Lock",
        [0x47] = "Number Pad 7", [0x48] = "Number Pad 8", [0x49] = "Number Pad 9", [0x4A] = "Number Pad -", [0x4B] = "Number Pad 4", [0x4C] = "Number Pad 5", [0x4D] = "Number Pad 6", [0x4E] = "Number Pad +",
        [0x4F] = "Number Pad 1", [0x50] = "Number Pad 2", [0x51] = "Number Pad 3", [0x52] = "Number Pad 0", [0x53] = "Number Pad .", [0x37] = "Number Pad *",
    };
    // Erweiterte Tasten (E0-Präfix)
    private static readonly Dictionary<int, string> Ext = new()
    {
        [0x1D] = "Right Control", [0x38] = "Right Alt", [0x5B] = "Left Windows", [0x5C] = "Right Windows", [0x5D] = "Menu",
        [0x52] = "Insert", [0x47] = "Home", [0x49] = "Page Up", [0x53] = "Delete", [0x4F] = "End", [0x51] = "Page Down",
        [0x48] = "Up Arrow", [0x4B] = "Left Arrow", [0x50] = "Down Arrow", [0x4D] = "Right Arrow",
        [0x35] = "Number Pad /", [0x1C] = "Number Pad Enter", [0x37] = "Print Screen",
    };
    public static string? FromScanCode(int make, bool extended) => (extended ? Ext : Map).TryGetValue(make, out var n) ? n : make == 0x45 && extended ? "Num Lock" : null;

    /// <summary>Alternative Schreibweisen, die OpenRGB-Treiber verwenden.</summary>
    private static readonly Dictionary<string, string[]> Aliases = new()
    {
        ["\\ (ISO)"] = ["\\ (ISO)", "Key: \\ (ISO)", "\\"], ["#"] = ["#", "# (ISO)", "\\ (ANSI)", "\\"], ["Left Windows"] = ["Left Windows", "Left Win", "Windows", "Win"],
        ["Menu"] = ["Menu", "Context", "Menü"], ["Right Alt"] = ["Right Alt", "AltGr"], ["Print Screen"] = ["Print Screen", "PrtSc", "Druck"], ["Number Pad Enter"] = ["Number Pad Enter", "Number Pad Return", "Num Enter"],
        // deutsche Bezeichnungen (z. B. Simulation)
        ["Escape"] = ["Escape", "Esc"], ["Space"] = ["Space", "Leertaste"], ["Left Shift"] = ["Left Shift", "Umschalt"], ["Right Shift"] = ["Right Shift", "Umschalt R"],
        ["Backspace"] = ["Backspace", "Rück"], ["Caps Lock"] = ["Caps Lock", "Feststell"], ["Left Control"] = ["Left Control", "Strg"], ["Right Control"] = ["Right Control", "Strg R"],
        ["Left Alt"] = ["Left Alt", "Alt"], ["Up Arrow"] = ["Up Arrow", "Hoch"], ["Down Arrow"] = ["Down Arrow", "Runter"], ["Left Arrow"] = ["Left Arrow", "Links"], ["Right Arrow"] = ["Right Arrow", "Rechts"],
        ["Insert"] = ["Insert", "Einfg"], ["Delete"] = ["Delete", "Entf"], ["Home"] = ["Home", "Pos1"], ["End"] = ["End", "Ende"], ["Page Up"] = ["Page Up", "BildAuf"], ["Page Down"] = ["Page Down", "BildAb"],
    };

    /// <summary>LED-Index einer Taste im Gerät (über die OpenRGB-Namen „Key: …“), sonst -1.</summary>
    public static int FindLed(RgbDevice d, string key)
    {
        var names = Aliases.TryGetValue(key, out var a) ? a : [key];
        foreach (var n in names)
        {
            var want = n.StartsWith("Key: ") ? n : "Key: " + n;
            var idx = d.Leds.FindIndex(l => string.Equals(l.Name, want, StringComparison.OrdinalIgnoreCase));
            if (idx >= 0) return idx;
        }
        return -1;
    }
}
