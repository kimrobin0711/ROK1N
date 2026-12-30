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
    /// <summary>Motion-Effekte: calm | balanced | intense (Tempo, Energie, Komplexität, Ruhephasen).</summary>
    public string? Dynamics { get; set; }
    /// <summary>Motion-Effekte: Komplexität 0,1–1,5 (Partikelzahl, Echos), Standard 0,7.</summary>
    public double Complexity { get; set; } = 0.7;
    /// <summary>Motion-Effekte: Verzögerung je Gerätegruppe in Sekunden (monitor, keyboard, mousepad, case).</summary>
    public Dictionary<string, double>? Delays { get; set; }
    // Motion Director (Effekt „choreo“): Phasen, Wiederholung, Zufallsvariation, Auslöser, Start-/Endzustand
    public List<ChoreoPhase>? Phases { get; set; }
    /// <summary>loop | pingpong | once</summary>
    public string Repeat { get; set; } = "loop";
    /// <summary>Kontrollierte Zufallsvariation 0–1 (Phasendauern je Durchlauf).</summary>
    public double Variation { get; set; }
    /// <summary>Optionaler Auslöser (Art einer Reaktion, z. B. game.start): dann einmal abspielen, davor Startzustand.</summary>
    public string? Trigger { get; set; }
    public string? StartColor { get; set; }
    public string? EndColor { get; set; }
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

/// <summary>Eine Phase einer Lichtchoreografie (Motion Director).</summary>
public sealed class ChoreoPhase
{
    public string Name { get; set; } = "";
    public string Effect { get; set; } = "motion-scanner";
    public double Duration { get; set; } = 8;
    /// <summary>Weiche Überblendung von der vorherigen Phase (Sekunden).</summary>
    public double Transition { get; set; } = 1.5;
    public List<string> Colors { get; set; } = ["#00E5FF"];
    public string Dynamics { get; set; } = "balanced";
    public double Speed { get; set; } = 1;
    public double Intensity { get; set; } = 1;
    public double Size { get; set; } = 1;
    public double Complexity { get; set; } = 0.7;
    public double Direction { get; set; }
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
    /// <summary>Helligkeit je Gerät (0–1), wirkt auf die Ausgabe zusätzlich zur Szene.</summary>
    public Dictionary<string, double> DeviceBrightness { get; set; } = new();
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
    /// <summary>Reduzierte Bewegung: Motion-Effekte nur als langsame, ortsfeste Übergänge (nichts wandert, nichts pulsiert schnell).</summary>
    public bool ReducedMotion { get; set; }
    /// <summary>Reaktive Ereignisse (Spielstart, Auslastung, FPS-Ziel …) als Lichtakzente – standardmäßig aus.</summary>
    public bool ReactionsEnabled { get; set; }
    public List<ReactionRule> Reactions { get; set; } = Rok1n.Core.Rgb.Reactions.Defaults();
    /// <summary>Helligkeit bei Inaktivität (Anteil).</summary>
    public double IdleDim { get; set; } = 0.45;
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
    public static readonly string[] Parts = ["board", "vrm", "cpu", "cooler", "radiator", "ram0", "ram1", "ram2", "ram3", "gpu", "nvme0", "nvme1", "chipset", "psu", "fan0", "fan1", "fan2", "fan3", "fan4", "fan5", "fan6", "fan7"];  // fanN: Drehzahlsensor je Lüfterplatz im Zwilling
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
        var list = Raw().Concat(Signature()).Concat(MotionScenes()).ToList();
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
        new() { Id = "spatial-wave", Category = "Atmosphäre", Name = "Raumwelle", Builtin = true, Description = "Eine Lichtwelle zieht über den ganzen Arbeitsplatz: hinter dem Monitor links, über Tastatur und Mauspad bis ins Gehäuse",
            Layers = [ new AmbientLayer { Effect = "static", Name = "Grund", Colors = ["#030812"] },
                       new AmbientLayer { Effect = "spatial-sweep", Name = "Welle", Colors = ["#00E5FF", "#6A8CFF", "#B040FF"], Speed = 0.8, Size = 1.4, Blend = "screen" } ] },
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

