using System.Globalization;

namespace Rok1n.Core.Rgb;

/// <summary>Eine Farbe (8 Bit je Kanal).</summary>
public readonly record struct Rgb(byte R, byte G, byte B)
{
    public static readonly Rgb Black = new(0, 0, 0);
    public static Rgb FromHex(string? hex)
    {
        if (string.IsNullOrWhiteSpace(hex)) return Black;
        var h = hex.Trim().TrimStart('#');
        if (h.Length == 3) h = string.Concat(h.Select(c => $"{c}{c}"));
        return h.Length == 6 && int.TryParse(h, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var n)
            ? new((byte)(n >> 16), (byte)(n >> 8), (byte)n) : Black;
    }
    public string Hex => $"#{R:X2}{G:X2}{B:X2}";
    public static Rgb Lerp(Rgb a, Rgb b, double t)
    {
        t = Math.Clamp(t, 0, 1);
        return new((byte)Math.Round(a.R + (b.R - a.R) * t), (byte)Math.Round(a.G + (b.G - a.G) * t), (byte)Math.Round(a.B + (b.B - a.B) * t));
    }
    public Rgb Scale(double f) { f = Math.Clamp(f, 0, 1); return new((byte)Math.Round(R * f), (byte)Math.Round(G * f), (byte)Math.Round(B * f)); }
    public static Rgb Hsv(double h, double s, double v)
    {
        h = ((h % 360) + 360) % 360; s = Math.Clamp(s, 0, 1); v = Math.Clamp(v, 0, 1);
        var c = v * s; var x = c * (1 - Math.Abs(h / 60 % 2 - 1)); var m = v - c;
        var (r, g, b) = h < 60 ? (c, x, 0d) : h < 120 ? (x, c, 0d) : h < 180 ? (0d, c, x) : h < 240 ? (0d, x, c) : h < 300 ? (x, 0d, c) : (c, 0d, x);
        return new((byte)Math.Round((r + m) * 255), (byte)Math.Round((g + m) * 255), (byte)Math.Round((b + m) * 255));
    }
}

public enum RgbDeviceType { Motherboard, Ram, Gpu, Cooler, LedStrip, Keyboard, Mouse, Mousemat, Headset, HeadsetStand, Gamepad, Light, Speaker, Virtual, Storage, Case, Microphone, Accessory, Keypad, Fan, Monitor, Unknown }

/// <summary>Wie gut RØK1N ein Gerät steuern kann – nie geraten, sondern aus den gemeldeten Fähigkeiten abgeleitet.</summary>
public enum RgbSupport { Full, Partial, Unsupported, Untested }

/// <summary>Eine LED mit Position innerhalb des Geräts (u, v jeweils 0..1).</summary>
/// <summary>LED mit Position im Gerät (0..1); W/H = Tastengröße (relativ), falls ein echtes Tastaturlayout bekannt ist.</summary>
public sealed record RgbLed(int Index, string Name, string Zone, double U, double V, double W = 0, double H = 0);

/// <param name="Min">kleinste einstellbare Zonengröße (OpenRGB), <param name="Max">größte – beide 0, wenn nicht veränderbar.</param></param>
public sealed record RgbZone(string Name, string Kind, int Start, int Count, int MatrixWidth = 0, int MatrixHeight = 0, int Min = 0, int Max = 0);

public sealed class RgbDevice
{
    public required string Id { get; init; }
    public required string ProviderId { get; init; }
    public required string Name { get; init; }
    public string? Vendor { get; init; }
    public string? Description { get; init; }
    public string? Location { get; init; }
    public RgbDeviceType Type { get; init; }
    public List<RgbLed> Leds { get; init; } = [];
    public List<RgbZone> Zones { get; init; } = [];
    public List<string> Modes { get; init; } = [];
    public string? ActiveMode { get; set; }
    /// <summary>Echtzeit-Modus ohne Speichern in den Gerätespeicher („Direct“) vorhanden.</summary>
    public bool DirectCapable { get; init; }
    public bool HasBrightness { get; init; }
    public RgbSupport Support { get; init; }
    public string? SupportNote { get; init; }
    public bool Simulated { get; init; }
    /// <summary>Höchste sinnvolle Aktualisierungsrate (Schutz für langsame Controller).</summary>
    public int MaxFps { get; init; } = 30;
    /// <summary>Hinweis, wenn ein Kanal mehrere Lüfter nur spiegelt (z. B. über einen Hub).</summary>
    public string? MirrorNote { get; init; }
    /// <summary>Index beim Anbieter (z. B. Controller-Index bei OpenRGB). Ändert sich nach einem Neuscan.</summary>
    public int ProviderIndex { get; set; }
}

