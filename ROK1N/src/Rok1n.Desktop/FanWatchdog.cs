using System.Diagnostics;

namespace Rok1n.Desktop;

/// <summary>
/// Lüfter-Wächter: eigener Prozess (gleiche EXE, gleiche Rechte), gestartet sobald der Expertenmodus Lüfter steuert.
/// Endet RØK1N, prüft er die Markierungsdatei: Existiert sie noch (Absturz, Task-Manager, Kill), öffnet er
/// LibreHardwareMonitor und gibt alle Mainboard-Lüfter an das BIOS zurück. Bei sauberem Beenden ist die Datei schon weg.
/// </summary>
internal static class FanWatchdog
{
    /// <summary>Solange der Wächter läuft, hält er diesen Mutex.</summary>
    public const string MutexName = @"Local\ROK1N.FanWatchdog";

    public static bool Alive() => Mutex.TryOpenExisting(MutexName, out var m) && Dispose(m);
    private static bool Dispose(Mutex m) { m.Dispose(); return true; }

    /// <summary>
    /// Stellt sicher, dass ein Wächter läuft. Gestartet wird über einen kurzlebigen Zwischenprozess: Der Wächter hat danach
    /// keinen lebenden Elternprozess und gehört nicht zur Prozessgruppe von RØK1N – „Task beenden“ im Task-Manager
    /// beendet ihn deshalb nicht mit. Erfolg nur, wenn der Wächter seinen Mutex tatsächlich hält.
    /// </summary>
    public static bool Start(string markerPath)
    {
        if (Alive()) return true;
        try
        {
            using var p = Process.Start(new ProcessStartInfo(Environment.ProcessPath!, $"--fan-watchdog-launch {Environment.ProcessId} \"{markerPath}\"")
            { UseShellExecute = false, CreateNoWindow = true });
            if (p is null) return false;
            for (int i = 0; i < 30; i++) { if (Alive()) { Rok1n.Core.Util.Log.Info("Lüftersteuerung: Wächterprozess läuft"); return true; } Thread.Sleep(100); }
            Rok1n.Core.Util.Log.Warn("Lüftersteuerung: Wächterprozess meldet sich nicht");
            return false;
        }
        catch (Exception ex) { Rok1n.Core.Util.Log.Warn("Lüftersteuerung: Wächter-Start fehlgeschlagen – " + ex.Message); return false; }
    }

    /// <summary>Zwischenprozess: startet den eigentlichen Wächter und beendet sich sofort.</summary>
    public static void Launch(string[] args)
    {
        var i = Array.IndexOf(args, "--fan-watchdog-launch");
        if (i < 0 || i + 2 >= args.Length) return;
        Process.Start(new ProcessStartInfo(Environment.ProcessPath!, $"--fan-watchdog {args[i + 1]} \"{args[i + 2]}\"") { UseShellExecute = false, CreateNoWindow = true })?.Dispose();
    }

    /// <summary>Einstieg für <c>--fan-watchdog &lt;pid&gt; &lt;marker&gt;</c>.</summary>
    public static void Run(string[] args)
    {
        var i = Array.IndexOf(args, "--fan-watchdog");
        if (i < 0 || i + 2 >= args.Length || !int.TryParse(args[i + 1], out var pid)) return;
        var marker = args[i + 2];
        var log = Path.Combine(Path.GetDirectoryName(marker) ?? Path.GetTempPath(), "fan-watchdog.log");
        void W(string m) { try { File.AppendAllText(log, $"{DateTime.Now:O} {m}\r\n", new System.Text.UTF8Encoding(true)); } catch { } }
        using var mutex = new Mutex(true, MutexName, out var created);
        if (!created) return;   // läuft schon
        W($"Wächter gestartet, überwacht RØK1N (PID {pid})");
        try
        {
            using (var parent = Process.GetProcessById(pid)) parent.WaitForExit();
        }
        catch (ArgumentException) { /* schon beendet */ }
        // Kurz warten: ein sauberes Beenden löscht die Datei gerade eben
        Thread.Sleep(500);
        if (!File.Exists(marker)) { W("RØK1N sauber beendet – nichts zu tun"); return; }
        for (int attempt = 1; attempt <= 3; attempt++)
        {
            try
            {
                var n = Rok1n.Sensors.Windows.FanReset.ResetAllToBios();
                try { File.Delete(marker); } catch { }
                W($"RØK1N unerwartet beendet – {n} Lüfteranschlüsse an das BIOS zurückgegeben");
                return;
            }
            catch (Exception ex) { W($"Versuch {attempt}: Rückgabe an das BIOS fehlgeschlagen – {ex.Message}"); Thread.Sleep(1000); }
        }
        // Datei bleibt: der nächste Start von RØK1N gibt dann sofort alles frei
    }
}