    // ---------- RØK1N Signature Collection: handgestaltete Szenen, jede mit eigener Lichtkomposition je Gerät ----------
    private static readonly List<string> STRIP = ["@type:LedStrip"], CASE = ["@case"], KB = ["@type:Keyboard"], MAT = ["@type:Mousemat"], DESK = ["@desk"];
    private static AmbientLayer X(string fx, string name, List<string>? dev, double speed, double size, double bright, params string[] c) =>
        new() { Effect = fx, Name = name, Devices = dev, Speed = speed, Size = size, Brightness = bright, Colors = [.. c] };
    private static AmbientLayer Tele(string name, string metric, List<string> dev) =>
        new() { Effect = "telemetry", Name = name, Metric = metric, Devices = dev, Colors = [], Stops = DefaultTempStops(), Display = "fill", Smoothing = 2.5 };
    private static AmbientLayer Mix(this AmbientLayer l, string blend, double opacity = 1) { l.Blend = blend; l.Opacity = opacity; return l; }
    private static AmbientScene Sig(string id, string name, string desc, double bright, params AmbientLayer[] layers) =>
        new() { Id = "sig-" + id, Category = "Signature", Name = name, Builtin = true, Description = desc, Brightness = bright, Layers = [.. layers] };

    private static AmbientLayer M(string fx, string dyn, params string[] c) => new() { Effect = fx, Name = "Choreografie", Dynamics = dyn, Colors = [.. c] };
    private static AmbientScene Mo(string id, string name, string desc, double bright, params AmbientLayer[] layers) =>
        new() { Id = "motion-" + id, Category = "Motion", Name = name, Builtin = true, Description = desc, Brightness = bright, Layers = [.. layers] };

    /// <summary>RØK1N Motion Collection: komplexe, mehrphasige Lichtchoreografien (Motion.cs), je Szene ein Dynamik-Regler.</summary>
    public static List<AmbientScene> MotionScenes() =>
    [
        Mo("shockwave", "Shockwave", "Energie sammelt sich im Gehäuse und entlädt sich als Welle über Monitor, Tastatur und Mauspad", 1,
            M("motion-shockwave", "balanced", "#00E5FF", "#7A5CFF", "#00FFC6")),
        Mo("thunderstorm", "Thunderstorm", "Dunkle Wolken, organische Entladungen in Blau und Violett, danach ruhige Phasen – ohne Stroboskop", 1,
            M("motion-thunderstorm", "balanced", "#0A1A4A", "#4B1FA8", "#A8C8FF")),
        Mo("hyperspace", "Hyperspace", "Energieaufbau, Beschleunigung, Höhepunkt und Rückkehr zur Ruhe – vom Monitor aus", 1,
            M("motion-hyperspace", "balanced", "#0B2A8A", "#BFEFFF", "#8A5CFF")),
        Mo("molten", "Molten Core", "Unregelmäßige Glutströme in Rot, Orange und Gold, die sich überlagern und abkühlen", 1,
            M("motion-molten", "balanced", "#FF3A10", "#FF8A1A", "#FFD36A")),
        Mo("sentience", "Sentience", "Ein organischer Herzschlag, der auf Systemlast, Tastendrücke und Aktivität reagiert", 1,
            M("motion-sentience", "balanced", "#00B8A9", "#7AF5FF", "#FF7A3C")),
        Mo("collision", "Collision", "Zwei Lichtwellen treffen aufeinander – Mischfarben und auslaufende Energieimpulse", 1,
            M("motion-collision", "balanced", "#00E5FF", "#FF2E88")),
        Mo("eclipse", "Eclipse", "Eine wandernde Verdunkelung, ein leuchtender Saum kündigt das Licht wieder an", 1,
            M("motion-eclipse", "balanced", "#2A6BFF", "#00E5FF", "#FFC46A")),
        Mo("glitch", "System Glitch", "Kontrollierte digitale Farbverschiebungen und segmentierte Sprünge – ohne aggressives Flackern", 1,
            M("motion-glitch", "balanced", "#00E5FF", "#FF2E88", "#B8FF3C")),
        Mo("bioluminescence", "Bioluminescence", "Lichtpartikel entstehen, wandern, bilden Gruppen und lösen sich wieder auf", 1,
            M("motion-bioluminescence", "balanced", "#00FFC6", "#00A8FF", "#7A5CFF")),
        Mo("midas", "Midas Touch", "Jeder Tastendruck schickt einen goldenen Impuls über die Tastatur hinaus", 1,
            M("motion-midas", "balanced", "#FFB020", "#FFE6A0")),
        Mo("scanner", "System Scanner", "Ein Scan-Strahl läuft über den Arbeitsplatz, jede Zone reagiert an ihrer echten Position", 1,
            M("motion-scanner", "balanced", "#00E5FF", "#0077FF", "#7AF5FF")),
        Mo("gravity", "Gravity Well", "Licht sammelt sich an einem wandernden Mittelpunkt und breitet sich wieder aus", 1,
            M("motion-gravity", "balanced", "#7A5CFF", "#00E5FF", "#FF2E88")),
    ];

