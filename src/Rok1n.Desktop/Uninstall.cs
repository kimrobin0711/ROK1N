using System.Diagnostics;
using System.Text;
using Microsoft.Win32;

namespace Rok1n.Desktop;

/// <summary>
/// Deinstallation (aus „Apps &amp; Features“: ROK1N.exe --uninstall). Entfernt Verknüpfungen, Autostart, den Eintrag
/// in „Apps &amp; Features“ und den Programmordner. Einstellungen und Historie nur, wenn ausdrücklich gewünscht.
/// PawnIO-Treiber und Gruppenmitgliedschaft bleiben – andere Programme können sie nutzen.
/// </summary>
internal static class Uninstall
{
    public static void Run()
    {
        var dir = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
        if (MessageBox.Show("RØK1N von diesem PC entfernen?", "RØK1N deinstallieren", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        var dataDir = Path.Combine(dir, "data");
        var keepData = !Directory.Exists(dataDir) || MessageBox.Show(
            "Einstellungen, Messverlauf und gekoppelte Geräte ebenfalls löschen?\n\nNein = behalten (bei einer späteren Installation wieder da).",
            "RØK1N deinstallieren", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes;

        // Erst um sauberes Beenden bitten (gibt gesteuerte Lüfter an das BIOS zurück), dann erst hart beenden
        try { using var ev = EventWaitHandle.OpenExisting(Program.ExitEventName); ev.Set(); } catch { }
        for (int i = 0; i < 40 && Process.GetProcessesByName("ROK1N").Any(p => p.Id != Environment.ProcessId); i++) Thread.Sleep(250);
        foreach (var p in Process.GetProcessesByName("ROK1N").Concat(Process.GetProcessesByName("ROK1N.Agent")))
            using (p) { if (p.Id == Environment.ProcessId) continue; try { p.Kill(); p.WaitForExit(5000); } catch { } }

        foreach (var folder in new[] { Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory })
            try { File.Delete(Path.Combine(Environment.GetFolderPath(folder), "RØK1N.lnk")); } catch { }
        try { using var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true); k?.DeleteValue("ROK1N", false); } catch { }
        // Autostart mit Adminrechten (Aufgabenplanung) – Löschen fragt ggf. einmal nach Adminrechten
        try { if (DesktopSettings.AdminAutostart) DesktopSettings.SetAutostartMode("off"); } catch { }
        try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\ROK1N", false); } catch { }
        try { Process.Start(new ProcessStartInfo("netsh", $"advfirewall firewall delete rule name=\"{Firewall.RuleName}\"") { CreateNoWindow = true, UseShellExecute = false })?.WaitForExit(5000); } catch { }

        // Ordner erst löschen, wenn dieser Prozess beendet ist. Nur einen Ordner namens ROK1N mit ROK1N.exe – nie etwas anderes.
        var name = Path.GetFileName(dir);
        if (!name.Equals("ROK1N", StringComparison.OrdinalIgnoreCase) || !File.Exists(Path.Combine(dir, "ROK1N.exe")))
        {
            MessageBox.Show($"RØK1N wurde abgemeldet. Den Ordner bitte selbst löschen:\n{dir}", "RØK1N deinstallieren", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        var script = Path.Combine(Path.GetTempPath(), $"rok1n-uninstall-{Environment.ProcessId}.cmd");
        var sb = new StringBuilder();
        sb.AppendLine("@echo off");
        sb.AppendLine(":wait");
        sb.AppendLine($"tasklist /FI \"PID eq {Environment.ProcessId}\" | find \"{Environment.ProcessId}\" >nul && (timeout /t 1 /nobreak >nul & goto wait)");
        if (keepData)
        {
            sb.AppendLine($"for /d %%D in (\"{dir}\\*\") do if /i not \"%%~nxD\"==\"data\" rmdir /s /q \"%%D\"");
            sb.AppendLine($"del /f /q \"{dir}\\*.*\"");
        }
        else sb.AppendLine($"rmdir /s /q \"{dir}\"");
        sb.AppendLine("del \"%~f0\"");
        File.WriteAllText(script, sb.ToString(), Encoding.Default);
        Process.Start(new ProcessStartInfo("cmd.exe", $"/c \"{script}\"") { CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden });
        MessageBox.Show(keepData ? "RØK1N wurde entfernt. Einstellungen und Messverlauf bleiben im Ordner „data“ erhalten." : "RØK1N wurde vollständig entfernt.",
            "RØK1N deinstallieren", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }
}
