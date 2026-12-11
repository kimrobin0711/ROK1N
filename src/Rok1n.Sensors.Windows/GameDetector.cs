using System.Diagnostics;
using Rok1n.Core.Models;
using Rok1n.Core.Sensors;
using Rok1n.Sensors.Windows.Native;

namespace Rok1n.Sensors.Windows;

/// <summary>
/// Erkennt das aktuell laufende Spiel ohne jeden Eingriff in den Spielprozess:
///  1. Vordergrundprozess präsentiert Frames (PresentMon)            → "PresentMon"
///  2. Vordergrundprozess liegt in einer Spielbibliothek / Include-Liste → "Spielbibliothek"
///  3. Vordergrundfenster deckt den Monitor ab und erzeugt GPU-Last ≥ 25 % → "Vollbild + GPU-Last"
/// </summary>
internal sealed class GameDetector
{
    private static readonly string[] LibraryMarkers =
    [
        @"\steamapps\common\", @"\Epic Games\", @"\GOG Galaxy\Games\", @"\GOG Games\", @"\XboxGames\",
        @"\Riot Games\", @"\Battle.net\", @"\EA Games\", @"\Electronic Arts\", @"\Ubisoft Game Launcher\games\",
        @"\Rockstar Games\", @"\Amazon Games\Library\", @"\Games\"
    ];

    private readonly Dictionary<int, (string? path, string? title)> _pathCache = new();

    private GameCandidate? _last;

    public GameCandidate? Detect(GamingSettings s, PresentMonReader? pm, IReadOnlyDictionary<int, double> gpuByPid)
    {
        var hwnd = NativeMethods.GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return null;
        NativeMethods.GetWindowThreadProcessId(hwnd, out var upid);
        var pid = (int)upid;
        if (pid <= 4) return null;
        if (!_pathCache.TryGetValue(pid, out var info))
        {
            try
            {
                using var p = Process.GetProcessById(pid);
                string? path = null;
                try { path = p.MainModule?.FileName; } catch { /* geschützter Prozess (z. B. Anti-Cheat): kein Zugriff, kein Problem */ }
                info = (path ?? p.ProcessName + ".exe", string.IsNullOrWhiteSpace(p.MainWindowTitle) ? null : p.MainWindowTitle);
            }
            catch { return null; }
            if (_pathCache.Count > 256) _pathCache.Clear();
            _pathCache[pid] = info;
        }
        var exe = Path.GetFileName(info.path) ?? "";
        if (s.ExcludeExecutables.Any(x => string.Equals(x, exe, StringComparison.OrdinalIgnoreCase))) return null;
        var display = info.title ?? Path.GetFileNameWithoutExtension(exe);

        if (s.IncludeExecutables.Any(x => string.Equals(x, exe, StringComparison.OrdinalIgnoreCase)))
            return new GameCandidate(pid, exe, display, "Benutzerliste", info.path);

        if (pm is not null && pm.ActivePresenters().Any(a => a.pid == pid && a.fps > 5) && (IsCoveringMonitor(hwnd) || InLibrary(info.path)))
            return _last = new GameCandidate(pid, exe, display, "PresentMon", info.path);

        // Bereits erkanntes Spiel bleibt erkannt, solange es im Vordergrund ist – auch im Pausenmenü ohne Frames.
        if (_last is { } last && last.Pid == pid) return last;

        if (InLibrary(info.path))
            return new GameCandidate(pid, exe, display, "Spielbibliothek", info.path);

        if (IsCoveringMonitor(hwnd) && gpuByPid.TryGetValue(pid, out var g) && g >= 25)
            return new GameCandidate(pid, exe, display, "Vollbild + GPU-Last", info.path);

        return null;
    }

    private static bool InLibrary(string? path) =>
        path is not null && LibraryMarkers.Any(m => path.Contains(m, StringComparison.OrdinalIgnoreCase))
        && !path.Contains(@"\Steam\steam.exe", StringComparison.OrdinalIgnoreCase);

    private static bool IsCoveringMonitor(IntPtr hwnd)
    {
        if (!NativeMethods.GetWindowRect(hwnd, out var r)) return false;
        var mon = NativeMethods.MonitorFromWindow(hwnd, 2);
        var mi = new NativeMethods.MONITORINFO { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<NativeMethods.MONITORINFO>() };
        if (!NativeMethods.GetMonitorInfo(mon, ref mi)) return false;
        return r.Left <= mi.rcMonitor.Left && r.Top <= mi.rcMonitor.Top && r.Right >= mi.rcMonitor.Right && r.Bottom >= mi.rcMonitor.Bottom;
    }
}
