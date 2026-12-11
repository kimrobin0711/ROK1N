using System.Diagnostics;
using Rok1n.Core.Models;
using Rok1n.Core.Util;

namespace Rok1n.Sensors.Windows;

/// <summary>
/// FPS/Frametimes über Intel PresentMon (MIT-Lizenz) als separater Prozess.
/// PresentMon liest ETW-Events des Systems – keine Injektion in Spiele, kein Eingriff in Anti-Cheat.
/// Voraussetzung: Administratorrechte ODER Mitgliedschaft in der Gruppe "Leistungsprotokollbenutzer".
/// </summary>
internal sealed class PresentMonReader : IDisposable
{
    private const string SessionName = "ROK1N_PresentMon";
    private Process? _proc;
    private readonly object _l = new();
    private readonly Dictionary<int, ProcFrames> _frames = new();
    private int _colApp = -1, _colPid = -1, _colFrameTime = -1, _colDropped = -1;
    /// <summary>Auswertefenster für 1% / 0,1% Low. Kürzere Fenster werden als vorläufig gekennzeichnet.</summary>
    public const int LowWindowMs = 30_000;
    public const int MinFramesLow1 = 500, MinFramesLow01 = 3000, MinWindowSecondsLow = 10;
    public string? Error { get; private set; }
    public bool PermissionDenied { get; private set; }
    public bool Running => _proc is { HasExited: false };
    public string? ExePath { get; }

    private sealed class ProcFrames
    {
        public string Name = "";
        public readonly Queue<(long tick, double ms)> Samples = new();
        /// <summary>Frametimes seit der letzten Abfrage (für die Session-Verteilung, begrenzt).</summary>
        public readonly List<double> Pending = new();
        public long LastTick;
    }

    public PresentMonReader(string? configuredPath)
    {
        ExePath = Locate(configuredPath);
        if (ExePath is null) { Error = "PresentMon.exe nicht gefunden (Einstellungen → Gaming → PresentMon-Pfad)"; return; }
        Start();
    }

