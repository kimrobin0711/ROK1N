namespace Rok1n.Core.Models;

public sealed class Rok1nSettings
{
    public string SystemName { get; set; } = Environment.MachineName;
    public string SystemId { get; set; } = Guid.NewGuid().ToString("N")[..12];

    public PollingSettings Polling { get; set; } = new();
    public ThresholdSettings Thresholds { get; set; } = new();
    /// <summary>Benutzerdefinierte Temperaturgrenzen. null = automatisch (hardwareabhängiges Profil).</summary>
    public Dictionary<string, TempOverride> TemperatureOverrides { get; set; } = new();
    /// <summary>Version des Einstellungsformats (für Migrationen). 2 = hardwareabhängige Temperaturgrenzen.</summary>
    public int SchemaVersion { get; set; }
    public EnergySettings Energy { get; set; } = new();
    public NetworkAccessSettings NetworkAccess { get; set; } = new();
    public GamingSettings Gaming { get; set; } = new();
    public HistorySettings History { get; set; } = new();
    public List<RemoteSystemConfig> RemoteSystems { get; set; } = [];
    public string PingTarget { get; set; } = "1.1.1.1";
    /// <summary>Lokales Zugriffstoken (Desktop-WebView, lokaler Browser). Wird beim ersten Start erzeugt.</summary>
    public string LocalToken { get; set; } = "";
    /// <summary>Frontend-Einstellungen (Theme, OLED, Layouts …) als freies JSON – vom UI verwaltet.</summary>
    public System.Text.Json.Nodes.JsonObject Ui { get; set; } = new();
    /// <summary>Expertenmodus Lüfter – standardmäßig aus.</summary>
    public Rok1n.Core.Fans.FanExpertSettings FanExpert { get; set; } = new();
    /// <summary>AMBIENT STUDIO – Lichtsteuerung, standardmäßig aus.</summary>
    public Rok1n.Core.Rgb.AmbientSettings Ambient { get; set; } = new();
}

public sealed class PollingSettings
{
    /// <summary>Intervall bei geöffnetem, sichtbarem Dashboard.</summary>
    public int ActiveIntervalMs { get; set; } = 1000;
    /// <summary>Intervall, wenn kein Client sichtbar ist (nur Historie/Alerts).</summary>
    public int BackgroundIntervalMs { get; set; } = 5000;
    /// <summary>Intervall während einer erkannten Gaming-Session (Overlay/Mobile aktiv).</summary>
    public int GamingIntervalMs { get; set; } = 1000;
    public bool LowPerformanceMode { get; set; }
    public int ProcessScanEvery { get; set; } = 3;
    public int StaticInfoRefreshMinutes { get; set; } = 10;
}

public sealed class TempOverride
{
    public double? Warn { get; set; }
    public double? Critical { get; set; }
}

/// <summary>
/// Grenzwerte. Die Temperaturfelder werden zur Laufzeit von <c>ThermalProfiles</c> aus Hardwareprofil und
/// <see cref="Rok1nSettings.TemperatureOverrides"/> ermittelt; die Werte hier sind nur allgemeine Rückfallwerte.
/// </summary>
public sealed class ThresholdSettings
{
    public double CpuTempWarn { get; set; } = 85;
    public double CpuTempCritical { get; set; } = 95;
    public double GpuTempWarn { get; set; } = 80;
    public double GpuTempCritical { get; set; } = 88;
    public double GpuHotspotWarn { get; set; } = 95;
    public double GpuHotspotCritical { get; set; } = 105;
    public double StorageTempWarn { get; set; } = 70;
    public double StorageTempCritical { get; set; } = 80;
    public double VramTempWarn { get; set; } = 95;
    public double VramTempCritical { get; set; } = 105;
    public double RamTempWarn { get; set; } = 60;
    public double RamTempCritical { get; set; } = 80;
    public double VrmTempWarn { get; set; } = 90;
    public double VrmTempCritical { get; set; } = 105;
    public double ChipsetTempWarn { get; set; } = 80;
    public double ChipsetTempCritical { get; set; } = 95;
    public double RamLoadWarn { get; set; } = 90;
    public double RamLoadCritical { get; set; } = 97;
    public double DiskFreePercentWarn { get; set; } = 10;
    public double DiskFreePercentCritical { get; set; } = 5;
    public double LatencyWarnMs { get; set; } = 80;
    public double PacketLossWarn { get; set; } = 2;
    public double PowerWarnW { get; set; } = 550;
    /// <summary>Sekunden, die ein Zustand anhalten muss, bevor ein Alarm ausgelöst wird.</summary>
    public int SustainSeconds { get; set; } = 8;

    public ThresholdSettings Clone() => (ThresholdSettings)MemberwiseClone();
}

public sealed class EnergySettings
{
    public double PricePerKwh { get; set; } = 0.35;
    public string Currency { get; set; } = "EUR";
    /// <summary>Pauschale für nicht gemessene Komponenten (Mainboard, RAM, Laufwerke, Lüfter, Netzteilverluste-Basis).</summary>
    public double UnmeasuredBaseW { get; set; } = 45;
    /// <summary>Angenommener Netzteil-Wirkungsgrad für die Schätzung (0..1).</summary>
    public double PsuEfficiency { get; set; } = 0.90;
    public bool IncludeMonitor { get; set; }
    public double MonitorW { get; set; } = 60;
}

public sealed class NetworkAccessSettings
{
    /// <summary>LAN-Zugriff ist standardmäßig deaktiviert – es wird nur 127.0.0.1 gebunden.</summary>
    public bool LanEnabled { get; set; }
    public int Port { get; set; } = 47800;
    /// <summary>SHA-256-Hash des LAN-Tokens (Klartext wird nur einmal beim Pairing angezeigt).</summary>
    public string LanTokenHash { get; set; } = "";
    public DateTimeOffset? LanTokenCreated { get; set; }
    /// <summary>Erlaubt Multi-PC-Agenten, sich mit diesem System zu verbinden (nutzt denselben LAN-Token).</summary>
    public bool AllowRemoteAgents { get; set; } = true;
}

public sealed class GamingSettings
{
    public bool AutoDetect { get; set; } = true;
    public bool RecordSessions { get; set; } = true;
    public bool ReduceEffectsWhileGaming { get; set; } = true;
    public int MinSessionSeconds { get; set; } = 120;
    public List<string> IncludeExecutables { get; set; } = [];
    public List<string> ExcludeExecutables { get; set; } = [
        "explorer.exe", "dwm.exe", "chrome.exe", "msedge.exe", "firefox.exe", "Discord.exe",
        "steamwebhelper.exe", "EpicGamesLauncher.exe", "ROK1N.exe", "msedgewebview2.exe", "Code.exe",
        "obs64.exe", "Teams.exe", "Spotify.exe", "vlc.exe", "mpc-hc64.exe"
    ];
    public string? PresentMonPath { get; set; }
}

public sealed class HistorySettings
{
    public bool Enabled { get; set; } = true;
    public int FineRetentionHours { get; set; } = 48;
    public int MinuteRetentionDays { get; set; } = 35;
    public int HourRetentionDays { get; set; } = 800;
}

public sealed class RemoteSystemConfig
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..12];
    public string Name { get; set; } = "";
    public string BaseUrl { get; set; } = "";
    /// <summary>Token des entfernten Systems (wird lokal DPAPI-geschützt gespeichert, wenn verfügbar).</summary>
    public string Token { get; set; } = "";
    public bool Enabled { get; set; } = true;
}