/// <summary>Verteilt LEDs anhand ihrer Zonen auf die Gerätefläche – ohne erfundene Koordinaten: Matrix aus dem Gerät, sonst Linie/Ring.</summary>
public static class RgbGeometry
{
    public sealed record ZoneInput(string Name, string Kind, int Count, int MatrixW, int MatrixH, uint[]? Matrix, int Min = 0, int Max = 0);

    public static List<RgbLed> Layout(RgbDeviceType type, IReadOnlyList<ZoneInput> zones, Func<int, string> ledName)
    {
        var leds = new List<RgbLed>();
        var total = zones.Count;
        var start = 0;
        for (int zi = 0; zi < zones.Count; zi++)
        {
            var z = zones[zi];
            // Band innerhalb des Geräts: mehrere Zonen untereinander
            double v0 = total == 1 ? 0 : (double)zi / total, v1 = total == 1 ? 1 : (double)(zi + 1) / total;
            var pos = new (double u, double v)[z.Count];
            if (z.Kind == "matrix" && z.Matrix is { } m && z.MatrixW > 0 && z.MatrixH > 0)
            {
                for (int i = 0; i < z.Count; i++) pos[i] = (double.NaN, double.NaN);
                for (int r = 0; r < z.MatrixH; r++)
                    for (int c = 0; c < z.MatrixW; c++)
                    {
                        var idx = m[r * z.MatrixW + c];
                        if (idx == uint.MaxValue || idx >= (uint)z.Count) continue;
                        pos[idx] = ((c + 0.5) / z.MatrixW, v0 + (v1 - v0) * (r + 0.5) / z.MatrixH);
                    }
                // LEDs ohne Matrixplatz: unten aufreihen
                var missing = Enumerable.Range(0, z.Count).Where(i => double.IsNaN(pos[i].u)).ToList();
                for (int j = 0; j < missing.Count; j++) pos[missing[j]] = ((j + 0.5) / Math.Max(1, missing.Count), v1 - 0.02);
            }
            else if (z.Count == 1 || z.Kind == "single")
            {
                for (int i = 0; i < z.Count; i++) pos[i] = ((i + 0.5) / z.Count, (v0 + v1) / 2);
            }
            else if (type is RgbDeviceType.Mousemat || IsRingZone(type, z.Name))
            {
                // Mauspad: umlaufend an der Kante; Lüfter/Kühler: Ring
                for (int i = 0; i < z.Count; i++)
                {
                    var t = (double)i / z.Count;
                    pos[i] = type is RgbDeviceType.Mousemat ? Perimeter(t, v0, v1) : (0.5 + 0.42 * Math.Cos(t * Math.PI * 2 - Math.PI / 2), (v0 + v1) / 2 + (v1 - v0) * 0.42 * Math.Sin(t * Math.PI * 2 - Math.PI / 2));
                }
            }
            else
            {
                for (int i = 0; i < z.Count; i++) pos[i] = ((i + 0.5) / z.Count, (v0 + v1) / 2);
            }
            if (type is RgbDeviceType.Keyboard or RgbDeviceType.Keypad && z.Kind == "matrix" && total == 1
                && KeyboardLayout.Place(Enumerable.Range(start, z.Count).Select(ledName).ToList(), pos) is { } kl)
            {
                for (int i = 0; i < z.Count; i++) leds.Add(new RgbLed(start + i, ledName(start + i), z.Name, Math.Round(kl[i].u, 4), Math.Round(kl[i].v, 4), Math.Round(kl[i].w, 4), Math.Round(kl[i].h, 4)));
                start += z.Count; continue;
            }
            for (int i = 0; i < z.Count; i++) leds.Add(new RgbLed(start + i, ledName(start + i), z.Name, Math.Round(pos[i].u, 4), Math.Round(pos[i].v, 4)));
            start += z.Count;
        }
        return leds;
    }

