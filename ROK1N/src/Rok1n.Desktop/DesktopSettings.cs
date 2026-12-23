using System.Text.Json;
using Microsoft.Win32;

namespace Rok1n.Desktop;

public sealed class WindowBounds { public int X { get; set; } public int Y { get; set; } public int W { get; set; } public int H { get; set; } public bool Maximized { get; set; } }

/// <summary>Einstellungen der Desktop-Shell (Fenster, Overlay, Hotkeys). Liegt neben settings.json im Datenordner.</summary>
public sealed class DesktopSettings
{
    public bool StartMinimized { get; set; }
    public bool AlwaysOnTop { get; set; }
    public bool Notifications { get; set; } = true;
    public bool OverlayVisible { get; set; }
    public bool OverlayClickThrough { get; set; } = true;
    public bool OverlayOpaqueFallback { get; set; }
    public bool StealthVisible { get; set; }
    public int CinemaScreen { get; set; }
    /// <summary>Beim Start direkt im Immersive Mode öffnen.</summary>
    public bool ImmersiveOnStart { get; set; }
    /// <summary>Sensor-Panel: Bildschirm (Index in Screen.AllScreens) und ob es mit der App startet.</summary>
    public int PanelScreen { get; set; } = -1;
    public bool PanelVisible { get; set; }
    public bool TrayHintShown { get; set; }
    public WindowBounds? Main { get; set; }
    public WindowBounds? Overlay { get; set; }
    public WindowBounds? Stealth { get; set; }
    public string HotkeyOverlay { get; set; } = "Ctrl+Alt+O";
    public string HotkeyMain { get; set; } = "Ctrl+Alt+N";
    public string HotkeyStealth { get; set; } = "Ctrl+Alt+S";
    public string HotkeyCinema { get; set; } = "Ctrl+Alt+C";

    private static readonly JsonSerializerOptions Opts = new() { WriteIndented = true };
    private string _path = "";

    public static DesktopSettings Load(string dataDir)
    {
        var path = Path.Combine(dataDir, "desktop.json");
        DesktopSettings s;
        try { s = File.Exists(path) ? JsonSerializer.Deserialize<DesktopSettings>(File.ReadAllText(path)) ?? new() : new(); }
        catch { s = new(); }
        s._path = path;
        return s;
    }

    public void Save()
    {
        try { var tmp = _path + ".tmp"; File.WriteAllText(tmp, JsonSerializer.Serialize(this, Opts)); File.Move(tmp, _path, true); } catch { }
    }

    // ---------- Autostart (HKCU, keine Adminrechte) ----------
    /// <summary>Alte Autostart-Einträge (NEXUS, ROB1N) entfernen und – falls aktiv – auf ROK1N.exe übertragen.</summary>
    public static void MigrateLegacyAutostart()
    {
        try
        {
            using var k = Registry.CurrentUser.OpenSubKey(RunKey, true);
            if (k is null) return;
            var found = false;
            foreach (var legacy in new[] { "NEXUS", "ROB1N" })
                if (k.GetValue(legacy) is string) { k.DeleteValue(legacy, false); found = true; }
            if (found) AutostartEnabled = true;
        }
        catch { }
    }

    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    /// <summary>Nach einem Update in einen neuen Ordner zeigt der Autostart noch auf die alte EXE → auf diese Version umstellen.</summary>
    public static void RepairAutostartPath()
    {
        try
        {
            using var k = Registry.CurrentUser.OpenSubKey(RunKey);
            if (k?.GetValue("ROK1N") is not string v) return;
            if (v.Contains(Environment.ProcessPath ?? "\0", StringComparison.OrdinalIgnoreCase)) return;
            AutostartEnabled = true;
            Rok1n.Core.Util.Log.Info("Autostart auf diese Version umgestellt (vorher: " + v + ")");
        }
        catch { }
    }
    // ---------- Autostart mit Adminrechten (Aufgabenplanung) ----------
    private static bool? _adminTask;
    public static bool AdminAutostart => _adminTask ??= Rok1n.Core.Setup.AdminAutostart.Exists();

    /// <summary>off | normal | admin</summary>
    public static string AutostartMode => AdminAutostart ? "admin" : AutostartEnabled ? "normal" : "off";

    public static string? SetAutostartMode(string mode)
    {
        string? err = null;
        if (mode == "admin")
        {
            if (!AdminAutostart) err = RunAdminHelper("create");
            if (err is null) AutostartEnabled = false;   // nicht doppelt starten
        }
        else
        {
            if (AdminAutostart) err = RunAdminHelper("delete");
            AutostartEnabled = mode == "normal";
        }
        _adminTask = null;
        return err;
    }

    /// <summary>Aufgabe anlegen/löschen braucht Adminrechte: läuft RØK1N ohne, fragt Windows einmal nach.</summary>
    private static string? RunAdminHelper(string action)
    {
        var elevated = new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent()).IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator);
        if (elevated) return DoAdminAutostart(action, Environment.ProcessPath!);
        try
        {
            using var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Environment.ProcessPath!, $"--admin-autostart {action}") { UseShellExecute = true, Verb = "runas" });
            if (p is null) return "Konnte nicht gestartet werden";
            p.WaitForExit(30000);
            return p.ExitCode == 0 ? null : "Aufgabe konnte nicht geändert werden";
        }
        catch (System.ComponentModel.Win32Exception ex) when (ex.NativeErrorCode == 1223) { return "Abgebrochen – Windows hat keine Adminrechte erhalten"; }
        catch (Exception ex) { return ex.Message; }
    }

    public static string? DoAdminAutostart(string action, string exe)
    {
        if (action == "delete") return Rok1n.Core.Setup.AdminAutostart.Delete() ? null : "Aufgabe ließ sich nicht löschen";
        var user = System.Security.Principal.WindowsIdentity.GetCurrent().Name;
        var (ok, error) = Rok1n.Core.Setup.AdminAutostart.Create(exe, user);
        Rok1n.Core.Util.Log.Info(ok ? "Autostart mit Adminrechten eingerichtet (Aufgabenplanung)" : "Autostart mit Adminrechten fehlgeschlagen: " + error);
        return ok ? null : error;
    }

    public static bool AutostartEnabled
    {
        get { using var k = Registry.CurrentUser.OpenSubKey(RunKey); return k?.GetValue("ROK1N") is string; }
        set
        {
            using var k = Registry.CurrentUser.OpenSubKey(RunKey, true) ?? Registry.CurrentUser.CreateSubKey(RunKey);
            if (value) k.SetValue("ROK1N", $"\"{Environment.ProcessPath}\" --autostart");
            else k.DeleteValue("ROK1N", false);
        }
    }
}
