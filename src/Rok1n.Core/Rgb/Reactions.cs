using Rok1n.Core.Models;

namespace Rok1n.Core.Rgb;

/// <summary>Einstellbare Reaktion: Schwelle, Hysterese (Wiederscharf erst unterhalb Schwelle − Hysterese), Glättung (Sekunden), Abklingzeit.</summary>
public sealed class ReactionRule
{
    public string Kind { get; set; } = "";
    public bool Enabled { get; set; } = true;
    public double Threshold { get; set; }
    public double Hysteresis { get; set; }
    public double Smoothing { get; set; }
    public double Cooldown { get; set; } = 10;
}

/// <summary>Ausgelöstes Ereignis mit Ursprung auf dem Schreibtisch (cm).</summary>
public readonly record struct MotionEvent(string Kind, double T, double X, double Y, double Strength);

/// <summary>
/// Erkennt Ereignisse für reaktive Lichtchoreografien – nur aus echten Messwerten und Eingaben.
/// Jede Regel hat Glättung (gleitender Mittelwert), Hysterese und Abklingzeit, damit nichts ständig neu auslöst.
/// </summary>
public sealed class Reactions
{
    public static readonly (string Kind, string Label, string Unit)[] Kinds =
    [
        ("game.start", "Spielstart", ""), ("game.end", "Spielende", ""), ("key", "Tastendruck", ""),
        ("cpu.load", "CPU-Auslastung über", "%"), ("gpu.load", "GPU-Auslastung über", "%"), ("temp.rise", "CPU-Temperatur steigt um", "°C in 30 s"),
        ("fps.target", "FPS-Ziel erreicht", "FPS"), ("warning", "Systemwarnung", ""), ("audio.beat", "Musikimpuls (Bass)", ""),
        ("idle", "Inaktiv nach", "min"), ("resume", "Rückkehr aus dem Energiesparmodus nach", "s Pause"),
    ];

    public static List<ReactionRule> Defaults() =>
    [
        new() { Kind = "game.start", Cooldown = 10 }, new() { Kind = "game.end", Cooldown = 10 }, new() { Kind = "key", Enabled = false, Cooldown = 0.15 },
        new() { Kind = "cpu.load", Threshold = 85, Hysteresis = 15, Smoothing = 3, Cooldown = 30 },
        new() { Kind = "gpu.load", Threshold = 90, Hysteresis = 15, Smoothing = 3, Cooldown = 30 },
        new() { Kind = "temp.rise", Threshold = 8, Smoothing = 2, Cooldown = 60 },
        new() { Kind = "fps.target", Threshold = 144, Hysteresis = 10, Smoothing = 3, Cooldown = 60 },
        new() { Kind = "warning", Cooldown = 30 }, new() { Kind = "audio.beat", Enabled = false, Cooldown = 0.5 },
        new() { Kind = "idle", Threshold = 10, Cooldown = 0 }, new() { Kind = "resume", Threshold = 30, Cooldown = 60 },
    ];

    private readonly Dictionary<string, double> _ema = new(), _lastFire = new();
    private readonly Dictionary<string, bool> _armed = new();
    private readonly Queue<(double t, double v)> _temp = new();
    private bool? _inGame; private double _gameChange = -1; private int _alerts; private DateTimeOffset _beat; private double _lastT = double.NaN;
    private readonly List<MotionEvent> _recent = new();
    public double LastInput = double.NaN;
    /// <summary>Aktuell inaktiv (keine Eingabe seit der eingestellten Zeit) – dimmt sanft.</summary>
    public bool Idle { get; private set; }
    public IReadOnlyList<MotionEvent> Recent => _recent;
    public double? LastFired(string kind) => _lastFire.TryGetValue(kind, out var v) ? v : null;

    private static ReactionRule? R(IEnumerable<ReactionRule> rules, string k) => rules.FirstOrDefault(r => r.Kind == k && r.Enabled);
    private bool Ready(ReactionRule r, double t) => !_lastFire.TryGetValue(r.Kind, out var lf) || t - lf >= Math.Max(0, r.Cooldown);
    private double Ema(string k, double v, double tau, double dt) { if (!_ema.TryGetValue(k, out var e) || tau <= 0) return _ema[k] = v; var a = dt <= 0 ? 0 : 1 - Math.Exp(-dt / tau); return _ema[k] = e + (v - e) * a; }

