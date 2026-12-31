using System.Diagnostics;
using Rok1n.Core.Models;
using Rok1n.Core.Util;

namespace Rok1n.Core.Rgb;

public sealed record ProviderInfo(string Id, string Name, bool Simulated, string State, string? Message, string? Version, int Devices, double WriteMs);
public sealed record AmbientFrame(double T, IReadOnlyDictionary<string, byte[]> Colors, string SceneId, string SceneReason, double Fps, double FrameMs);

/// <summary>
/// AMBIENT STUDIO – zentrale Licht-Engine: gemeinsame Zeitbasis für alle Geräte, Ebenen-Compositing, Telemetry Sync,
/// geräteabhängige Aktualisierungsrate. Steuert Hardware nur, wenn ausdrücklich eingeschaltet; beim Ausschalten und
/// Beenden wird der ursprüngliche Modus jedes Geräts wiederhergestellt. Verändert nie Lüfterdrehzahlen oder Firmware.
/// </summary>
public sealed partial class AmbientEngine : IDisposable
{
    private readonly Func<AmbientSettings> _settings;
    private readonly Func<SystemSnapshot?> _latest;
    private readonly RgbRestoreStore _restore;
    private readonly bool _demo;
    private readonly Thread _thread;
    private volatile bool _stop;
    private readonly AutoResetEvent _wake = new(false);
    private SimulationRgbProvider? _sim;
    private OpenRgbProvider? _openrgb;
    private (string, int) _openRgbEndpoint;
    private DateTimeOffset _previewUntil = DateTimeOffset.MinValue;
    private readonly Stopwatch _clock = Stopwatch.StartNew();
    private volatile AmbientFrame? _frame;
    private bool _wasEnabled;
    private readonly Dictionary<string, (double t, byte[] sent)> _lastWrite = [];
    private readonly Dictionary<string, (double v, DateTimeOffset at)> _ema = [];
    private readonly Dictionary<string, float[]> _smooth = new(); private double _smoothT;
    private readonly Reactions _react = new(); private double _idleK = 1, _idleT;
    /// <summary>Zuletzt ausgelöste Ereignisse (für die Anzeige).</summary>
    public IReadOnlyList<MotionEvent> RecentEvents => _react.Recent;
    private readonly object _renderLock = new();
    // weicher Szenenwechsel: alte Ausgabe blendet in ~0,9 s in die neue über
    private string? _xfScene; private double _xfStart = double.NegativeInfinity; private Dictionary<string, byte[]> _xfFrom = new();
    public const double CrossfadeSec = 0.9;

    /// <summary>Szene berechnen, ohne die Hardware zu berühren (Galerie-Vorschau). Gleiche Effekte und Geräteanordnung wie live.</summary>
    public Dictionary<string, byte[]> PreviewScene(AmbientScene scene, double t, AmbientSettings s, SystemSnapshot? snap)
    {
        lock (_renderLock) return Render(s, snap, DateTimeOffset.UtcNow, scene, t);
    }
    /// <summary>Letzte Stromschätzung je Leiste (Gerät|Zone): Strom vor Begrenzung (A) und angewandter Faktor.</summary>
    public IReadOnlyDictionary<string, (double amps, double factor)> StripPowerNow => _stripPower;
    private Dictionary<string, (double amps, double factor)> _stripPower = new();
    private (string device, int? led, int count, double until)? _test; private double _testFrom; private bool _testChase;
    private readonly KeyActivity _keys = new();
    /// <summary>Audio- und Bildschirmquellen (vom Host gesetzt; im Demo-Modus Simulation).</summary>
    public Func<IAudioCapture>? AudioFactory { get; set; }
    public Func<IScreenCapture>? ScreenFactory { get; set; }
    private IAudioCapture? _audio; private IScreenCapture? _screen;
    private bool _audioMic; private (int mon, int fps) _screenCfg = (-1, 0);
    public IAudioCapture? Audio => _audio;
    public IScreenCapture? Screen => _screen;
    private static readonly string[] AudioFx = ["audio-spectrum", "audio-pulse", "audio-ripple", "audio-bands", "audio-vu"];
    private static readonly string[] ScreenFx = ["screen-ambient", "screen-average"];
    private readonly Dictionary<string, int> _keyLedCache = [];
    private double _bootStart = double.NegativeInfinity;
    private double _fps, _frameMs;
    private volatile IReadOnlyList<string> _conflicts = [];
    private DateTimeOffset _nextConflictScan = DateTimeOffset.MinValue;

    public AmbientEngine(Func<AmbientSettings> settings, Func<SystemSnapshot?> latest, string dataDir, bool demo)
    {
        _settings = settings; _latest = latest; _demo = demo;
        _restore = new RgbRestoreStore(Path.Combine(dataDir, "rgb-restore.json"));
        _thread = new Thread(Loop) { IsBackground = true, Name = "RØK1N Ambient", Priority = ThreadPriority.BelowNormal };
        _thread.Start();
    }

