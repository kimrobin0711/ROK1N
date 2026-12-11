using System.Diagnostics;

namespace Rok1n.Desktop;

/// <summary>
/// Versionswechsel ohne Handarbeit:
///  • Läuft beim Start noch eine andere RØK1N-Version, wird angeboten, sie zu beenden (sonst würde nur das alte Fenster nach vorn geholt).
///  • Datenübernahme portabler Versionen: siehe <see cref="Rok1n.Core.Util.PortableUpgrade"/>.
/// </summary>
internal static class Upgrade
{
    /// <summary>Andere ROK1N.exe (anderer Pfad) finden, die den Einzelinstanz-Mutex hält.</summary>
    public static Process? OtherVersion()
    {
        var self = Environment.ProcessPath ?? "";
        foreach (var p in Process.GetProcessesByName("ROK1N"))
        {
            if (p.Id == Environment.ProcessId) continue;
            string? path = null;
            try { path = p.MainModule?.FileName; } catch { }
            if (path is not null && !string.Equals(Path.GetFullPath(path), Path.GetFullPath(self), StringComparison.OrdinalIgnoreCase)) return p;
            p.Dispose();
        }
        return null;
    }

    public static bool StopOther(Process p)
    {
        try
        {
            p.CloseMainWindow();
            if (!p.WaitForExit(4000)) { p.Kill(true); p.WaitForExit(4000); }
            return p.HasExited;
        }
        catch { return false; }
    }
}
