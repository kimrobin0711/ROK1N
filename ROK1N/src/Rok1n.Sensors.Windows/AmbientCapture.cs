using System.Runtime.InteropServices;
using NAudio.CoreAudioApi;
using NAudio.Wave;
using Rok1n.Core.Rgb;
using Rok1n.Core.Util;

namespace Rok1n.Sensors.Windows;

/// <summary>
/// Audio Reactor über WASAPI: standardmäßig der Windows-Ausgang (Loopback, also was du hörst), das Mikrofon nur auf ausdrücklichen Wunsch.
/// Die Samples werden sofort zu 16 Frequenzbändern verdichtet und verworfen – keine Aufnahme, keine Übertragung.
/// </summary>
public sealed class WasapiAudioCapture : IAudioCapture
{
    private readonly AudioAnalyzer _a = new();
    private IWaveIn? _cap;
    private string _src = "aus";
    public bool Running => _cap is not null;
    public bool Simulated => false;
    public string Source => _src;
    public string? Error { get; private set; }
    public AudioFrame? Latest { get { lock (_a) return _a.Latest; } }

    public void Start(bool microphone)
    {
        Stop();
        try
        {
            if (microphone)
            {
                using var en = new MMDeviceEnumerator();
                var dev = en.GetDefaultAudioEndpoint(DataFlow.Capture, Role.Console);
                _cap = new WasapiCapture(dev); _src = "Mikrofon: " + dev.FriendlyName;
            }
            else { var lb = new WasapiLoopbackCapture(); _cap = lb; _src = "Windows-Ausgang (Loopback)"; }
            var fmt = _cap.WaveFormat;
            _cap.DataAvailable += (_, e) =>
            {
                int ch = Math.Max(1, fmt.Channels); int bps = fmt.BitsPerSample / 8; int frames = e.BytesRecorded / (bps * ch);
                if (frames <= 0) return;
                var mono = new float[frames];
                for (int i = 0; i < frames; i++)
                {
                    float sum = 0;
                    for (int c = 0; c < ch; c++)
                    {
                        int o = (i * ch + c) * bps;
                        sum += fmt.Encoding == WaveFormatEncoding.IeeeFloat || (fmt is WaveFormatExtensible && bps == 4)
                            ? BitConverter.ToSingle(e.Buffer, o)
                            : bps == 2 ? BitConverter.ToInt16(e.Buffer, o) / 32768f : 0;
                    }
                    mono[i] = sum / ch;
                }
                lock (_a) _a.Feed(mono, fmt.SampleRate, DateTimeOffset.UtcNow);
            };
            _cap.RecordingStopped += (_, e) => { if (e.Exception is { } ex) Error = ex.Message; };
            _cap.StartRecording();
            Error = null;
            Log.Info($"Audio Reactor gestartet: {_src}");
        }
        catch (Exception ex) { Error = microphone ? $"Mikrofon nicht verfügbar: {ex.Message}" : $"Audioausgang nicht verfügbar: {ex.Message}"; Stop(); }
    }

    public void Stop()
    {
        var c = _cap; _cap = null; _src = "aus";
        if (c is null) return;
        try { c.StopRecording(); } catch { }
        try { c.Dispose(); } catch { }
    }
    public void Dispose() => Stop();
}

/// <summary>
/// Screen Sync per GDI: Der Bildschirm wird direkt beim Kopieren auf 48 × 27 Pixel verkleinert (StretchBlt) – nur dieses Raster liegt im Speicher.
/// Geschützte Inhalte (DRM) liefert Windows schwarz; das wird nicht umgangen. Exklusive Vollbild- und manche HDR-Spiele können ebenfalls schwarz erscheinen.
/// </summary>
public sealed class GdiScreenCapture : IScreenCapture
{
    private const int H = 27;   // Breite folgt dem Seitenverhältnis: 16:9 → 48, 32:9 (5120 × 1440) → 96
    private int W = 48;
    private Thread? _t; private volatile bool _stop;
    private byte[] _ema = new byte[48 * H * 3]; private bool _has;
    public bool Running => _t is not null;
    public bool Simulated => false;
    public string? Error { get; private set; }
    public ScreenFrame? Latest { get; private set; }

    public IReadOnlyList<string> Monitors() => EnumMonitors().Select((m, i) => $"Bildschirm {i + 1} ({m.Right - m.Left} × {m.Bottom - m.Top}{(m.Left == 0 && m.Top == 0 ? ", Hauptbildschirm" : "")})").ToList();