    /// <summary>Ein Schritt (t in Sekunden, gemeinsame Effektzeit). Gibt neu ausgelöste Ereignisse zurück.</summary>
    public List<MotionEvent> Update(double t, IReadOnlyList<ReactionRule> rules, SystemSnapshot? s, AudioFrame? audio, Effects.KeyHit[] hits, double caseX, double caseY, double monX)
    {
        var fired = new List<MotionEvent>(); var dt = double.IsNaN(_lastT) ? 0 : t - _lastT;
        void Fire(ReactionRule r, double x, double y, double str) { if (!Ready(r, t)) return; _lastFire[r.Kind] = t; var e = new MotionEvent(r.Kind, t, x, y, Math.Clamp(str, 0.2, 1)); fired.Add(e); _recent.Add(e); }
        // Rückkehr aus dem Energiesparmodus: lange Pause zwischen zwei Schritten
        if (R(rules, "resume") is { } rr && dt > Math.Max(5, rr.Threshold)) Fire(rr, 0, Motion.Hh / 2, 1);
        _lastT = t;
        foreach (var h in hits) if (double.IsNaN(LastInput) || h.T > LastInput) { LastInput = h.T; if (R(rules, "key") is { } rk && t - h.T < 0.2) Fire(rk, h.X, h.Y, 0.6); }
        // Spiel: Wechsel muss 3 s stabil sein (Entprellung)
        var inGame = s?.ActiveSession is not null;
        if (_inGame is null) _inGame = inGame;
        else if (inGame != _inGame) { if (_gameChange < 0) _gameChange = t; else if (t - _gameChange >= 3) { _inGame = inGame; _gameChange = -1; if (R(rules, inGame ? "game.start" : "game.end") is { } rg) Fire(rg, monX, 4, 1); } }
        else _gameChange = -1;
        // Auslastung mit Glättung und Hysterese
        void Load(string kind, double? v, double x, double y)
        {
            if (R(rules, kind) is not { } r || v is not double val) return;
            var e = Ema(kind, val, r.Smoothing, dt); var armed = _armed.GetValueOrDefault(kind, true);
            if (armed && e >= r.Threshold) { _armed[kind] = false; Fire(r, x, y, (e - r.Threshold) / 15 + 0.6); }
            else if (!armed && e < r.Threshold - Math.Max(0, r.Hysteresis)) _armed[kind] = true;
        }
        Load("cpu.load", s?.Cpu?.Load, caseX, caseY);
        Load("gpu.load", s?.Gpus.FirstOrDefault()?.Load, caseX, caseY);
        if (s?.Frames is { Available: true, Fps: { } fps }) Load("fps.target", fps, monX, 4);
        // Temperaturanstieg: geglättete CPU-Temperatur, Anstieg innerhalb von 30 s
        if (R(rules, "temp.rise") is { } rt && s?.Cpu?.PackageTemp is double ct)
        {
            var e = Ema("temp", ct, rt.Smoothing, dt); _temp.Enqueue((t, e)); while (_temp.Count > 0 && t - _temp.Peek().t > 30) _temp.Dequeue();
            var min = _temp.Min(q => q.v); var armed = _armed.GetValueOrDefault("temp.rise", true);
            if (armed && e - min >= rt.Threshold) { _armed["temp.rise"] = false; Fire(rt, caseX, caseY, (e - min) / (rt.Threshold * 2)); }
            else if (!armed && e - min < rt.Threshold * 0.4) _armed["temp.rise"] = true;
        }
        // neue Warnung
        var alerts = s?.Alerts.Count(a => a.Severity is AlertSeverity.Warning or AlertSeverity.Critical) ?? 0;
        if (alerts > _alerts && R(rules, "warning") is { } rw) Fire(rw, caseX, caseY, 1);
        _alerts = alerts;
        // Musikimpuls aus der Beat-Erkennung des Audio Reactors (nur wenn eingeschaltet)
        if (audio is { } au && au.LastBeat > _beat) { _beat = au.LastBeat; if (R(rules, "audio.beat") is { } ra) Fire(ra, caseX, caseY, au.Bands.Length > 0 ? au.Bands[0] : au.Level); }
        // Inaktivität (Zustand, kein Ereignis)
        Idle = R(rules, "idle") is { } ri && !double.IsNaN(LastInput) && t - LastInput > ri.Threshold * 60;
        _recent.RemoveAll(e => t - e.T > 4 || e.T > t);
        return fired;
    }

    /// <summary>Farbe je Ereignisart.</summary>
    public static Rgb ColorOf(string kind) => kind switch
    {
        "game.start" => new Rgb(120, 240, 255), "game.end" => new Rgb(140, 100, 255), "key" => new Rgb(255, 200, 90),
        "cpu.load" => new Rgb(255, 150, 40), "gpu.load" => new Rgb(61, 220, 132), "temp.rise" => new Rgb(255, 106, 42),
        "fps.target" => new Rgb(0, 255, 156), "warning" => new Rgb(255, 59, 79), "audio.beat" => new Rgb(255, 46, 136), "resume" => new Rgb(0, 229, 255),
        _ => new Rgb(255, 255, 255),
    };

    /// <summary>Lichtakzent eines Ereignisses an einem Punkt: weiche Welle vom Ursprung (Rückkehr: Lichtschweif von links nach rechts).</summary>
    public static (Rgb c, double a) Accent(Effects.Point p, double t, IReadOnlyList<MotionEvent> evs)
    {
        double best = 0; var col = Rgb.Black;
        foreach (var e in evs)
        {
            var age = t - e.T; if (age < 0 || age > 4) continue; double v;
            if (e.Kind == "resume") { var front = age / 2.5 * (Motion.W + 60) - 30; v = Math.Exp(-Math.Pow((p.X - front) / 14, 2)) + (p.X < front ? Math.Exp(-(front - p.X) / 60) * 0.3 * Math.Exp(-age) : 0); }
            else
            {
                var d = Math.Sqrt(Math.Pow(p.X - e.X, 2) + Math.Pow(p.Y - e.Y, 2));
                var beat = e.Kind is "audio.beat" or "key"; var speed = beat ? 200 : 150; var w = beat ? 10 : 16; var decay = beat ? 0.6 : 1.4;
                v = Math.Exp(-Math.Pow((d - age * speed) / w, 2)) * Math.Exp(-age / decay) * (age < 0.12 ? age / 0.12 : 1);
                if (e.Kind == "warning") v = Math.Max(v, 0.35 * Math.Exp(-d / 60) * Math.Pow(Math.Sin(Math.Min(age, 2.4) / 2.4 * Math.PI * 2), 2));   // zwei weiche Pulse
            }
            v *= e.Strength;
            if (v > best) { best = v; col = ColorOf(e.Kind); }
        }
        return (col, Math.Clamp(best, 0, 1));
    }
}
