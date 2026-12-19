using Rok1n.Core.Models;

namespace Rok1n.Core.Sensors;

public sealed record CollectOptions(bool IncludeProcesses, bool IncludeReadings, bool IncludeStatic);

/// <summary>Rohdaten einer Abfrage. Abgeleitete Werte (Health, Alerts, Energie) berechnet die Engine.</summary>
public sealed record SensorFrame
{
    public CpuInfo? Cpu { get; init; }
    public IReadOnlyList<GpuInfo> Gpus { get; init; } = [];
    public MemoryInfo? Memory { get; init; }
    public IReadOnlyList<StorageInfo> Storage { get; init; } = [];
    public BoardInfo? Board { get; init; }
    public NetworkInfo? Network { get; init; }
    public FrameInfo? Frames { get; init; }
    public OsInfo? Os { get; init; }
    public ProcessInfo? Processes { get; init; }
    public CapabilityInfo Capabilities { get; init; } = new();
    public IReadOnlyList<SensorReading> Readings { get; init; } = [];
    /// <summary>Kandidat für ein laufendes Spiel (Vordergrundprozess mit Präsentationsaktivität o. Ä.).</summary>
    public GameCandidate? Game { get; init; }
}

public sealed record GameCandidate(int Pid, string Executable, string DisplayName, string Detection, string? Path);

public interface ISensorSource : IDisposable
{
    string Name { get; }
    bool IsDemo { get; }
    void Initialize(Rok1nSettings settings);
    /// <summary>Aktueller Schritt während der Initialisierung (für die Startanzeige), sonst null.</summary>
    string? InitStage => null;
    /// <summary>Dauer der Teilbereiche (letzte Messung / Maximum seit Start, ms) – für die Diagnose.</summary>
    IReadOnlyDictionary<string, (double last, double max)>? Timings => null;
    SensorFrame Collect(CollectOptions options);
    /// <summary>Steuerbare Lüfteranschlüsse (nur Expertenmodus, nur mit Adminrechten). null = nicht verfügbar.</summary>
    Rok1n.Core.Fans.IFanHardware? FanHardware => null;
    /// <summary>Wird ausgelöst, wenn sich die Hardware-Konfiguration ändert (z. B. USB-Laufwerk, neue GPU).</summary>
    event EventHandler<string>? HardwareChanged;
}
