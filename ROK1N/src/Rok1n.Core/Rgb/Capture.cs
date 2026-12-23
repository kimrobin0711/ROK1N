namespace Rok1n.Core.Rgb;

/*
 * Etappe C: Audio Reactor und Screen Sync.
 * Beide Quellen laufen nur, wenn sie ausdrücklich eingeschaltet sind UND die aktive Szene sie nutzt.
 * Gespeichert oder übertragen wird nichts: Audio wird sofort zu 16 Frequenzbändern verdichtet,
 * der Bildschirm zu einem kleinen Farbraster (48 × 27). Nur das jeweils letzte Ergebnis liegt im Arbeitsspeicher.
 */

/// <summary>Verdichtetes Audiosignal: 16 Bänder (0..1), Gesamtpegel, Zeitpunkt des letzten Beats (Sekunden, Engine-Uhr unabhängig).</summary>
public sealed record AudioFrame(float[] Bands, float Level, DateTimeOffset LastBeat, DateTimeOffset At);
/// <summary>Bildschirm als kleines RGB-Raster.</summary>
public sealed record ScreenFrame(int W, int H, byte[] Rgb, DateTimeOffset At);

public interface IAudioCapture : IDisposable
{
    bool Running { get; }
    bool Simulated { get; }
    string Source { get; }
    string? Error { get; }
    AudioFrame? Latest { get; }
    void Start(bool microphone);
    void Stop();
}

public interface IScreenCapture : IDisposable
{
    bool Running { get; }
    bool Simulated { get; }
    string? Error { get; }
    ScreenFrame? Latest { get; }
    IReadOnlyList<string> Monitors();
    void Start(int monitor, int fps);
    void Stop();
}

/// <summary>FFT-Analyse: Samples rein, 16 logarithmische Bänder mit automatischer Verstärkung und Beat-Erkennung raus.</summary>
public sealed class AudioAnalyzer
{
    public const int N = 1024, Bands = 16;
    private readonly float[] _buf = new float[N];
    private int _fill;
    private readonly float[] _smooth = new float[Bands];
    private float _peak = 1e-4f, _bassAvg;
    private DateTimeOffset _lastBeat = DateTimeOffset.MinValue;
    public AudioFrame? Latest { get; private set; }

    /// <summary>Mono-Samples (−1..1) anhängen; liefert neue Frames, sobald genug Daten da sind (Überlappung 50 %).</summary>
    public void Feed(ReadOnlySpan<float> samples, int sampleRate, DateTimeOffset now)
    {
        foreach (var s in samples)
        {
            _buf[_fill++] = s;
            if (_fill == N) { Analyze(sampleRate, now); Array.Copy(_buf, N / 2, _buf, 0, N / 2); _fill = N / 2; }
        }
    }

    private void Analyze(int rate, DateTimeOffset now)
    {
        var re = new double[N]; var im = new double[N];
        for (int i = 0; i < N; i++) re[i] = _buf[i] * (0.5 - 0.5 * Math.Cos(2 * Math.PI * i / (N - 1)));
        Fft(re, im);
        var mags = new double[N / 2];
        for (int i = 0; i < N / 2; i++) mags[i] = Math.Sqrt(re[i] * re[i] + im[i] * im[i]) / N;
        var bands = new float[Bands]; double lo = 40, hi = Math.Min(16000, rate / 2.0);
        for (int b = 0; b < Bands; b++)
        {
            var f0 = lo * Math.Pow(hi / lo, (double)b / Bands); var f1 = lo * Math.Pow(hi / lo, (double)(b + 1) / Bands);
            int i0 = Math.Max(1, (int)(f0 * N / rate)), i1 = Math.Max(i0 + 1, (int)(f1 * N / rate));
            double sum = 0; for (int i = i0; i < Math.Min(i1, mags.Length); i++) sum += mags[i];
            bands[b] = (float)(sum / Math.Max(1, i1 - i0) * (1 + b * 0.18)); // Höhen leicht anheben
        }
        // automatische Verstärkung: langsam fallender Spitzenwert
        var max = bands.Max(); _peak = Math.Max(max, _peak * 0.995f); var norm = 1 / Math.Max(_peak, 1e-4f);
        double level = 0;
        for (int b = 0; b < Bands; b++)
        {
            var v = Math.Clamp(bands[b] * norm, 0, 1);
            // schnell an, langsam ab – keine flackernden Sprünge
            _smooth[b] = v > _smooth[b] ? _smooth[b] + (v - _smooth[b]) * 0.6f : _smooth[b] * 0.82f + v * 0.18f;
            level += _smooth[b];
        }
        // Beat: Bassenergie deutlich über ihrem Mittel, höchstens ~3 pro Sekunde (kein Stroboskop)
        var bass = (_smooth[0] + _smooth[1] + _smooth[2]) / 3;
        if (bass > _bassAvg * 1.45f + 0.08f && (now - _lastBeat).TotalSeconds > 0.33 && _peak > 2e-4f) _lastBeat = now;
        _bassAvg = _bassAvg * 0.92f + bass * 0.08f;
        Latest = new AudioFrame([.. _smooth], (float)Math.Clamp(level / Bands * 1.6, 0, 1), _lastBeat, now);
    }