    private static bool IsRingZone(RgbDeviceType type, string zone) =>
        type is RgbDeviceType.Fan or RgbDeviceType.Cooler || zone.Contains("fan", StringComparison.OrdinalIgnoreCase) || zone.Contains("lüfter", StringComparison.OrdinalIgnoreCase) || zone.Contains("ring", StringComparison.OrdinalIgnoreCase);

    /// <summary>Punkt auf dem Rechteckrand (im Uhrzeigersinn, oben links beginnend).</summary>
    private static (double u, double v) Perimeter(double t, double v0, double v1)
    {
        const double w = 1; var h = v1 - v0; var p = 2 * (w + h); var d = t * p;
        if (d < w) return (d, v0);
        d -= w; if (d < h) return (1, v0 + d);
        d -= h; if (d < w) return (1 - d, v1);
        d -= w; return (0, v1 - d);
    }
}

// ------------------------- Einstellungen, Szenen, Ebenen -------------------------

public sealed class GradStop { public double Value { get; set; } public string Color { get; set; } = "#00E5FF"; }

public sealed class AmbientLayer
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8];
    public string Name { get; set; } = "";
    public string Effect { get; set; } = "static";
    public bool Enabled { get; set; } = true;
    public bool Solo { get; set; }
    public double Opacity { get; set; } = 1;
    /// <summary>normal | add | multiply | screen | max</summary>
    public string Blend { get; set; } = "normal";
    /// <summary>Gerätemaske (null = alle Geräte).</summary>
    public List<string>? Devices { get; set; }
    public List<string> Colors { get; set; } = ["#00E5FF"];
    /// <summary>Grundlicht (0..0,6): diese Ebene leuchtet mindestens so hell in der Grundfarbe – z. B. ruhiges Licht unter einem Equalizer.</summary>
    public double Base { get; set; }
    public string? BaseColor { get; set; }
    public double Speed { get; set; } = 1;
    public double Size { get; set; } = 1;
    public double Direction { get; set; }
    public double Brightness { get; set; } = 1;
    /// <summary>Lüfter-Effekte: Lichtgeschwindigkeit folgt der gemessenen Gehäuselüfter-Drehzahl.</summary>
    public bool RpmSync { get; set; }
    // Telemetrie
    public string? Metric { get; set; }
    public List<GradStop>? Stops { get; set; }
    /// <summary>fill (ganze Fläche) | bar (Balken entlang der Gerätebreite)</summary>
    public string Display { get; set; } = "fill";
    public double Smoothing { get; set; } = 1.5;
    // Einzelne LEDs (Tasten): Geräte-ID → LED-Index → Farbe
    public Dictionary<string, Dictionary<int, string>>? Paint { get; set; }
    /// <summary>LED-Maske: Ebene wirkt nur auf diese LEDs (Geräte-ID → LED-Indizes), z. B. Funktionstasten.</summary>
    public Dictionary<string, List<int>>? LedMask { get; set; }
    /// <summary>Lauflicht: LED-Indizes in der gewünschten Reihenfolge (Effekt „sequence“).</summary>
    public List<int>? Sequence { get; set; }
    /// <summary>Kennung für Ebenen der Schnellsteuerung (Ziel: „all“ oder Geräte-ID).</summary>
    public string? Quick { get; set; }
}

public sealed class AmbientScene
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public bool Builtin { get; set; }
    public string? Description { get; set; }
    public double Brightness { get; set; } = 1;
    public List<AmbientLayer> Layers { get; set; } = [];
    /// <summary>Gaming | Atmosphäre | Minimal | Daten | Eigene</summary>
    public string? Category { get; set; }
    /// <summary>Bei ungespeicherter Live-Steuerung: Szene, von der aus geändert wurde.</summary>
    public string? Origin { get; set; }
    /// <summary>Gewähltes Farbschema (nur Anzeige) und die Ebenen vor dem Umfärben – damit „Original“ zurückführt.</summary>
    public string? Scheme { get; set; }
    public List<AmbientLayer>? SchemeBase { get; set; }
}