    private static string? Locate(string? configured)
    {
        var candidates = new List<string>();
        if (!string.IsNullOrWhiteSpace(configured)) candidates.Add(configured);
        var baseDir = AppContext.BaseDirectory;
        candidates.Add(Path.Combine(baseDir, "tools", "PresentMon.exe"));
        if (Directory.Exists(Path.Combine(baseDir, "tools")))
            candidates.AddRange(Directory.GetFiles(Path.Combine(baseDir, "tools"), "PresentMon*.exe"));
        foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries))
            candidates.Add(Path.Combine(dir.Trim(), "PresentMon.exe"));
        return candidates.FirstOrDefault(File.Exists);
    }

    private void Start()
    {
        try
        {
            var psi = new ProcessStartInfo(ExePath!, $"--output_stdout --no_console_stats --stop_existing_session --session_name {SessionName} --exclude dwm.exe --exclude ROK1N.exe --exclude msedgewebview2.exe")
            {
                RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true
            };
            _proc = Process.Start(psi);
            if (_proc is null) { Error = "PresentMon konnte nicht gestartet werden"; return; }
            try { _proc.PriorityClass = ProcessPriorityClass.BelowNormal; } catch { }
            _proc.OutputDataReceived += (_, e) => { if (e.Data is not null) OnLine(e.Data); };
            _proc.ErrorDataReceived += (_, e) =>
            {
                if (string.IsNullOrWhiteSpace(e.Data)) return;
                if (e.Data.Contains("access", StringComparison.OrdinalIgnoreCase) || e.Data.Contains("Performance Log Users", StringComparison.OrdinalIgnoreCase) || e.Data.Contains("elevat", StringComparison.OrdinalIgnoreCase))
                { Error = "PresentMon benötigt Adminrechte oder die Gruppe „Leistungsprotokollbenutzer“"; PermissionDenied = true; }
            };
            _proc.BeginOutputReadLine(); _proc.BeginErrorReadLine();
            _proc.EnableRaisingEvents = true;
            _proc.Exited += (_, _) => Error ??= "PresentMon wurde beendet";
        }
        catch (Exception ex) { Error = "PresentMon-Start fehlgeschlagen: " + ex.Message; }
    }

    private void OnLine(string line)
    {
        var cols = line.Split(',');
        if (_colApp < 0 || cols.Length > 0 && cols[0] == "Application")
        {
            if (cols.Length > 0 && cols[0] == "Application")
            {
                _colApp = 0;
                _colPid = Array.IndexOf(cols, "ProcessID");
                // PresentMon 2.x: "FrameTime" (bzw. "MsBetweenPresents" bei --v1_metrics)
                _colFrameTime = Array.FindIndex(cols, c => c is "FrameTime" or "MsBetweenPresents");
                _colDropped = Array.FindIndex(cols, c => c is "Dropped" or "FrameType");
                Error = null;
            }
            return;
        }
        if (_colPid < 0 || _colFrameTime < 0 || cols.Length <= Math.Max(_colPid, _colFrameTime)) return;
        if (!int.TryParse(cols[_colPid], out var pid)) return;
        if (!double.TryParse(cols[_colFrameTime], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var ms) || ms <= 0 || ms > 1000) return;
        var tick = Environment.TickCount64;
        lock (_l)
        {
            if (!_frames.TryGetValue(pid, out var f)) _frames[pid] = f = new ProcFrames { Name = cols[_colApp] };
            f.Samples.Enqueue((tick, ms)); f.LastTick = tick;
            if (f.Pending.Count < 50_000) f.Pending.Add(ms);
            while (f.Samples.Count > 0 && tick - f.Samples.Peek().tick > LowWindowMs) f.Samples.Dequeue();
            if (_frames.Count > 64) foreach (var k in _frames.Where(x => tick - x.Value.LastTick > 5000).Select(x => x.Key).ToList()) _frames.Remove(k);
        }
    }

    /// <summary>Prozesse, die in den letzten 2 s Frames präsentiert haben (PID → Name, FPS).</summary>
    public IReadOnlyList<(int pid, string name, double fps)> ActivePresenters()
    {
        var now = Environment.TickCount64;
        lock (_l)
            return _frames.Where(f => now - f.Value.LastTick < 2000 && f.Value.Samples.Count > 10)
                .Select(f => (f.Key, f.Value.Name, Fps(f.Value, now, 1000))).ToList();
    }

    private static double Fps(ProcFrames f, long now, int windowMs)
    {
        var recent = f.Samples.Where(s => now - s.tick <= windowMs).Select(s => s.ms).ToList();
        return recent.Count == 0 ? 0 : 1000 / recent.Average();
    }

    /// <summary>
    /// FPS = Frames / Zeit der letzten Sekunde (= 1000 / mittlere Frametime).
    /// 1% Low / 0,1% Low = 1000 / 99. bzw. 99,9. Perzentil der Frametimes der letzten 30 s.
    /// Zu wenige Frames → Wert wird als vorläufig gekennzeichnet. Ohne neue Frames wird nichts fortgeschrieben.
    /// </summary>
    public FrameInfo Read(int pid)
    {
        var now = Environment.TickCount64;
        lock (_l)
        {
            if (!_frames.TryGetValue(pid, out var f))
                return new FrameInfo { Available = false, Source = "PresentMon", State = "paused", Reason = "Das Spiel hat noch keine Frames präsentiert (Ladebildschirm, Menü im exklusiven Modus oder Start)" };
            var pending = f.Pending.ToList(); f.Pending.Clear();
            if (now - f.LastTick > 2000)
                return new FrameInfo { Available = false, Source = "PresentMon", ProcessName = f.Name, ProcessId = pid, State = "paused", NewFrameTimes = pending,
                    Reason = $"Seit {(now - f.LastTick) / 1000.0:0} s keine neuen Frames – Spiel pausiert, minimiert oder lädt" };
            var all = f.Samples.Select(x => x.ms).ToList();
            var recent = f.Samples.Where(x => now - x.tick <= 1000).Select(x => x.ms).ToList();
            if (recent.Count == 0)
                return new FrameInfo { Available = false, Source = "PresentMon", ProcessName = f.Name, ProcessId = pid, State = "paused", NewFrameTimes = pending, Reason = "Keine Frames in der letzten Sekunde" };
            var sorted = all.OrderBy(x => x).ToList();
            var p99 = MathUtil.Percentile(sorted, 0.99); var p999 = MathUtil.Percentile(sorted, 0.999);
            var window = (now - f.Samples.Peek().tick) / 1000.0;
            return new FrameInfo
            {
                Available = true, State = "ok", Source = "PresentMon", ProcessName = f.Name, ProcessId = pid,
                Fps = Math.Round(1000 / recent.Average(), 1), Low1 = Math.Round(1000 / p99, 1), Low01 = Math.Round(1000 / p999, 1),
                FrameTimeMs = Math.Round(recent.Average(), 2), FrameTimeP99Ms = Math.Round(p99, 2),
                RecentFrameTimes = all.TakeLast(120).Select(x => Math.Round(x, 2)).ToList(),
                SampleCount = all.Count, WindowSeconds = Math.Round(window, 1),
                Low1Preliminary = all.Count < MinFramesLow1 || window < MinWindowSecondsLow,
                Low01Preliminary = all.Count < MinFramesLow01 || window < MinWindowSecondsLow,
                NewFrameTimes = pending
            };
        }
    }

    /// <summary>Hat der Prozess in den letzten <paramref name="ms"/> Millisekunden Frames präsentiert?</summary>
    public bool IsPresenting(int pid, int ms = 2000)
    {
        lock (_l) return _frames.TryGetValue(pid, out var f) && Environment.TickCount64 - f.LastTick <= ms;
    }

    public void Dispose()
    {
        try { if (_proc is { HasExited: false }) { _proc.Kill(true); _proc.WaitForExit(2000); } } catch { }
        try { if (ExePath is not null) Process.Start(new ProcessStartInfo(ExePath, $"--terminate_existing_session --session_name {SessionName}") { CreateNoWindow = true, UseShellExecute = false })?.WaitForExit(2000); } catch { }
        _proc?.Dispose();
    }
}