    public AmbientFrame? Frame => _frame;
    public IReadOnlyList<string> Conflicts => _conflicts;
    public bool OpenRgbProcessRunning { get; private set; }
    public string? OpenRgbExe { get; private set; }
    private DateTimeOffset _nextLaunch = DateTimeOffset.MinValue;

    /// <summary>Oberfläche ist offen: Vorschau berechnen und Geräte suchen (ohne Hardware zu steuern).</summary>
    public void Preview() { _previewUntil = DateTimeOffset.UtcNow.AddSeconds(6); _wake.Set(); }
    public void Wake() => _wake.Set();
    private DateTimeOffset _screenViewUntil = DateTimeOffset.MinValue;
    /// <summary>Live-Bild auf dem virtuellen Monitor ist gerade geöffnet: Screen Sync (nur wenn eingeschaltet) liefert das kleine Farbraster, ohne dass die Lichtszene wechseln muss.</summary>
    public void ScreenView() { var first = DateTimeOffset.UtcNow >= _screenViewUntil; _screenViewUntil = DateTimeOffset.UtcNow.AddSeconds(12); if (first) _wake.Set(); }
    /// <summary>Zonengröße über OpenRGB ändern (nur OpenRGB-Geräte). Null bei Erfolg, sonst Fehlermeldung.</summary>
    public string? ResizeZone(string deviceId, string zone, int size)
    {
        if (_openrgb is null || !_openrgb.Devices.Any(d => d.Id == deviceId)) return "Nur bei Geräten über OpenRGB möglich.";
        var r = _openrgb.RequestResize(deviceId, zone, size); _wake.Set(); return r;
    }
    public void Test(string deviceId, int? led, int count = 1, bool chase = false)
    {
        // Lauflicht: ein Lichtpunkt wandert zweimal von der ersten zur letzten LED des Bereichs – so ist die Richtung zu sehen
        var dur = chase && led is not null ? Math.Clamp(Math.Max(1, count) * 0.05, 1.6, 6) * 2 : 3;
        _test = (deviceId, led, Math.Max(1, count), Now + dur); _testFrom = Now; _testChase = chase && led is not null; _wake.Set();
    }
    /// <summary>Tastendruck (nur Position, z. B. „W“) – wird nur ausgewertet, wenn reaktive Effekte eingeschaltet sind.</summary>
    public void KeyPress(string key) { if (_settings().ReactiveKeys) _keys.Add(key, Now); }
    public bool ReactiveActive => _settings().ReactiveKeys;
    /// <summary>LED-Geometrie inkl. Lüfter-Einrichtung (für Oberfläche und Effekte).</summary>
    public LedGeo[] Geometry(RgbDevice d) { var s = _settings(); var pl = Placements(s).GetValueOrDefault(d.Id); return FanGeometry.Layout(d, s.FanChannels, pl?.W ?? 1, pl?.H ?? 1); }
    public void PlayBoot() { _bootStart = Now; _wake.Set(); }
    public void Rescan() { _openrgb?.Rescan(); _wake.Set(); }
    public double Now => _clock.Elapsed.TotalSeconds;

    public IEnumerable<IRgbProvider> Providers()
    {
        if (_sim is { } s) yield return s;
        if (_openrgb is { } o) yield return o;
    }
    public IReadOnlyList<RgbDevice> Devices() => Providers().SelectMany(p => p.Devices).ToList();
    public IReadOnlyList<ProviderInfo> ProviderInfos() => Providers().Select(p => new ProviderInfo(p.Id, p.Name, p.Simulated, p.Status.State, p.Status.Message, p.Status.Version, p.Devices.Count, Math.Round(p.WriteMs, 2))).ToList();

    public static readonly HashSet<RgbDeviceType> CaseTypes = [RgbDeviceType.Motherboard, RgbDeviceType.Ram, RgbDeviceType.Gpu, RgbDeviceType.Cooler, RgbDeviceType.Fan, RgbDeviceType.LedStrip, RgbDeviceType.Case, RgbDeviceType.Storage];

    /// <summary>Standardplatz auf dem Schreibtisch (Zentimeter), falls der Nutzer das Gerät noch nicht verschoben hat.</summary>
    public static DevicePlacement DefaultPlacement(RgbDevice d, int nth) => d.Type switch
    {
        RgbDeviceType.Keyboard or RgbDeviceType.Keypad => new() { X = 58 + nth * 4, Y = 64 + nth * 18, W = 44, H = 14 },
        RgbDeviceType.Mousemat => new() { X = 52, Y = 56 + nth * 6, W = 93, H = 40 },
        RgbDeviceType.Mouse => new() { X = 122, Y = 70, W = 7, H = 12 },
        RgbDeviceType.Headset or RgbDeviceType.HeadsetStand => new() { X = 10, Y = 40 + nth * 16, W = 14, H = 14 },
        RgbDeviceType.Motherboard => new() { X = 210, Y = 26 + nth * 4, W = 28, H = 40 },
        RgbDeviceType.Ram => new() { X = 228 + nth * 3, Y = 30, W = 2.5, H = 14 },
        RgbDeviceType.Gpu => new() { X = 210, Y = 62 + nth * 6, W = 30, H = 8 },
        RgbDeviceType.Cooler => new() { X = 214, Y = 32, W = 12, H = 12 },
        RgbDeviceType.Fan => new() { X = 241 + (nth % 2) * 0, Y = 22 + nth * 26, W = 12, H = 40 },
        RgbDeviceType.LedStrip => new() { X = 204, Y = 16 + nth * 3, W = 44, H = 2.5 },
        RgbDeviceType.Case => new() { X = 202, Y = 14, W = 50, H = 86 },
        RgbDeviceType.Monitor or RgbDeviceType.Light => new() { X = 40 + nth * 20, Y = 6, W = 140, H = 8 },
        _ => new() { X = 10 + nth * 18, Y = 92, W = 14, H = 10 },
    };

