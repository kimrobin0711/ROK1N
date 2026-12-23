using System.Collections.Concurrent;

namespace Rok1n.Core.Util;

/// <summary>
/// Einfaches Datei-Protokoll (rok1n.log im Datenordner, max. 2 MB, eine Vorgängerdatei).
/// Wiederholte gleiche Fehler werden gedrosselt: erster Eintrag sofort, danach höchstens alle 10 Minuten.
/// </summary>
public static class Log
{
    private static string? _path;
    private static readonly object _l = new();
    private static readonly ConcurrentDictionary<string, (DateTime last, int suppressed)> _seen = new();

    public static string? FilePath => _path;

    public static void Configure(string directory)
    {
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, "rok1n.log");
        if (_path == path) return; // bereits eingerichtet (Desktop-App und Dienst teilen sich das Protokoll)
        _path = path;
        try { if (_path is not null) EnsureBom(_path); } catch { }
        Info($"––– Start {DateTime.Now:yyyy-MM-dd HH:mm:ss} · {Environment.OSVersion} · .NET {Environment.Version} · Prozess {Environment.ProcessId} –––");
    }

    public static void Info(string msg) => Write("INFO ", msg);
    public static void Warn(string msg, string? throttleKey = null)
    {
        if (Throttled(throttleKey, ref msg)) return;
        Write("WARN ", msg);
    }

    public static void Error(string msg, Exception? ex = null, string? throttleKey = null)
    {
        if (Throttled(throttleKey is null ? null : $"{throttleKey}|{ex?.GetType().Name}|{ex?.Message}", ref msg)) return;
        Write("ERROR", ex is null ? msg : $"{msg}: {ex}");
    }

    /// <summary>Gleiche Meldung höchstens alle 10 Minuten; Anzahl unterdrückter Wiederholungen wird angehängt.</summary>
    private static bool Throttled(string? key, ref string msg)
    {
        if (key is null) return false;
        var now = DateTime.UtcNow;
        if (_seen.TryGetValue(key, out var s) && now - s.last < TimeSpan.FromMinutes(10)) { _seen[key] = (s.last, s.suppressed + 1); return true; }
        if (_seen.TryGetValue(key, out var prev) && prev.suppressed > 0) msg += $" (zuvor {prev.suppressed}× unterdrückt)";
        _seen[key] = (now, 0);
        return false;
    }

    private static void Write(string level, string msg)
    {
        System.Diagnostics.Trace.WriteLine($"[{level}] {msg}");
        if (_path is null) return;
        lock (_l)
        {
            try
            {
                var fi = new FileInfo(_path);
                if (fi.Exists && fi.Length > 2_000_000) File.Move(_path, _path + ".1", true);
                // UTF-8 mit BOM, damit Windows PowerShell 5.1 (Get-Content) Umlaute korrekt anzeigt
                EnsureBom(_path);
                File.AppendAllText(_path, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {level} {msg}{Environment.NewLine}", new System.Text.UTF8Encoding(false));
            }
            catch { /* Protokollieren darf nie die Messung stören */ }
        }
    }

    /// <summary>Setzt die UTF-8-Kennung (BOM) an den Dateianfang – auch für ältere Protokolle ohne BOM.</summary>
    private static void EnsureBom(string path)
    {
        byte[] bom = [0xEF, 0xBB, 0xBF];
        if (!File.Exists(path) || new FileInfo(path).Length == 0) { File.WriteAllBytes(path, bom); return; }
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        var head = new byte[3];
        if (fs.Read(head, 0, 3) == 3 && head.AsSpan().SequenceEqual(bom)) return;
        fs.Close();
        var content = File.ReadAllBytes(path);
        File.WriteAllBytes(path, [.. bom, .. content]);
    }
}
