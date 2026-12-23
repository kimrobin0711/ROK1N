using System.Diagnostics;
using System.Security.Principal;

namespace Rok1n.Desktop;

/// <summary>
/// Windows-Firewall-Regel für den LAN-Zugriff (iPhone, weitere PCs): wird nur angelegt, solange der LAN-Zugriff
/// ausdrücklich aktiviert ist, gilt nur für private Netzwerke und nur für diese ROK1N.exe; beim Ausschalten wird sie entfernt.
/// </summary>
internal static class Firewall
{
    public const string RuleName = "RØK1N (Heimnetz)";

    public static string? Apply(bool lanBound)
    {
        var exe = Environment.ProcessPath;
        if (exe is null) return null;
        bool elevated;
        using (var id = WindowsIdentity.GetCurrent()) elevated = new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
        if (!elevated)
            return lanBound ? "Ohne Adminrechte kann RØK1N keine Firewall-Regel anlegen – Windows fragt beim ersten Zugriff einmal nach („Private Netzwerke“ erlauben)." : null;
        // Vorhandene Regel (auch von älterem Pfad) immer zuerst entfernen → keine Dubletten, Pfad aktuell
        Netsh($"advfirewall firewall delete rule name=\"{RuleName}\"");
        if (!lanBound) return null;
        var ok = Netsh($"advfirewall firewall add rule name=\"{RuleName}\" dir=in action=allow program=\"{exe}\" profile=private enable=yes");
        Rok1n.Core.Util.Log.Info(ok ? $"Firewall-Regel „{RuleName}“ angelegt (nur private Netzwerke): {exe}" : "Firewall-Regel konnte nicht angelegt werden");
        return ok ? null : "Firewall-Regel konnte nicht angelegt werden – Windows fragt beim ersten Zugriff einmal nach.";
    }

    private static bool Netsh(string args)
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo("netsh", args) { CreateNoWindow = true, UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true });
            if (p is null) return false;
            p.WaitForExit(8000);
            return p.ExitCode == 0;
        }
        catch { return false; }
    }
}