    public IReadOnlyDictionary<string, DevicePlacement> Placements(AmbientSettings s)
    {
        var res = new Dictionary<string, DevicePlacement>();
        var counts = new Dictionary<RgbDeviceType, int>();
        foreach (var d in Devices())
        {
            var n = counts.GetValueOrDefault(d.Type); counts[d.Type] = n + 1;
            res[d.Id] = s.Layout.TryGetValue(d.Id, out var p) ? p : DefaultPlacement(d, n);
        }
        return res;
    }

    public AmbientScene Scene(AmbientSettings s, string id) =>
        s.CustomScenes.FirstOrDefault(x => x.Id == id) ?? BuiltinScenes.All().FirstOrDefault(x => x.Id == id) ?? BuiltinScenes.All()[0];

    /// <summary>Welche Szene gilt gerade – und warum (Automation).</summary>
    public (string id, string reason) EffectiveScene(AmbientSettings s, SystemSnapshot? snap, DateTime local)
    {
        if (snap?.ActiveSession is { } g)
        {
            var rule = s.GameRules.FirstOrDefault(r => r.Enabled && r.Match.Length > 0 && g.Game.Contains(r.Match, StringComparison.OrdinalIgnoreCase));
            if (rule is not null) return (rule.Scene, $"Regel für {rule.Match}");
            if (s.AutoGameEnabled) return (s.AutoGameScene, $"Spiel erkannt: {g.Game}");
        }
        if (s.NightEnabled)
        {
            var h = local.Hour;
            var night = s.NightFrom <= s.NightTo ? h >= s.NightFrom && h < s.NightTo : h >= s.NightFrom || h < s.NightTo;
            if (night) return (s.NightScene, $"Nachtzeit {s.NightFrom}–{s.NightTo} Uhr");
        }
        return (s.ActiveScene, "Gewählte Szene");
    }

    private void Loop()
    {
        while (!_stop)
        {
            var s = _settings();
            var now = DateTimeOffset.UtcNow;
            var active = s.Enabled || now < _previewUntil;
            int fps = Math.Clamp(s.Fps, 5, 60);
            var snap = _latest();
            if (s.ReduceWhileGaming && snap?.ActiveSession is not null) fps = Math.Min(fps, 15);
            try
            {
                EnsureProviders(s, active);
                EnsureCaptures(s, snap, active);
                if (active)
                {
                    foreach (var p in Providers()) { try { p.Poll(now); } catch (Exception ex) { Log.Warn($"RGB-Provider {p.Name}: {ex.Message}", "rgb-poll"); } }
                    if (now >= _nextConflictScan) { _nextConflictScan = now.AddSeconds(15); _conflicts = RgbConflicts.Detect(); OpenRgbProcessRunning = RgbConflicts.OpenRgbRunning(); OpenRgbExe = OpenRgbLauncher.FindExe(); }
                    // Installiertes OpenRGB bei Bedarf starten (höchstens alle 60 s ein Versuch)
                    if (s.OpenRgbEnabled && s.OpenRgbAutoStart && !_demo && !OpenRgbProcessRunning && _openrgb is { } orp && orp.Status.State != "connected"
                        && now >= _nextLaunch && OpenRgbExe is { } exe && IsLoopback(s.OpenRgbHost))
                    {
                        _nextLaunch = now.AddSeconds(60);
                        if (OpenRgbLauncher.Start(exe, s.OpenRgbPort)) { OpenRgbProcessRunning = true; _nextConflictScan = now.AddSeconds(5); }
                    }
                    var sw = Stopwatch.StartNew();
                    lock (_renderLock) Render(s, snap, now);
                    _frameMs = _frameMs * 0.9 + sw.Elapsed.TotalMilliseconds * 0.1;
                }
                if (_wasEnabled && !s.Enabled)
                {
                    foreach (var p in Providers()) try { p.ReleaseAll(); } catch { }
                    _lastWrite.Clear();
                    Log.Info("Ambient Studio: Lichtsteuerung aus – ursprüngliche Modi wiederhergestellt");
                }
                if (!_wasEnabled && s.Enabled && s.BootOnEnable) _bootStart = Now;
                _wasEnabled = s.Enabled;
            }
            catch (Exception ex) { Log.Warn("Ambient Studio: " + ex.Message, "ambient"); }
            var wait = active ? (int)(1000.0 / fps) : 1000;
            var t0 = Now; _wake.WaitOne(wait);
            var dt = Now - t0; if (active && dt > 0) _fps = _fps * 0.9 + Math.Min(120, 1 / Math.Max(dt, 1e-3)) * 0.1;
        }
    }