public sealed class GameRule
{
    /// <summary>Teil des Spielnamens (ohne Groß-/Kleinschreibung), z. B. „Flight Simulator“.</summary>
    public string Match { get; set; } = "";
    public string Scene { get; set; } = "gaming-reactor";
    public bool Enabled { get; set; } = true;
}

public sealed class DevicePlacement
{
    public double X { get; set; }
    public double Y { get; set; }
    public double W { get; set; }
    public double H { get; set; }
    public bool Enabled { get; set; } = true;
    /// <summary>Drehung auf dem Tisch in Grad (um die Gerätemitte, im Uhrzeigersinn).</summary>
    public double Rot { get; set; }

    /// <summary>Tischposition eines Punkts (u, v relativ 0..1) – berücksichtigt die Drehung.</summary>
    public (double X, double Y) At(double u, double v)
    {
        double lx = (u - 0.5) * W, ly = (v - 0.5) * H;
        if (Rot == 0) return (X + W / 2 + lx, Y + H / 2 + ly);
        var a = Rot * Math.PI / 180; double c = Math.Cos(a), sn = Math.Sin(a);
        return (X + W / 2 + lx * c - ly * sn, Y + H / 2 + lx * sn + ly * c);
    }
}

/// <summary>Gespeichertes Schreibtischlayout (Positionen, Größen und Drehungen aller Geräte).</summary>
public sealed class DeskLayout
{
    public string Name { get; set; } = "";
    public Dictionary<string, DevicePlacement> Layout { get; set; } = [];
}

