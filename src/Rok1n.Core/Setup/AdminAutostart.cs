using System.Diagnostics;
using System.Security;
using System.Text;

namespace Rok1n.Core.Setup;

/// <summary>
/// Start mit Windows MIT Adminrechten, ohne UAC-Abfrage: Aufgabe in der Windows-Aufgabenplanung („Mit höchsten Privilegien“).
/// Der normale Autostart (Run-Schlüssel) kann keine Adminrechte bekommen. Anlegen/Löschen braucht selbst Adminrechte.
/// </summary>
public static class AdminAutostart
{
    public const string TaskName = "ROK1N";

    public static bool Exists() => Run("schtasks.exe", $"/Query /TN \"{TaskName}\"", out _) == 0;

    /// <summary>Aufgabe anlegen (muss mit Adminrechten laufen). Ohne Zeitlimit und ohne Akku-Einschränkung.</summary>
    public static (bool ok, string? error) Create(string exe, string user)
    {
        var xml = $"""
            <?xml version="1.0" encoding="UTF-16"?>
            <Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
              <RegistrationInfo><Description>RØK1N nach der Anmeldung mit Adminrechten starten (Lüftersteuerung, Sensoren, RGB)</Description></RegistrationInfo>
              <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>{SecurityElement.Escape(user)}</UserId><Delay>PT10S</Delay></LogonTrigger></Triggers>
              <Principals><Principal id="Author"><UserId>{SecurityElement.Escape(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>HighestAvailable</RunLevel></Principal></Principals>
              <Settings>
                <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
                <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
                <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
                <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
                <Priority>7</Priority>
              </Settings>
              <Actions Context="Author"><Exec><Command>{SecurityElement.Escape(exe)}</Command><Arguments>--autostart</Arguments><WorkingDirectory>{SecurityElement.Escape(Path.GetDirectoryName(exe) ?? "")}</WorkingDirectory></Exec></Actions>
            </Task>
            """;
        var file = Path.Combine(Path.GetTempPath(), $"rok1n-task-{Guid.NewGuid():N}.xml");
        try
        {
            File.WriteAllText(file, xml, Encoding.Unicode);
            var code = Run("schtasks.exe", $"/Create /TN \"{TaskName}\" /XML \"{file}\" /F", out var output);
            return code == 0 ? (true, null) : (false, output.Trim());
        }
        finally { try { File.Delete(file); } catch { } }
    }

    public static bool Delete() => !Exists() || Run("schtasks.exe", $"/Delete /TN \"{TaskName}\" /F", out _) == 0;

    private static int Run(string file, string args, out string output)
    {
        output = "";
        try
        {
            using var p = Process.Start(new ProcessStartInfo(file, args) { CreateNoWindow = true, UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true });
            if (p is null) return -1;
            var o = p.StandardOutput.ReadToEndAsync(); var e = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(15000)) { try { p.Kill(); } catch { } return -2; }
            output = o.Result + e.Result;
            return p.ExitCode;
        }
        catch (Exception ex) { output = ex.Message; return -1; }
    }
}