    private static bool IsLoopback(string host) => host.Trim() is "127.0.0.1" or "localhost" or "::1";

    private void EnsureProviders(AmbientSettings s, bool active)
    {
        if ((s.SimulationEnabled || _demo) && _sim is null) _sim = new SimulationRgbProvider();
        if (!(s.SimulationEnabled || _demo) && _sim is not null) { _sim.Dispose(); _sim = null; }
        var ep = (s.OpenRgbHost, s.OpenRgbPort);
        var want = s.OpenRgbEnabled && !_demo && active;
        if (_openrgb is not null && (!s.OpenRgbEnabled || ep != _openRgbEndpoint)) { _openrgb.Dispose(); _openrgb = null; }
        if (want && _openrgb is null) { _openRgbEndpoint = ep; _openrgb = new OpenRgbProvider(() => _openRgbEndpoint, _restore); }
    }

    /// <summary>Quellen nur starten, wenn eingeschaltet UND die gerade gezeigte Szene sie nutzt – sonst sofort stoppen.</summary>
    private void EnsureCaptures(AmbientSettings s, SystemSnapshot? snap, bool active)
    {
        var sc = active ? Scene(s, EffectiveScene(s, snap, DateTime.Now).id) : null;
        bool Uses(string[] fx) => sc?.Layers.Any(l => l.Enabled && fx.Contains(l.Effect)) == true;
        var wantA = active && s.AudioEnabled && Uses(AudioFx);
        if (wantA && AudioFactory is { } af)
        {
            _audio ??= af();
            if (!_audio.Running || _audioMic != s.AudioMicrophone) { try { _audio.Stop(); _audio.Start(s.AudioMicrophone); _audioMic = s.AudioMicrophone; } catch (Exception ex) { Log.Warn($"Audio Reactor: {ex.Message}", "amb-audio"); } }
        }
        else if (_audio is { Running: true }) _audio.Stop();
        var wantS = active && s.ScreenEnabled && (Uses(ScreenFx) || DateTimeOffset.UtcNow < _screenViewUntil);
        if (wantS && ScreenFactory is { } sf)
        {
            _screen ??= sf();
            var cfg = (Math.Max(0, s.ScreenMonitor), Math.Clamp(s.ScreenFps, 5, 30));
            if (!_screen.Running || _screenCfg != cfg) { try { _screen.Stop(); _screen.Start(cfg.Item1, cfg.Item2); _screenCfg = cfg; } catch (Exception ex) { Log.Warn($"Screen Sync: {ex.Message}", "amb-screen"); } }
        }
        else if (_screen is { Running: true }) { _screen.Stop(); _screenCfg = (-1, 0); }
    }