    private static void Fft(double[] re, double[] im)
    {
        int n = re.Length;
        for (int i = 1, j = 0; i < n; i++) { int bit = n >> 1; for (; (j & bit) != 0; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { (re[i], re[j]) = (re[j], re[i]); (im[i], im[j]) = (im[j], im[i]); } }
        for (int len = 2; len <= n; len <<= 1)
        {
            var ang = -2 * Math.PI / len; double wr = Math.Cos(ang), wi = Math.Sin(ang);
            for (int i = 0; i < n; i += len)
            {
                double cr = 1, ci = 0;
                for (int k = 0; k < len / 2; k++)
                {
                    int a = i + k, b = a + len / 2;
                    double tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
                    re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
                    var nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
                }
            }
        }
    }
}

/// <summary>Demo-Modus: synthetisches Signal mit 120 BPM – überall als Simulation gekennzeichnet.</summary>
public sealed class SimulatedAudio : IAudioCapture
{
    private readonly AudioAnalyzer _a = new();
    private Timer? _t; private double _ph;
    public bool Running => _t is not null;
    public bool Simulated => true;
    public string Source => "Simulation (120 BPM)";
    public string? Error => null;
    public AudioFrame? Latest => _a.Latest;
    public void Start(bool microphone)
    {
        if (_t is not null) return;
        _t = new Timer(_ =>
        {
            var s = new float[1600]; var now = DateTimeOffset.UtcNow; var sec = now.ToUnixTimeMilliseconds() / 1000.0;
            for (int i = 0; i < s.Length; i++)
            {
                var t = sec + i / 48000.0; var beat = t % 0.5; var kick = Math.Exp(-beat * 18) * Math.Sin(2 * Math.PI * 55 * beat);
                _ph += 1.0 / 48000;
                s[i] = (float)(0.6 * kick + 0.15 * Math.Sin(2 * Math.PI * 440 * _ph) * (0.5 + 0.5 * Math.Sin(t * 1.3)) + 0.08 * Math.Sin(2 * Math.PI * 3200 * _ph));
            }
            lock (_a) _a.Feed(s, 48000, now);
        }, null, 0, 33);
    }
    public void Stop() { _t?.Dispose(); _t = null; }
    public void Dispose() => Stop();
}

/// <summary>Demo-Modus: wandernder Farbverlauf statt Bildschirminhalt.</summary>
public sealed class SimulatedScreen : IScreenCapture
{
    private Timer? _t;
    public bool Running => _t is not null;
    public bool Simulated => true;
    public string? Error => null;
    public ScreenFrame? Latest { get; private set; }
    public IReadOnlyList<string> Monitors() => ["Simulierter Bildschirm"];
    public void Start(int monitor, int fps)
    {
        if (_t is not null) return;
        _t = new Timer(_ =>
        {
            const int w = 48, h = 27; var px = new byte[w * h * 3]; var t = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() / 1000.0;
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                var c = Rgb.Hsv((x * 4 + t * 12 + y * 2) % 360, 0.8, 0.5 + 0.5 * Math.Sin(t * 0.4 + y * 0.1));
                var o = (y * w + x) * 3; px[o] = c.R; px[o + 1] = c.G; px[o + 2] = c.B;
            }
            Latest = new ScreenFrame(w, h, px, DateTimeOffset.UtcNow);
        }, null, 0, 1000 / Math.Clamp(fps, 5, 30));
    }
    public void Stop() { _t?.Dispose(); _t = null; Latest = null; }
    public void Dispose() => Stop();
}

/// <summary>Beispielsignal nur für Vorschaubilder (Effektkacheln), wenn gerade keine echte Erfassung läuft. Erreicht nie die Geräte.</summary>
public static class PreviewSignals
{
    public static AudioFrame Audio(DateTimeOffset now)
    {
        var t = now.ToUnixTimeMilliseconds() / 1000.0; var beat = t % 0.5; var kick = (float)Math.Exp(-beat * 9);
        var b = new float[16];
        for (int i = 0; i < 16; i++) b[i] = (float)Math.Clamp((i < 4 ? kick * (1 - i * 0.15) : 0) + 0.35 + 0.3 * Math.Sin(t * 2.1 + i * 0.7) * Math.Sin(t * 0.7 + i * 0.3), 0, 1);
        return new AudioFrame(b, Math.Clamp(0.4f + kick * 0.5f, 0, 1), now - TimeSpan.FromSeconds(beat), now);
    }
    public static ScreenFrame Screen(DateTimeOffset now)
    {
        const int w = 48, h = 27; var px = new byte[w * h * 3]; var t = now.ToUnixTimeMilliseconds() / 1000.0;
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
        {
            var c = Rgb.Hsv((x * 4 + t * 12 + y * 2) % 360, 0.8, 0.8);
            var o = (y * w + x) * 3; px[o] = c.R; px[o + 1] = c.G; px[o + 2] = c.B;
        }
        return new ScreenFrame(w, h, px, now);
    }
}