    public void Start(int monitor, int fps)
    {
        Stop(); _stop = false; _has = false;
        _t = new Thread(() => Run(monitor, Math.Clamp(fps, 5, 30))) { IsBackground = true, Name = "ROK1N Screen Sync", Priority = ThreadPriority.BelowNormal };
        _t.Start();
    }

    private void Run(int monitor, int fps)
    {
        var mons = EnumMonitors(); if (mons.Count == 0) { Error = "Kein Bildschirm gefunden"; return; }
        var r = mons[Math.Clamp(monitor, 0, mons.Count - 1)];
        var aspect = (r.Right - r.Left) / (double)Math.Max(1, r.Bottom - r.Top);
        W = Math.Clamp((int)Math.Round(H * aspect), 32, 112); _ema = new byte[W * H * 3];
        IntPtr src = GetDC(IntPtr.Zero), dst = CreateCompatibleDC(src), bmp = CreateCompatibleBitmap(src, W, H), old = SelectObject(dst, bmp);
        SetStretchBltMode(dst, 4 /* HALFTONE */); SetBrushOrgEx(dst, 0, 0, IntPtr.Zero);
        var bi = new BITMAPINFO { biSize = 40, biWidth = W, biHeight = -H, biPlanes = 1, biBitCount = 32 };
        var px = new byte[W * H * 4];
        try
        {
            while (!_stop)
            {
                var t0 = Environment.TickCount64;
                if (StretchBlt(dst, 0, 0, W, H, src, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top, 0x00CC0020 /* SRCCOPY */) && GetDIBits(dst, bmp, 0, H, px, ref bi, 0) == H)
                {
                    var outp = new byte[W * H * 3];
                    for (int i = 0; i < W * H; i++)
                    {
                        // BGRA → RGB, sanft geglättet (keine schnellen Lichtwechsel bei Schnitten)
                        for (int c = 0; c < 3; c++)
                        {
                            var v = px[i * 4 + 2 - c]; var o = i * 3 + c;
                            _ema[o] = _has ? (byte)(_ema[o] + (v - _ema[o]) * 0.35) : v; outp[o] = _ema[o];
                        }
                    }
                    _has = true; Error = null;
                    Latest = new ScreenFrame(W, H, outp, DateTimeOffset.UtcNow);
                }
                else Error = "Bildschirm konnte nicht gelesen werden";
                var wait = 1000 / fps - (int)(Environment.TickCount64 - t0); if (wait > 0) Thread.Sleep(wait);
            }
        }
        catch (Exception ex) { Error = ex.Message; }
        finally { SelectObject(dst, old); DeleteObject(bmp); DeleteDC(dst); ReleaseDC(IntPtr.Zero, src); Latest = null; }
    }

    public void Stop() { _stop = true; var t = _t; _t = null; try { t?.Join(500); } catch { } Latest = null; }
    public void Dispose() => Stop();

    private static List<RECT> EnumMonitors()
    {
        var l = new List<RECT>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr h, IntPtr dc, ref RECT rc, IntPtr d) => { l.Add(rc); return true; }, IntPtr.Zero);
        return l.OrderByDescending(m => m.Left == 0 && m.Top == 0).ThenBy(m => m.Left).ToList();
    }

    [StructLayout(LayoutKind.Sequential)] private struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] private struct BITMAPINFO { public int biSize, biWidth, biHeight; public short biPlanes, biBitCount; public int biCompression, biSizeImage, biXPelsPerMeter, biYPelsPerMeter, biClrUsed, biClrImportant; public int bmiColors; }
    private delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdc, ref RECT rc, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc cb, IntPtr data);
    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateCompatibleBitmap(IntPtr dc, int w, int h);
    [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] private static extern int SetStretchBltMode(IntPtr dc, int mode);
    [DllImport("gdi32.dll")] private static extern bool SetBrushOrgEx(IntPtr dc, int x, int y, IntPtr old);
    [DllImport("gdi32.dll")] private static extern bool StretchBlt(IntPtr dst, int x, int y, int w, int h, IntPtr src, int sx, int sy, int sw, int sh, int rop);
    [DllImport("gdi32.dll")] private static extern int GetDIBits(IntPtr dc, IntPtr bmp, int start, int lines, byte[] bits, ref BITMAPINFO bi, int usage);
}