    /// <param name="strip">LED gehört zu einem Streifen am Monitor: zählt dann als Tischgerät vom Typ LED-Streifen.</param>
    private bool MaskMatches(AmbientLayer l, RgbDevice d, bool strip = false)
    {
        if (l.Devices is null || l.Devices.Count == 0) return true;
        var inCase = !strip && CaseTypes.Contains(d.Type); var type = strip ? nameof(RgbDeviceType.LedStrip) : d.Type.ToString();
        foreach (var m in l.Devices)
        {
            if (m == d.Id) return true;
            if (m == "@case" && inCase) return true;
            if (m == "@desk" && !inCase) return true;
            if (m.StartsWith("@type:") && string.Equals(m[6..], type, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    /// <summary>Nur frische Daten verwenden: älter als 1 s → Ebene bleibt durchsichtig (kein eingefrorenes Licht).</summary>
    private void FillCaptures(Effects.Ctx ctx, AmbientSettings s, DateTimeOffset now)
    {
        if (s.AudioEnabled && _audio is { Running: true, Latest: { } a } && (now - a.At).TotalSeconds < 1) ctx.Audio = a;
        if (s.ScreenEnabled && _screen is { Running: true, Latest: { } f } && (now - f.At).TotalSeconds < 1)
        {
            ctx.Screen = f; ctx.ScreenSat = Math.Clamp(s.ScreenSaturation, 0.5, 2);
            // vorherrschende Farbe: Mittel, gewichtet nach Sättigung und Helligkeit
            double r = 0, g = 0, b = 0, wsum = 1e-6;
            for (int i = 0; i < f.Rgb.Length; i += 3)
            {
                int R = f.Rgb[i], G = f.Rgb[i + 1], B = f.Rgb[i + 2]; int mx = Math.Max(R, Math.Max(G, B)), mn = Math.Min(R, Math.Min(G, B));
                var w = 0.05 + (mx - mn) / 255.0 * (mx / 255.0); r += R * w; g += G * w; b += B * w; wsum += w;
            }
            ctx.ScreenAvg = new Rgb((byte)(r / wsum), (byte)(g / wsum), (byte)(b / wsum));
        }
    }

    private (double, double) MaskSpan(AmbientLayer l, RgbDevice d, List<int> idxs, LedGeo[] g)
    {
        double u0 = double.MaxValue, u1 = double.MinValue;
        foreach (var i in idxs) if (i >= 0 && i < g.Length) { u0 = Math.Min(u0, g[i].U); u1 = Math.Max(u1, g[i].U); }
        return u0 == double.MaxValue ? (0, 1) : (u0, u1);
    }

    private double? TelemetryValue(AmbientLayer l, SystemSnapshot? snap, DateTimeOffset now)
    {
        if (l.Metric is null) return null;
        // Veraltete Messwerte lösen keine Lichteffekte aus
        if (snap is null || (now - snap.Timestamp).TotalSeconds > 8) { _ema.Remove(l.Id); return null; }
        var v = Effects.Metric(l.Metric, snap, now);
        if (v is null) { _ema.Remove(l.Id); return null; }
        if (_ema.TryGetValue(l.Id, out var e))
        {
            var dt = Math.Max(0, (now - e.at).TotalSeconds);
            var k = l.Smoothing <= 0 ? 1 : 1 - Math.Exp(-dt / l.Smoothing);
            var nv = e.v + (v.Value - e.v) * k;
            _ema[l.Id] = (nv, now); return nv;
        }
        _ema[l.Id] = (v.Value, now); return v;
    }

    private Dictionary<string, byte[]> Render(AmbientSettings s, SystemSnapshot? snap, DateTimeOffset now, AmbientScene? pv = null, double pvT = 0)
    {
        var t = pv is null ? Now : pvT;
        var (sceneId, reason) = pv is null ? EffectiveScene(s, snap, DateTime.Now) : (pv.Id, "Vorschau");
        var scene = pv ?? Scene(s, sceneId);
        if (pv is null && _xfScene != scene.Id)
        {   // Szenenwechsel: letzte Ausgabe merken und überblenden (nicht beim ersten Bild)
            if (_xfScene is not null && _frame is { } lf) { _xfFrom = new Dictionary<string, byte[]>(lf.Colors); _xfStart = t; }
            _xfScene = scene.Id;
        }
        var layers = scene.Layers.Where(l => l.Enabled).ToList();
        if (layers.Any(l => l.Solo)) layers = layers.Where(l => l.Solo).ToList();
        if (s.AlertPulse && pv is null) layers.Add(new AmbientLayer { Id = "_alert", Effect = "alert", Colors = ["#FF1E3C"] });
        var pals = layers.ToDictionary(l => l, l => (IReadOnlyList<Rgb>)l.Colors.Select(Rgb.FromHex).ToList());
        var place = Placements(s);
        var ctx = new Effects.Ctx { T = t, Snapshot = snap, StripScreens = s.Strips };
        // Gehäusemitte aus den Geräten im Gehäuse (sonst Standard)
        var caseDevs = Devices().Where(d => CaseTypes.Contains(d.Type) && place.ContainsKey(d.Id)).Select(d => place[d.Id]).ToList();
        if (caseDevs.Count > 0) { ctx.CaseX = caseDevs.Average(p => p.X + p.W / 2); ctx.CaseY = caseDevs.Average(p => p.Y + p.H / 2); }
        var tele = new Dictionary<string, double?>();
        foreach (var l in layers.Where(l => l.Effect == "telemetry")) tele[l.Id] = TelemetryValue(l, snap, now);
        ctx.Telemetry = l => tele.GetValueOrDefault(l.Id);
        var master = Math.Clamp(s.Brightness, 0, 1) * Math.Clamp(scene.Brightness, 0, 1);
        var boot = pv is null ? t - _bootStart : -1;
        var test = pv is null && _test is { } tt && tt.until > t ? tt : ((string, int?, int, double)?)null;
        if (!s.ReactiveKeys) _keys.Clear();
        // Tastendrücke auf LED-Positionen der Tastaturen abbilden
        var geos = new Dictionary<string, LedGeo[]>();
        foreach (var dv in Devices()) { var pp = place.GetValueOrDefault(dv.Id); geos[dv.Id] = FanGeometry.Layout(dv, s.FanChannels, pp?.W ?? 1, pp?.H ?? 1); }
        if (s.ReactiveKeys)
        {
            var hits = new List<Effects.KeyHit>(); var heat = new Dictionary<string, double>();
            var kbs = Devices().Where(d => d.Type is RgbDeviceType.Keyboard or RgbDeviceType.Keypad && place.ContainsKey(d.Id)).ToList();
            int Led(RgbDevice d, string key) { var ck = d.Id + "|" + key + "|" + d.Leds.Count; if (!_keyLedCache.TryGetValue(ck, out var i)) _keyLedCache[ck] = i = KeyNames.FindLed(d, key); return i; }
            foreach (var pr in _keys.Recent(t))
                foreach (var kb in kbs)
                {
                    var i = Led(kb, pr.Key); if (i < 0) continue;
                    var pl = place[kb.Id]; var g = geos[kb.Id][i];
                    var (hx, hy) = pl.At(g.U, g.V); hits.Add(new Effects.KeyHit(hx, hy, kb.Id, i, pr.T));
                }
            foreach (var (key, v) in _keys.Heat(t))
                foreach (var kb in kbs) { var i = Led(kb, key); if (i >= 0) heat[kb.Id + "|" + i] = v; }
            ctx.Hits = [.. hits]; ctx.Heat = heat;
        }
        if (pv is not null && layers.Any(l => l.Effect is "motion-midas" or "motion-sentience"))
        {   // Vorschau von Tasten-Choreografien: gleichmäßig verteilte, simulierte Tastendrücke (nur virtuell, die Vorschau weist darauf hin)
            var kb = Devices().FirstOrDefault(d => d.Type is RgbDeviceType.Keyboard && place.ContainsKey(d.Id) && d.Leds.Count > 0);
            if (kb is not null)
            {
                var syn = new List<Effects.KeyHit>(ctx.Hits); var pl = place[kb.Id];
                for (var j = Math.Floor(t / 0.7) - 5; j <= Math.Floor(t / 0.7); j++)
                {
                    var tj = j * 0.7 + Motion.Hash(j, 3) * 0.25; if (tj > t) continue;
                    var i = (int)(Motion.Hash(j, 7) * kb.Leds.Count) % kb.Leds.Count; var g = geos[kb.Id][i]; var (hx, hy) = pl.At(g.U, g.V);
                    syn.Add(new Effects.KeyHit(hx, hy, kb.Id, i, tj));
                }
                ctx.Hits = [.. syn];
            }
        }
        var rpms = snap?.Board?.Fans.Where(f => f.Rpm is > 100 && !f.Name.Contains("Pump", StringComparison.OrdinalIgnoreCase)).Select(f => f.Rpm!.Value).ToList();
        ctx.CaseRpm = rpms is { Count: > 0 } ? rpms.Average() : null;
        FillCaptures(ctx, s, now);
        var frame = new Dictionary<string, byte[]>();
        // Streifen hinter dem Monitor: eigene Lage auf dem Tisch (Monitor mittig über den Tischgeräten) und Bildschirmrand für Screen Sync
        var desk = Devices().Where(d => !CaseTypes.Contains(d.Type) && place.ContainsKey(d.Id)).Select(d => place[d.Id]).ToList();
        var monCx = desk.Count > 0 ? (desk.Min(p => p.X) + desk.Max(p => p.X + p.W)) / 2 : Effects.DeskW / 2;
        var monW = Math.Clamp(s.MonitorWidthCm, 40, 140);
        ctx.MonX = monCx; ctx.ReducedMotion = s.ReducedMotion;
        if (pv is not null) ctx.LastEvent = _ => 0;   // Vorschau einer ausgelösten Choreografie: läuft ab Zeit 0
        if (pv is null && s.ReactionsEnabled)
        {
            _react.Update(t, s.Reactions, snap, ctx.Audio, ctx.Hits, ctx.CaseX, ctx.CaseY, monCx); ctx.Events = [.. _react.Recent]; ctx.LastEvent = _react.LastFired;
            var target = _react.Idle ? Math.Clamp(s.IdleDim, 0.1, 1) : 1; var dti = _idleT > 0 ? Math.Clamp(t - _idleT, 0, 1) : 0; _idleK += (target - _idleK) * (1 - Math.Exp(-dti / 2.5)); _idleT = t;
            master *= _idleK;
        }
        var strips = new Dictionary<string, StripPoint?[]>();
        var mirrorOf = s.Strips.Where(x => x.Mirror).ToDictionary(x => x.DeviceId + "|" + x.Zone, x => x.Mode);
        var stripIdx = s.Strips.Select((x, i) => (x, i)).ToDictionary(q => q.x.DeviceId + "|" + q.x.Zone, q => q.i); var power = new Dictionary<string, (double, double)>();
        var tauOf = s.Strips.Where(x => x.SmoothMs > 0).ToDictionary(x => x.DeviceId + "|" + x.Zone, x => Math.Clamp(x.SmoothMs, 0, 3000) / 1000.0);
        var fdt = 0.0; if (pv is null) { fdt = _smoothT > 0 ? Math.Clamp(t - _smoothT, 0, 0.5) : 0; _smoothT = t; }
        foreach (var sc0 in s.Strips)
            if (Devices().FirstOrDefault(x => x.Id == sc0.DeviceId) is { } sd && sd.Zones.FirstOrDefault(z => z.Name == sc0.Zone) is { } sz)
            {
                var lay = StripGeometry.Layout(sc0, sz.Count);
                var full = strips.TryGetValue(sd.Id, out var ex) ? ex : new StripPoint?[sd.Leds.Count];
                for (int k = 0; k < lay.Length && sz.Start + k < full.Length; k++) full[sz.Start + k] = lay[k];
                strips[sd.Id] = full;
            }

        foreach (var p in Providers())
            foreach (var d in p.Devices)
            {
                if (!place.TryGetValue(d.Id, out var pl)) continue;
                var buf = new Rgb[d.Leds.Count];
                for (int i = 0; i < d.Leds.Count; i++)
                {
                    var led = d.Leds[i]; var g = geos[d.Id][i];
                    var (wx, wy) = pl.At(g.U, g.V);
                    var zz = d.Zones.FirstOrDefault(z => z.Name == led.Zone); var chain = zz is { Count: > 1 } ? (i - zz.Start + 0.5) / zz.Count : double.NaN;
                    var pt = new Effects.Point(wx, wy, g.U, g.V, led.Index, d.Id, d.Type.ToString(), g.Fan, g.Fans, g.Ring, Chain: chain);
                    if (strips.TryGetValue(d.Id, out var sp) && i < sp.Length && sp[i] is { } q)
                    {   // Rand des Bildschirms für Screen Sync: knapp innerhalb des Bildes abtasten
                        var sxx = q.Edge == "left" ? 0.02 : q.Edge == "right" ? 0.98 : q.Mx; var syy = q.Edge == "top" ? 0.03 : q.Edge == "bottom" ? 0.97 : q.My;
                        pt = new Effects.Point(monCx - monW / 2 + q.Mx * monW, 3 + q.My * 2, q.Mx, q.My, led.Index, d.Id, "LedStrip", -1, 0, double.NaN, sxx, syy, chain, q.Edge, mirrorOf.TryGetValue(d.Id + "|" + led.Zone, out var mm) ? (mm == "tb" ? sxx : 1 - sxx) : double.NaN, mm is "tb" or "tb-rev" ? 1 - syy : double.NaN, stripIdx.TryGetValue(d.Id + "|" + led.Zone, out var six) ? six : -1);
                    }
                    var c = Rgb.Black; var isStrip = pt.DeviceKind == "LedStrip" && d.Type != RgbDeviceType.LedStrip || d.Type == RgbDeviceType.LedStrip;
                    foreach (var l in layers)
                    {
                        if (!MaskMatches(l, d, isStrip && !double.IsNaN(pt.Sx))) continue;
                        var ptl = pt;
                        if (l.LedMask is { Count: > 0 } lm)
                        {
                            if (!lm.TryGetValue(d.Id, out var idxs) || !idxs.Contains(i)) continue;
                            // Balken entlang der maskierten LEDs (z. B. F1–F12) statt entlang des ganzen Geräts
                            var (u0, u1) = MaskSpan(l, d, idxs, geos[d.Id]);
                            var ul = u1 > u0 ? (pt.U - u0) / (u1 - u0) : 0.5;
                            // Raumeffekte (Lauflicht, Welle …) laufen über die Auswahl statt über den ganzen Tisch; Tasten-Reaktionen behalten die echte Position
                            ptl = l.Effect.StartsWith("react-") ? pt with { U = ul } : pt with { U = ul, X = ul * Effects.DeskW };
                        }
                        var (lc, a) = Effects.EvalWithBase(l, pals[l], ptl, ctx);
                        c = Effects.Blend(c, lc.Scale(Math.Clamp(l.Brightness, 0, 1)), a * Math.Clamp(l.Opacity, 0, 1), l.Blend);
                    }
                    if (ctx.Events.Count > 0) { var (ac, aa) = Reactions.Accent(pt, t, ctx.Events); if (aa > 0.002) c = Effects.Blend(c, ac, aa * 0.85, "screen"); }
                    if (boot is >= 0 and < 3.6)
                    {
                        // Boot-Sequenz: eine Lichtwelle läuft von links nach rechts durch alle Geräte
                        var front = boot / 3 * 1.25 - 0.1; var x = pt.X / Effects.DeskW;
                        var a = Math.Exp(-Math.Pow((x - front) / 0.06, 2));
                        c = x > front + 0.05 ? c.Scale(Math.Max(0, 1 - (boot / 0.6))) : c;
                        c = Effects.Blend(c, new Rgb(0, 229, 255), a, "screen");
                    }
                    c = c.Scale(master);
                    if (s.DeviceBrightness.TryGetValue(d.Id, out var db) && db < 0.999) c = c.Scale(Math.Clamp(db, 0, 1));
                    if (pv is null && isStrip && tauOf.Count > 0 && tauOf.TryGetValue(d.Id + "|" + led.Zone, out var tau))
                    {   // weich nachführen (Testlicht bleibt hart, damit das Lauflicht exakt ist)
                        if (!_smooth.TryGetValue(d.Id, out var sm) || sm.Length != d.Leds.Count * 3) _smooth[d.Id] = sm = new float[d.Leds.Count * 3];
                        var kk = fdt <= 0 ? 1 : 1 - Math.Exp(-fdt / tau);
                        sm[i * 3] += (float)((c.R - sm[i * 3]) * kk); sm[i * 3 + 1] += (float)((c.G - sm[i * 3 + 1]) * kk); sm[i * 3 + 2] += (float)((c.B - sm[i * 3 + 2]) * kk);
                        c = new Rgb((byte)Math.Clamp(sm[i * 3] + 0.5, 0, 255), (byte)Math.Clamp(sm[i * 3 + 1] + 0.5, 0, 255), (byte)Math.Clamp(sm[i * 3 + 2] + 0.5, 0, 255));
                    }
                    if (test is { } te && te.Item1 == d.Id)
                    {
                        if (_testChase && te.Item2 is int st0)
                        {
                            var lap = (te.Item4 - _testFrom) / 2; var fr = ((t - _testFrom) % lap) / lap; var head = st0 + (int)(fr * te.Item3);
                            var dd = head - i;   // Kopf weiß, kurzer Schweif, Rest des Bereichs schwach, alles andere aus
                            c = i < st0 || i >= st0 + te.Item3 ? Rgb.Black : dd == 0 ? new Rgb(255, 255, 255) : dd is > 0 and <= 4 ? new Rgb(0, (byte)(200 - dd * 40), 255) : new Rgb(12, 12, 16);
                        }
                        else
                        {
                            var on = 0.5 - 0.5 * Math.Cos(t * Math.PI * 2 / 1.2);
                            c = te.Item2 is null || (i >= te.Item2 && i < te.Item2 + te.Item3) ? Rgb.Lerp(new Rgb(30, 30, 30), new Rgb(255, 255, 255), on) : new Rgb(10, 10, 10);
                        }
                    }
                    buf[i] = c;
                }
                // LED-Leisten: Helligkeit des logischen Geräts, danach Stromgrenze (gilt auch für Testlicht – Schutz geht vor)
                foreach (var sc0 in s.Strips)
                {
                    if (sc0.DeviceId != d.Id || d.Zones.FirstOrDefault(z => z.Name == sc0.Zone) is not { } sz) continue;
                    if (sc0.Brightness < 0.999 && !(test is { } tb && tb.Item1 == d.Id))
                        for (int i = sz.Start; i < Math.Min(buf.Length, sz.Start + sz.Count); i++) buf[i] = buf[i].Scale(Math.Clamp(sc0.Brightness, 0, 1));
                    power[d.Id + "|" + sz.Name] = StripPower.Limit(buf, sz.Start, sz.Count, sc0);
                }
                var xk = (t - _xfStart) / CrossfadeSec;
                if (pv is null && xk is >= 0 and < 1 && _xfFrom.TryGetValue(d.Id, out var from) && from.Length == buf.Length * 3 && !(test is { } tx && tx.Item1 == d.Id))
                {
                    var e = xk * xk * (3 - 2 * xk);
                    for (int i = 0; i < buf.Length; i++) buf[i] = Rgb.Lerp(new Rgb(from[i * 3], from[i * 3 + 1], from[i * 3 + 2]), buf[i], e);
                }
                var bytes = new byte[buf.Length * 3];
                for (int i = 0; i < buf.Length; i++) { bytes[i * 3] = buf[i].R; bytes[i * 3 + 1] = buf[i].G; bytes[i * 3 + 2] = buf[i].B; }
                frame[d.Id] = bytes;

                // Hardware nur, wenn eingeschaltet, das Gerät freigegeben ist und einen Echtzeit-Modus hat
                if (pv is null && s.Enabled && pl.Enabled && d.DirectCapable)
                {
                    try
                    {
                        var due = !_lastWrite.TryGetValue(d.Id, out var lw) || t - lw.t >= 1.0 / Math.Max(1, d.MaxFps);
                        var changed = !_lastWrite.ContainsKey(d.Id) || !lw.sent.AsSpan().SequenceEqual(bytes) || t - lw.t > 0.5;
                        if (due && changed && p.TakeControl(d)) { p.Write(d, buf); _lastWrite[d.Id] = (t, bytes); }
                    }
                    catch (Exception ex) { Log.Warn($"RGB: Schreiben auf {d.Name} fehlgeschlagen – {ex.Message}", "rgb-write"); }
                }
                else if (pv is null && s.Enabled && !pl.Enabled && _lastWrite.Remove(d.Id)) { try { p.Release(d); } catch { } }
            }
        if (pv is not null) return frame;
        _stripPower = power;
        _frame = new AmbientFrame(Math.Round(t, 3), frame, scene.Id, reason, Math.Round(_fps, 1), Math.Round(_frameMs, 2));
        return frame;
    }

    public void Dispose()
    {
        _stop = true; _wake.Set();
        try { _audio?.Dispose(); } catch { }
        try { _screen?.Dispose(); } catch { }
        try { _thread.Join(3000); } catch { }
        foreach (var p in Providers()) { try { p.ReleaseAll(); } catch { } try { p.Dispose(); } catch { } }
    }
}