public sealed class AmbientSettings
{
    /// <summary>Hardware wird nur gesteuert, wenn dies eingeschaltet ist (standardmäßig aus).</summary>
    public bool Enabled { get; set; }
    public bool OpenRgbEnabled { get; set; } = true;
    public string OpenRgbHost { get; set; } = "127.0.0.1";
    public int OpenRgbPort { get; set; } = 6742;
    /// <summary>Installiertes OpenRGB bei Bedarf selbst starten (SDK-Server nur auf 127.0.0.1).</summary>
    public bool OpenRgbAutoStart { get; set; } = true;
    public bool SimulationEnabled { get; set; }
    public int Fps { get; set; } = 30;
    public double Brightness { get; set; } = 0.8;
    public bool ReduceWhileGaming { get; set; }
    public string ActiveScene { get; set; } = "gaming-reactor";
    public List<AmbientScene> CustomScenes { get; set; } = [];
    public Dictionary<string, DevicePlacement> Layout { get; set; } = [];
    // Automation
    public bool AutoGameEnabled { get; set; }
    public string AutoGameScene { get; set; } = "gaming-reactor";
    public bool AlertPulse { get; set; } = true;
    public bool NightEnabled { get; set; }
    public int NightFrom { get; set; } = 23;
    public int NightTo { get; set; } = 7;
    public string NightScene { get; set; } = "oled-black";
    public bool BootOnEnable { get; set; } = true;
    /// <summary>Vom Nutzer auf seiner Hardware bestätigte Geräte (IDs).</summary>
    public List<string> ConfirmedDevices { get; set; } = [];
    /// <summary>Reaktive Tasteneffekte: Tastendrücke (nur Position) auswerten. Standardmäßig aus.</summary>
    public bool ReactiveKeys { get; set; }
    /// <summary>Einrichtung der ARGB-Lüfterkanäle (Anzahl, LEDs je Lüfter, Richtung …).</summary>
    public List<FanChannelConfig> FanChannels { get; set; } = [];
    /// <summary>Zonen, die als LED-Streifen an einem Ort sitzen (hinter dem Monitor).</summary>
    public List<StripConfig> Strips { get; set; } = [];
    /// <summary>Breite des Monitors in Zentimetern (für die Lage der Streifen auf dem Tisch).</summary>
    public double MonitorWidthCm { get; set; } = 115;
    /// <summary>Regeln für einzelne Spiele (vor der allgemeinen Spiel-Regel).</summary>
    public List<GameRule> GameRules { get; set; } = [];
    public List<string> FavoriteScenes { get; set; } = ["gaming-reactor", "aurora", "founder-edition", "stealth", "rainbow"];
    public List<string> RecentScenes { get; set; } = [];
    /// <summary>Eigene Tastengruppen im Tastatur-Editor.</summary>
    public List<KeyZone> KeyZones { get; set; } = [];
    /// <summary>Audio Reactor: Windows-Ausgang (Loopback) auswerten – standardmäßig aus.</summary>
    public bool AudioEnabled { get; set; }
    /// <summary>Mikrofon statt Ausgang – gesondert einzuschalten.</summary>
    public bool AudioMicrophone { get; set; }
    /// <summary>Screen Sync: Bildschirmfarben – standardmäßig aus.</summary>
    public bool ScreenEnabled { get; set; }
    public int ScreenMonitor { get; set; }
    public int ScreenFps { get; set; } = 20;
    public double ScreenSaturation { get; set; } = 1.25;
    /// <summary>Gekoppelte Handys dürfen Szene, Helligkeit und An/Aus der Beleuchtung ändern – standardmäßig aus.</summary>
    public bool MobileLightControl { get; set; }
    /// <summary>Darstellung der Bühne: Tischoberfläche, Perspektive, Beschriftungen, Dashboard-Miniatur im Monitor.</summary>
    public string DeskSurface { get; set; } = "graphite";
    public string StageView { get; set; } = "photo";
    /// <summary>Einmalige Umstellung auf die Foto-Ansicht nach dem Update (danach gilt die Wahl des Nutzers).</summary>
    public int StageViewVersion { get; set; }
    public bool StageLabels { get; set; } = true;
    public bool MonitorDashboard { get; set; } = true;
    public List<DeskLayout> DeskLayouts { get; set; } = [];
    /// <summary>Digitaler Zwilling: Bauteil (z. B. „radiator“) → vom Benutzer zugeordneter Sensor (Sensor-ID).</summary>
    public Dictionary<string, string> TwinSensors { get; set; } = [];
    /// <summary>Visuelle Konfiguration des digitalen Zwillings (manuell, getrennt von erkannter Hardware).</summary>
    public Rok1n.Core.Twin.TwinVisual TwinVisual { get; set; } = new();
    /// <summary>Aktiver Rendersatz: "default", "variant:&lt;id&gt;" oder "cache:&lt;schlüssel&gt;".</summary>
    public string TwinActive { get; set; } = "default";
    /// <summary>Optionaler Pfad zu blender.exe (leer = automatisch suchen).</summary>
    public string? BlenderPath { get; set; }
}

/// <summary>Sensorzuordnung des digitalen Zwillings: nur bekannte Bauteile, gültige Sensor-IDs, begrenzte Anzahl.</summary>
public static class TwinConfig
{
    public static readonly string[] Parts = ["board", "vrm", "cpu", "cooler", "radiator", "ram0", "ram1", "ram2", "ram3", "gpu", "nvme0", "nvme1", "chipset", "psu"];
    /// <summary>Setzt oder entfernt (sensor = null/leer) eine Zuordnung. Liefert eine Fehlermeldung oder null.</summary>
    public static string? Set(Dictionary<string, string> map, string? part, string? sensor)
    {
        if (string.IsNullOrWhiteSpace(part) || !Parts.Contains(part)) return "Unbekanntes Bauteil";
        if (string.IsNullOrWhiteSpace(sensor)) { map.Remove(part); return null; }
        sensor = sensor.Trim();
        if (sensor.Length > 200 || sensor.Any(char.IsControl)) return "Ungültige Sensor-ID";
        if (!sensor.StartsWith('/')) return "Ungültige Sensor-ID";
        if (!map.ContainsKey(part) && map.Count >= 32) return "Zu viele Zuordnungen";
        map[part] = sensor; return null;
    }
}

public sealed class KeyZone
{
    public string DeviceId { get; set; } = "";
    public string Name { get; set; } = "";
    public List<int> Leds { get; set; } = [];
}

/// <summary>Mitgelieferte Szenen. Bearbeiten erzeugt eine eigene Kopie.</summary>
public static class BuiltinScenes
{
    private static AmbientLayer L(string effect, string name, params string[] colors) => new() { Effect = effect, Name = name, Colors = [.. colors] };

