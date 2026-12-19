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
