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
public sealed class AmbientEngine : IDisposable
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
    private (string device, int? led, double until)? _test;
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

    /// <summary>Oberfläche ist offen: Vorschau berechnen und Geräte suchen (ohne Hardware zu steuern).</summary>
    public void Preview() { _previewUntil = DateTimeOffset.UtcNow.AddSeconds(6); _wake.Set(); }
    public void Wake() => _wake.Set();
    public void Test(string deviceId, int? led) { _test = (deviceId, led, Now + 3); _wake.Set(); }
    public void PlayBoot() { _bootStart = Now; _wake.Set(); }
    private double Now => _clock.Elapsed.TotalSeconds;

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
        RgbDeviceType.Keyboard or RgbDeviceType.Keypad => new() { X = 34 + nth * 4, Y = 62 + nth * 20, W = 46, H = 16 },
        RgbDeviceType.Mousemat => new() { X = 92, Y = 52 + nth * 6, W = 92, H = 40 },
        RgbDeviceType.Mouse => new() { X = 160, Y = 66, W = 7, H = 12 },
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
        if (s.AutoGameEnabled && snap?.ActiveSession is { } g) return (s.AutoGameScene, $"Spiel erkannt: {g.Game}");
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
                if (active)
                {
                    foreach (var p in Providers()) { try { p.Poll(now); } catch (Exception ex) { Log.Warn($"RGB-Provider {p.Name}: {ex.Message}", "rgb-poll"); } }
                    if (now >= _nextConflictScan) { _nextConflictScan = now.AddSeconds(15); _conflicts = RgbConflicts.Detect(); OpenRgbProcessRunning = RgbConflicts.OpenRgbRunning(); }
                    var sw = Stopwatch.StartNew();
                    Render(s, snap, now);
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

    private void EnsureProviders(AmbientSettings s, bool active)
    {
        if ((s.SimulationEnabled || _demo) && _sim is null) _sim = new SimulationRgbProvider();
        if (!(s.SimulationEnabled || _demo) && _sim is not null) { _sim.Dispose(); _sim = null; }
        var ep = (s.OpenRgbHost, s.OpenRgbPort);
        var want = s.OpenRgbEnabled && !_demo && active;
        if (_openrgb is not null && (!s.OpenRgbEnabled || ep != _openRgbEndpoint)) { _openrgb.Dispose(); _openrgb = null; }
        if (want && _openrgb is null) { _openRgbEndpoint = ep; _openrgb = new OpenRgbProvider(() => _openRgbEndpoint, _restore); }
    }

    private bool MaskMatches(AmbientLayer l, RgbDevice d)
    {
        if (l.Devices is null || l.Devices.Count == 0) return true;
        foreach (var m in l.Devices)
        {
            if (m == d.Id) return true;
            if (m == "@case" && CaseTypes.Contains(d.Type)) return true;
            if (m == "@desk" && !CaseTypes.Contains(d.Type)) return true;
            if (m.StartsWith("@type:") && string.Equals(m[6..], d.Type.ToString(), StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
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

    private void Render(AmbientSettings s, SystemSnapshot? snap, DateTimeOffset now)
    {
        var t = Now;
        var (sceneId, reason) = EffectiveScene(s, snap, DateTime.Now);
        var scene = Scene(s, sceneId);
        var layers = scene.Layers.Where(l => l.Enabled).ToList();
        if (layers.Any(l => l.Solo)) layers = layers.Where(l => l.Solo).ToList();
        if (s.AlertPulse) layers.Add(new AmbientLayer { Id = "_alert", Effect = "alert", Colors = ["#FF1E3C"] });
        var pals = layers.ToDictionary(l => l, l => (IReadOnlyList<Rgb>)l.Colors.Select(Rgb.FromHex).ToList());
        var place = Placements(s);
        var ctx = new Effects.Ctx { T = t, Snapshot = snap };
        // Gehäusemitte aus den Geräten im Gehäuse (sonst Standard)
        var caseDevs = Devices().Where(d => CaseTypes.Contains(d.Type) && place.ContainsKey(d.Id)).Select(d => place[d.Id]).ToList();
        if (caseDevs.Count > 0) { ctx.CaseX = caseDevs.Average(p => p.X + p.W / 2); ctx.CaseY = caseDevs.Average(p => p.Y + p.H / 2); }
        var tele = new Dictionary<string, double?>();
        foreach (var l in layers.Where(l => l.Effect == "telemetry")) tele[l.Id] = TelemetryValue(l, snap, now);
        ctx.Telemetry = l => tele.GetValueOrDefault(l.Id);
        var master = Math.Clamp(s.Brightness, 0, 1) * Math.Clamp(scene.Brightness, 0, 1);
        var boot = t - _bootStart;
        var test = _test is { } tt && tt.until > t ? tt : ((string, int?, double)?)null;
        var frame = new Dictionary<string, byte[]>();

        foreach (var p in Providers())
            foreach (var d in p.Devices)
            {
                if (!place.TryGetValue(d.Id, out var pl)) continue;
                var buf = new Rgb[d.Leds.Count];
                for (int i = 0; i < d.Leds.Count; i++)
                {
                    var led = d.Leds[i];
                    var pt = new Effects.Point(pl.X + led.U * pl.W, pl.Y + led.V * pl.H, led.U, led.V, led.Index, d.Id, d.Type.ToString());
                    var c = Rgb.Black;
                    foreach (var l in layers)
                    {
                        if (!MaskMatches(l, d)) continue;
                        var (lc, a) = Effects.Eval(l, pals[l], pt, ctx);
                        c = Effects.Blend(c, lc.Scale(Math.Clamp(l.Brightness, 0, 1)), a * Math.Clamp(l.Opacity, 0, 1), l.Blend);
                    }
                    if (boot is >= 0 and < 3.6)
                    {
                        // Boot-Sequenz: eine Lichtwelle läuft von links nach rechts durch alle Geräte
                        var front = boot / 3 * 1.25 - 0.1; var x = pt.X / Effects.DeskW;
                        var a = Math.Exp(-Math.Pow((x - front) / 0.06, 2));
                        c = x > front + 0.05 ? c.Scale(Math.Max(0, 1 - (boot / 0.6))) : c;
                        c = Effects.Blend(c, new Rgb(0, 229, 255), a, "screen");
                    }
                    c = c.Scale(master);
                    if (test is { } te && te.Item1 == d.Id)
                    {
                        var on = 0.5 - 0.5 * Math.Cos(t * Math.PI * 2 / 1.2);
                        c = te.Item2 is null || te.Item2 == i ? Rgb.Lerp(new Rgb(30, 30, 30), new Rgb(255, 255, 255), on) : new Rgb(10, 10, 10);
                    }
                    buf[i] = c;
                }
                var bytes = new byte[buf.Length * 3];
                for (int i = 0; i < buf.Length; i++) { bytes[i * 3] = buf[i].R; bytes[i * 3 + 1] = buf[i].G; bytes[i * 3 + 2] = buf[i].B; }
                frame[d.Id] = bytes;

                // Hardware nur, wenn eingeschaltet, das Gerät freigegeben ist und einen Echtzeit-Modus hat
                if (s.Enabled && pl.Enabled && d.DirectCapable)
                {
                    try
                    {
                        var due = !_lastWrite.TryGetValue(d.Id, out var lw) || t - lw.t >= 1.0 / Math.Max(1, d.MaxFps);
                        var changed = !_lastWrite.ContainsKey(d.Id) || !lw.sent.AsSpan().SequenceEqual(bytes) || t - lw.t > 0.5;
                        if (due && changed && p.TakeControl(d)) { p.Write(d, buf); _lastWrite[d.Id] = (t, bytes); }
                    }
                    catch (Exception ex) { Log.Warn($"RGB: Schreiben auf {d.Name} fehlgeschlagen – {ex.Message}", "rgb-write"); }
                }
                else if (s.Enabled && !pl.Enabled && _lastWrite.Remove(d.Id)) { try { p.Release(d); } catch { } }
            }
        _frame = new AmbientFrame(Math.Round(t, 3), frame, scene.Id, reason, Math.Round(_fps, 1), Math.Round(_frameMs, 2));
    }

    public void Dispose()
    {
        _stop = true; _wake.Set();
        try { _thread.Join(3000); } catch { }
        foreach (var p in Providers()) { try { p.ReleaseAll(); } catch { } try { p.Dispose(); } catch { } }
    }
}