    public static List<AmbientScene> Signature() =>
    [
        Sig("rokin", "RØK1N Signature", "Cyan und Eisblau, dezente violette Akzente – langsam fließend", 0.9,
            X("static", "Grund", null, 1, 1, 1, "#01060E"),
            X("gradient", "Wand", STRIP, 0.12, 1.6, 0.9, "#00E5FF", "#9FE8FF", "#00B8E6"),
            X("fan-ring", "Lüfter", CASE, 0.3, 1, 0.85, "#00E5FF", "#BDF4FF", "#6A5CFF"),
            X("wave", "Tastatur", KB, 0.18, 1.4, 0.75, "#00E5FF", "#7FD9FF", "#7A5CFF"),
            X("breathing", "Mauspad", MAT, 0.25, 1, 0.7, "#00D4F0", "#7A5CFF"),
            X("twinkle", "Akzente", DESK, 0.4, 0.6, 0.35, "#8A5CFF").Mix("screen")),
        Sig("founder", "Founder Gold", "Champagnergold, warmes Weiß, feine Cyan-Akzente – luxuriös und zurückhaltend", 0.8,
            X("static", "Grund", null, 1, 1, 0.5, "#2A1C08"),
            X("gradient", "Wand", STRIP, 0.08, 1.8, 0.8, "#E9C98B", "#FFE9C4", "#D4A85A"),
            X("golden", "Gehäuse", CASE, 0.35, 1, 0.8, "#E9C46A"),
            X("static", "Tasten", KB, 1, 1, 0.5, "#FFE3B0"),
            X("scanner", "Akzent", KB, 0.2, 0.35, 0.45, "#00E5FF").Mix("screen"),
            X("static", "Mauspad", MAT, 1, 1, 0.55, "#E9C98B")),
        Sig("midnight", "Midnight OLED", "Tiefes Schwarz, vereinzelte blaue Lichtpunkte, kaum Wandlicht", 0.45,
            X("static", "Schwarz", null, 1, 1, 1, "#000000"),
            X("static", "Wand", STRIP, 1, 1, 0.12, "#0A1A4A"),
            X("twinkle", "Lichtpunkte", null, 0.25, 0.35, 0.8, "#1E5BFF", "#00A8FF").Mix("screen")),
        Sig("arctic", "Arctic Glass", "Eisblau, Weiß und Türkis mit kristallinen Verläufen", 0.85,
            X("frost", "Kristall", null, 0.5, 1, 0.9, "#9FE8FF", "#FFFFFF", "#2EE6D6"),
            X("gradient", "Wand", STRIP, 0.1, 1.2, 0.85, "#BFF3FF", "#FFFFFF", "#2EE6D6"),
            X("fan-ring", "Lüfter", CASE, 0.22, 1, 0.8, "#9FE8FF", "#FFFFFF")),
        Sig("aurora", "Aurora Borealis", "Organische Polarlichtbewegungen in Grün, Türkis und Violett", 0.9,
            X("aurora", "Polarlicht", null, 0.45, 1.3, 1, "#00FFB0", "#00D4C8", "#8A5CFF"),
            X("aurora", "Wand", STRIP, 0.3, 1.8, 0.9, "#00FF9C", "#00C8D4", "#7A4CFF")),
        Sig("obsidian", "Obsidian", "Dunkles Anthrazit, tiefes Rot, bernsteinfarbene Lichtimpulse", 0.75,
            X("static", "Anthrazit", null, 1, 1, 0.35, "#141012"),
            X("breathing", "Wand", STRIP, 0.18, 1, 0.55, "#7A0A0A", "#3A0505"),
            X("reactor", "Impulse", CASE, 0.35, 1, 0.8, "#FF9A1F", "#7A1A05"),
            X("comet", "Glut", KB, 0.3, 0.6, 0.55, "#FF8A1F", "#7A0A0A").Mix("screen")),
        Sig("tokyo", "Cyber Tokyo", "Magenta, Neonblau und Violett mit wandernden Lichtimpulsen", 0.95,
            X("grid", "Raster", null, 0.6, 1, 0.75, "#FF2E88", "#2F6BFF", "#8A5CFF"),
            X("spatial-sweep", "Impuls", null, 1.1, 1.0, 1, "#FF2E88", "#00A8FF", "#B040FF").Mix("screen"),
            X("gradient", "Wand", STRIP, 0.25, 0.9, 0.9, "#FF2E88", "#6A3DFF", "#00A8FF")),
        Sig("solaris", "Solaris", "Warme Gold-, Kupfer- und Orangetöne wie ein Sonnenuntergang", 0.85,
            X("gradient", "Sonne", null, 0.08, 1.5, 0.9, "#FFC86A", "#FF7A2F", "#B3361A"),
            X("gradient", "Wand", STRIP, 0.06, 1.3, 0.9, "#FFB347", "#FF6A1F", "#C2185B"),
            X("golden", "Glühen", CASE, 0.3, 1, 0.6, "#FF9A3C").Mix("screen")),
        Sig("ocean", "Deep Ocean", "Tiefblau, Petrol und Türkis mit ruhigen Wellen", 0.8,
            X("wave", "Wellen", null, 0.22, 1.6, 0.85, "#021E5A", "#00626B", "#00C8C8"),
            X("plasma", "Wand", STRIP, 0.25, 1.4, 0.85, "#003A8C", "#006E78", "#00D4C8"),
            X("fan-ring", "Lüfter", CASE, 0.2, 1, 0.75, "#00626B", "#00C8C8")),
        Sig("nebula", "Nebula", "Kosmische Verläufe aus Violett, Blau und Magenta mit feinen Impulsen", 0.85,
            X("plasma", "Nebel", null, 0.3, 1.2, 0.9, "#5A1E9C", "#2F3BFF", "#D42E88"),
            X("stars", "Sterne", null, 0.4, 0.5, 0.6, "#FFFFFF", "#BFA8FF").Mix("screen")),
        Sig("emerald", "Emerald", "Tiefes Smaragdgrün mit eleganten Goldakzenten", 0.8,
            X("static", "Smaragd", null, 1, 1, 0.75, "#06583A"),
            X("gradient", "Wand", STRIP, 0.07, 1.6, 0.85, "#0B7A4E", "#024A2E", "#C9A24A"),
            X("golden", "Gold", null, 0.25, 1, 0.45, "#D4AF37").Mix("screen", 0.7)),
        Sig("chrome", "Liquid Chrome", "Silberweiß und kühles Blau in metallisch wirkenden Wellen", 0.85,
            X("wave", "Chrom", null, 0.3, 1.1, 0.85, "#DDE6F0", "#8FB3FF", "#F5F8FF"),
            X("gradient", "Wand", STRIP, 0.14, 1.2, 0.85, "#E8EEF6", "#8FB3FF", "#C9D6E8")),
        Sig("crimson", "Crimson Reactor", "Tiefes Rot, dunkle Bereiche und kontrollierte orange Energieimpulse", 0.85,
            X("static", "Dunkel", null, 1, 1, 0.3, "#2A0204"),
            X("fan-reactor", "Kern", CASE, 0.55, 1, 0.95, "#FF1E3C", "#FF7A1F"),
            X("reactor", "Energie", null, 0.45, 1, 0.8, "#FF3A1F", "#5A0205").Mix("screen"),
            X("breathing", "Wand", STRIP, 0.22, 1, 0.65, "#B3001E", "#3A0004")),
        Sig("thermal", "Thermal Pulse", "Gehäuse zeigt die gemessene CPU-, die Wand die gemessene GPU-Temperatur", 0.9,
            X("static", "Grund", null, 1, 1, 0.25, "#02060C"),
            Tele("CPU-Temperatur (Gehäuse)", "cpu.temp", CASE),
            Tele("GPU-Temperatur (Wand)", "gpu.temp", STRIP),
            Tele("CPU-Temperatur (Mauspad)", "cpu.temp", MAT)),
        Sig("gaming", "Gaming Immersion", "Wand folgt dem Bild, Gehäuse der GPU-Temperatur, Tasten bleiben ruhig", 1.0,
            X("screen-average", "Stimmung", DESK, 1, 1, 0.35),
            X("screen-ambient", "Wand", STRIP, 1, 1, 1),
            Tele("GPU-Temperatur", "gpu.temp", CASE),
            X("static", "Tasten", KB, 1, 1, 0.45, "#00E5FF")),
        Sig("cinema", "Cinema Sync", "Bildschirmränder an der Wand, Peripherie fast dunkel – für Filme", 0.9,
            X("static", "Dunkel", null, 1, 1, 0.08, "#0A0C10"),
            X("screen-ambient", "Wand", STRIP, 1, 1, 0.95),
            X("screen-average", "Hauch", MAT, 1, 1, 0.15)),
        Sig("focus", "Focus Mode", "Ruhiges, neutrales Licht ohne Animation, gedimmt", 0.4,
            X("static", "Neutral", null, 1, 1, 0.6, "#FFF1E0"),
            X("static", "Wand", STRIP, 1, 1, 0.45, "#FFF4E8")),
        Sig("blackout", "Blackout", "Nahezu alles aus – Warnungen bleiben sichtbar, wenn eingeschaltet", 0.05,
            X("off", "Aus", null, 1, 1, 1)),
    ];


    public static List<GradStop> DefaultTempStops() =>
        [new() { Value = 30, Color = "#00E5FF" }, new() { Value = 50, Color = "#2F6BFF" }, new() { Value = 65, Color = "#8A5CFF" }, new() { Value = 75, Color = "#FF8A1F" }, new() { Value = 85, Color = "#FF1E3C" }];
}