    // feste Ebenen-IDs, damit Vergleiche (z. B. „Original“ im Farbschema) stabil bleiben
    public static List<AmbientScene> All()
    {
        var list = Raw();
        foreach (var sc in list) for (var i = 0; i < sc.Layers.Count; i++) sc.Layers[i].Id = $"{sc.Id}-{i}";
        return list;
    }

    private static List<AmbientScene> Raw() =>
    [
        new() { Id = "gaming-reactor", Category = "Gaming", Name = "Gaming Reactor", Builtin = true, Description = "Cyan und Violett, Energieimpulse, Lüfter zeigen die Temperaturen",
            Layers = [ L("wave", "Grundwelle", "#00E5FF", "#8A5CFF") , new AmbientLayer { Effect = "reactor", Name = "Reaktorpuls", Colors = ["#8A5CFF"], Opacity = 0.6, Blend = "screen" },
                new AmbientLayer { Effect = "telemetry", Name = "CPU-Temperatur auf Gehäuse", Metric = "cpu.temp", Opacity = 0.85, Stops = DefaultTempStops(), Devices = ["@case"] } ] },
        new() { Id = "thermal-vision", Category = "Daten", Name = "Thermal Vision", Builtin = true, Description = "Jedes Gerät zeigt eine gemessene Temperatur",
            Layers = [ L("static", "Grund", "#02121A"),
                new AmbientLayer { Effect = "telemetry", Name = "GPU-Temperatur", Metric = "gpu.temp", Stops = DefaultTempStops(), Devices = ["@desk"] },
                new AmbientLayer { Effect = "telemetry", Name = "CPU-Temperatur", Metric = "cpu.temp", Stops = DefaultTempStops(), Devices = ["@case"] } ] },
        new() { Id = "cyberpunk-city", Category = "Atmosphäre", Name = "Cyberpunk City", Builtin = true, Description = "Neon-Gelb, Cyan und Magenta mit langsamen Wellen",
            Layers = [ new AmbientLayer { Effect = "wave", Name = "Neonwelle", Colors = ["#FCEE0A", "#00F0FF", "#FF2A6D"], Speed = 0.5, Size = 1.4 } ] },
        new() { Id = "deep-space", Category = "Atmosphäre", Name = "Deep Space", Builtin = true, Description = "Dunkelblau, Violett und wandernde Lichtpunkte",
            Layers = [ new AmbientLayer { Effect = "gradient", Name = "Nebel", Colors = ["#06103A", "#2A1060"], Speed = 0.3 }, new AmbientLayer { Effect = "stars", Name = "Sterne", Colors = ["#B9C8FF"], Blend = "add", Speed = 0.6 } ] },
        new() { Id = "oled-black", Category = "Minimal", Name = "OLED Black", Builtin = true, Description = "Minimal, präzise cyanfarbene Akzente", Brightness = 0.6,
            Layers = [ L("static", "Schwarz", "#000000"), new AmbientLayer { Effect = "scanner", Name = "Akzent", Colors = ["#1FE2FF"], Speed = 0.35, Size = 0.4, Blend = "add" } ] },
        new() { Id = "founder-edition", Category = "Atmosphäre", Name = "Founder Edition", Builtin = true, Description = "Titan-Silber, Electric Cyan und dezentes Gold",
            Layers = [ new AmbientLayer { Effect = "gradient", Name = "Titan", Colors = ["#9AA6B2", "#1FE2FF"], Speed = 0.2 }, new AmbientLayer { Effect = "golden", Name = "Goldpuls", Colors = ["#E9C46A"], Opacity = 0.5, Blend = "screen" } ] },
        new() { Id = "stealth", Category = "Minimal", Name = "Stealth", Builtin = true, Description = "Fast aus – nur ein schwacher Hauch", Brightness = 0.15,
            Layers = [ L("static", "Dunkel", "#001018") ] },
        new() { Id = "aurora", Category = "Atmosphäre", Name = "Aurora", Builtin = true, Description = "Fließendes Polarlicht über den ganzen Schreibtisch",
            Layers = [ new AmbientLayer { Effect = "aurora", Name = "Aurora", Colors = ["#00FFB0", "#00A6FF", "#8A5CFF"], Speed = 0.6 } ] },
        new() { Id = "rainbow", Category = "Gaming", Name = "Regenbogen", Builtin = true, Description = "Klassische Regenbogenwelle",
            Layers = [ new AmbientLayer { Effect = "rainbow", Name = "Regenbogen", Speed = 0.6 } ] },
        new() { Id = "music-reactor", Category = "Gaming", Name = "Music Reactor", Builtin = true, Description = "Licht zur Musik – braucht den Audio Reactor",
            Layers = [ new AmbientLayer { Effect = "gradient", Name = "Grund", Colors = ["#0A0F2E", "#1A0A35"], Speed = 0.3 },
                       new AmbientLayer { Effect = "audio-pulse", Name = "Beat", Colors = ["#8A5CFF", "#00E5FF"], Devices = ["@case"] },
                       new AmbientLayer { Effect = "audio-spectrum", Name = "Equalizer", Colors = ["#00E5FF", "#8A5CFF", "#FF2E88"], Devices = ["@type:Keyboard"] },
                       new AmbientLayer { Effect = "audio-ripple", Name = "Bass-Welle", Colors = ["#FF2E88", "#00E5FF"], Blend = "screen", Size = 1.5 } ] },
        new() { Id = "music-bands", Category = "Gaming", Name = "Klangband", Builtin = true, Description = "Jede LED tanzt in ihrem eigenen Frequenzband – Streifen, Lüfter und Tastatur einzeln. Braucht den Audio Reactor",
            Layers = [ new AmbientLayer { Effect = "static", Name = "Grund", Colors = ["#06081A"] },
                       new AmbientLayer { Effect = "audio-bands", Name = "Streifen", Colors = ["#FF2E88", "#8A5CFF", "#00E5FF", "#E8FBFF"], Devices = ["@type:LedStrip"] },
                       new AmbientLayer { Effect = "audio-bands", Name = "Lüfter", Colors = ["#8A5CFF", "#00E5FF", "#E8FBFF"], Devices = ["@case"] },
                       new AmbientLayer { Effect = "audio-spectrum", Name = "Equalizer", Colors = ["#00E5FF", "#8A5CFF", "#FF2E88"], Devices = ["@type:Keyboard"] },
                       new AmbientLayer { Effect = "audio-pulse", Name = "Beat", Colors = ["#8A5CFF", "#00E5FF"], Devices = ["@type:Mousemat"], Opacity = 0.8 } ] },
        new() { Id = "music-vu", Category = "Gaming", Name = "Pegelanzeige", Builtin = true, Description = "Die Lautstärke steigt an den Streifen und Lüftern von unten nach oben – Grün, Gelb, Rot. Braucht den Audio Reactor",
            Layers = [ new AmbientLayer { Effect = "static", Name = "Grund", Colors = ["#030806"] },
                       new AmbientLayer { Effect = "audio-vu", Name = "Pegel", Colors = ["#00FF7A", "#FFD21F", "#FF2E3C"] },
                       new AmbientLayer { Effect = "audio-spectrum", Name = "Equalizer", Colors = ["#00FF7A", "#FFD21F", "#FF2E3C"], Devices = ["@type:Keyboard"] } ] },
        new() { Id = "screen-sync", Category = "Atmosphäre", Name = "Screen Sync", Builtin = true, Description = "Farben vom Bildschirm – braucht Screen Sync",
            Layers = [ new AmbientLayer { Effect = "screen-average", Name = "Stimmung", Brightness = 0.7 },
                       new AmbientLayer { Effect = "screen-ambient", Name = "Ränder", Devices = ["@desk"] } ] },
    ];

    public static List<GradStop> DefaultTempStops() =>
        [new() { Value = 30, Color = "#00E5FF" }, new() { Value = 50, Color = "#2F6BFF" }, new() { Value = 65, Color = "#8A5CFF" }, new() { Value = 75, Color = "#FF8A1F" }, new() { Value = 85, Color = "#FF1E3C" }];
}
