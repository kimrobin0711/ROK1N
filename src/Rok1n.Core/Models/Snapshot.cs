namespace Rok1n.Core.Models;

// Grundregel für alle Modelle: null bedeutet "Sensor nicht verfügbar".
// Es werden niemals Ersatzwerte erzeugt. Nur der ausdrücklich gekennzeichnete
// Demo-Modus (IsDemo = true) liefert simulierte Werte.

public sealed record SystemSnapshot
{
    public required string SystemId { get; init; }
    public required string SystemName { get; init; }
    public required DateTimeOffset Timestamp { get; init; }
    public bool IsDemo { get; init; }
    public long Sequence { get; init; }

    public CpuInfo? Cpu { get; init; }
    public IReadOnlyList<GpuInfo> Gpus { get; init; } = [];
    public MemoryInfo? Memory { get; init; }
    public IReadOnlyList<StorageInfo> Storage { get; init; } = [];
    public BoardInfo? Board { get; init; }
    public NetworkInfo? Network { get; init; }
    public FrameInfo? Frames { get; init; }
    public OsInfo? Os { get; init; }
    public ProcessInfo? Processes { get; init; }
    public PowerInfo? Power { get; init; }
    public HealthReport? Health { get; init; }
    public IReadOnlyList<Alert> Alerts { get; init; } = [];
    public GameSessionInfo? ActiveSession { get; init; }
    public SelfStats? Self { get; init; }
    public CapabilityInfo Capabilities { get; init; } = new();
    /// <summary>Wirksame Grenzwerte (hardwareabhängig bzw. vom Benutzer überschrieben).</summary>
    public ThresholdSettings? Thresholds { get; init; }
    public IReadOnlyList<ThresholdInfo> ThresholdSources { get; init; } = [];
    /// <summary>Auffällige oder unbestätigte Sensorwerte – werden angezeigt, aber nicht bewertet.</summary>
    public IReadOnlyList<SensorFlag> SensorFlags { get; init; } = [];
    /// <summary>Expertenmodus Lüfter: Zustand, null = nicht verfügbar/aus.</summary>
    public Rok1n.Core.Fans.FanControlStatus? FanControl { get; init; }
}

/// <summary>Herkunft eines Grenzwerts. Kind: hersteller | modul | laufwerk | sensor | richtwert | benutzer.</summary>
public sealed record ThresholdInfo(string Key, string Label, double Warn, double Critical, string Unit, string Kind, string Source, string? SourceUrl = null);

/// <summary>Level: unbestaetigt | auffaellig | statisch | grenzwert.</summary>
public sealed record SensorFlag(string Key, string Component, string Sensor, double? Value, string Unit, string Level, string Reason, string? ReadingId = null);

public sealed record CpuInfo
{
    public string? Name { get; init; }
    public string? Vendor { get; init; }
    public int? PhysicalCores { get; init; }
    public int? LogicalProcessors { get; init; }
    public double? Load { get; init; }
    public double? PackageTemp { get; init; }
    public double? Power { get; init; }
    public double? Voltage { get; init; }
    public double? MaxClock { get; init; }
    public double? AvgClock { get; init; }
    public double? BaseClock { get; init; }
    /// <summary>true/false wenn messbar, null wenn kein Sensor existiert.</summary>
    public bool? Throttling { get; init; }
    public IReadOnlyList<CoreInfo> Cores { get; init; } = [];
    /// <summary>Auslastung je logischem Prozessor (Thread), in Windows-Reihenfolge.</summary>
    public IReadOnlyList<double?> ThreadLoads { get; init; } = [];
    /// <summary>Mittlerer effektiver Takt (zeitgewichtet inkl. Schlafzuständen) – nicht mit dem gemeldeten Takt verwechseln.</summary>
    public double? AvgEffectiveClock { get; init; }
    public int? ThreadsPerCore { get; init; }
    public IReadOnlyList<NamedValue> CcdTemps { get; init; } = [];
    /// <summary>Maximale Betriebstemperatur laut Sensor (Intel: Distance to TjMax) – sonst null.</summary>
    public double? TjMaxFromSensor { get; init; }
}

/// <summary>Clock = vom Kern gemeldeter Takt (Momentaufnahme), EffectiveClock = mittlerer Takt inkl. Leerlauf.</summary>
public sealed record CoreInfo(int Index, double? Load, double? Clock, double? Temp, double? Voltage, double? EffectiveClock = null, IReadOnlyList<double?>? Threads = null);

public sealed record GpuInfo
{
    public required string Id { get; init; }
    public string? Name { get; init; }
    public string? Vendor { get; init; }
    public double? Temp { get; init; }
    public double? HotspotTemp { get; init; }
    public double? MemoryTemp { get; init; }
    public double? Load { get; init; }
    public double? MemoryLoad { get; init; }
    public double? MemoryUsedMb { get; init; }
    public double? MemoryTotalMb { get; init; }
    public double? CoreClock { get; init; }
    public double? MemoryClock { get; init; }
    public double? Power { get; init; }
    public double? PowerLimit { get; init; }
    public double? Voltage { get; init; }
    public IReadOnlyList<FanInfo> Fans { get; init; } = [];
    public double? EncoderLoad { get; init; }
    public double? DecoderLoad { get; init; }
    public PcieInfo? Pcie { get; init; }
    public string? DriverVersion { get; init; }
    public bool? Throttling { get; init; }
    public string? ThrottleReason { get; init; }
    /// <summary>Prozessorgrafik (iGPU). Dedizierte Karten stehen in der Liste immer vorn.</summary>
    public bool Integrated { get; init; }
}

public sealed record PcieInfo(int? Generation, int? Width, int? MaxGeneration, int? MaxWidth);

public sealed record FanInfo(string Name, double? Rpm, double? Percent, string Kind = "fan");

public sealed record MemoryInfo
{
    public double? TotalMb { get; init; }
    public double? UsedMb { get; init; }
    public double? AvailableMb { get; init; }
    public double? Load { get; init; }
    public double? ClockMhz { get; init; }
    public double? Temp { get; init; }
    /// <summary>Vom SPD-Thermalsensor des Moduls gemeldete Grenzwerte (DDR5: High/Critical High Limit).</summary>
    public double? TempHighLimit { get; init; }
    public double? TempCriticalLimit { get; init; }
    public double? PageFileUsedMb { get; init; }
    public double? PageFileTotalMb { get; init; }
    public IReadOnlyList<MemoryModule> Modules { get; init; } = [];
}

public sealed record MemoryModule(string Slot, string? Manufacturer, string? PartNumber, double? CapacityMb, double? SpeedMhz, double? ConfiguredSpeedMhz, double? Temp);

public sealed record StorageInfo
{
    public required string Id { get; init; }
    public string? Name { get; init; }
    public string? Model { get; init; }
    public string? Kind { get; init; }
    public double? CapacityGb { get; init; }
    public double? FreeGb { get; init; }
    public IReadOnlyList<string> Volumes { get; init; } = [];
    public double? Temp { get; init; }
    public double? HealthPercent { get; init; }
    public string? HealthStatus { get; init; }
    public double? ReadBps { get; init; }
    public double? WriteBps { get; init; }
    public double? Activity { get; init; }
    public double? PowerOnHours { get; init; }
    public double? DataWrittenGb { get; init; }
    public double? DataReadGb { get; init; }
    public IReadOnlyList<SmartAttribute> Smart { get; init; } = [];
    /// <summary>Vom Laufwerk selbst gemeldete Temperaturgrenzen (NVMe WCTEMP / CCTEMP).</summary>
    public double? WarnTempLimit { get; init; }
    public double? CriticalTempLimit { get; init; }
}

public sealed record SmartAttribute(string Name, double? Value, string? Unit, bool Warning);

public sealed record BoardInfo
{
    public string? Manufacturer { get; init; }
    public string? Model { get; init; }
    public string? BiosVersion { get; init; }
    public string? BiosDate { get; init; }
    public string? Chipset { get; init; }
    public IReadOnlyList<NamedValue> Temps { get; init; } = [];
    public IReadOnlyList<FanInfo> Fans { get; init; } = [];
    public IReadOnlyList<NamedValue> Voltages { get; init; } = [];
    public IReadOnlyList<NamedValue> VrmTemps { get; init; } = [];
    /// <summary>Lüfteranschlüsse mit Steuersignal, aber ohne Drehzahl (vermutlich unbelegt).</summary>
    public int SilentFanHeaders { get; init; }
}

/// <summary>Id = Sensor-Kennung der Quelle (für Hardware Lab), Flag = Grund, warum der Wert nicht bewertet wird.</summary>
public sealed record NamedValue(string Name, double? Value, string Unit = "", string? Id = null, string? Flag = null);

public sealed record NetworkInfo
{
    public double? DownBps { get; init; }
    public double? UpBps { get; init; }
    public double? LatencyMs { get; init; }
    public double? JitterMs { get; init; }
    public double? PacketLoss { get; init; }
    public string? PingTarget { get; init; }
    public double? SessionDownBytes { get; init; }
    public double? SessionUpBytes { get; init; }
    public IReadOnlyList<NetworkAdapter> Adapters { get; init; } = [];
}

public sealed record NetworkAdapter(string Name, string? Description, string? Kind, double? LinkMbps, double? DownBps, double? UpBps, bool IsUp, string? Ipv4);

public sealed record FrameInfo
{
    public bool Available { get; init; }
    public string? Source { get; init; }
    public string? Reason { get; init; }
    public string? ProcessName { get; init; }
    public int? ProcessId { get; init; }
    public double? Fps { get; init; }
    public double? Low1 { get; init; }
    public double? Low01 { get; init; }
    public double? FrameTimeMs { get; init; }
    public double? FrameTimeP99Ms { get; init; }
    public IReadOnlyList<double> RecentFrameTimes { get; init; } = [];
    /// <summary>ok | no_source | no_permission | no_game | paused | background | error</summary>
    public string State { get; init; } = "no_source";
    /// <summary>Anzahl Frames im Auswertefenster der Low-Werte und dessen Länge.</summary>
    public int SampleCount { get; init; }
    public double WindowSeconds { get; init; }
    /// <summary>true, solange zu wenige Frames für eine belastbare 1% / 0,1% Low-Aussage vorliegen.</summary>
    public bool Low1Preliminary { get; init; }
    public bool Low01Preliminary { get; init; }
    /// <summary>Alle seit der letzten Abfrage neu eingegangenen Frametimes (nur intern für Session-Statistik).</summary>
    [System.Text.Json.Serialization.JsonIgnore] public IReadOnlyList<double> NewFrameTimes { get; init; } = [];
}

public sealed record OsInfo
{
    public string? Name { get; init; }
    public string? Version { get; init; }
    public string? Build { get; init; }
    public string? MachineName { get; init; }
    public double? UptimeSeconds { get; init; }
    public DateTimeOffset? BootTime { get; init; }
    public IReadOnlyList<DisplayInfo> Displays { get; init; } = [];
    public BatteryInfo? Battery { get; init; }
    public bool IsElevated { get; init; }
}

public sealed record DisplayInfo(string Name, int Width, int Height, double? RefreshHz, bool Primary, double? Scale);

public sealed record BatteryInfo(double? ChargePercent, bool? Charging, bool? OnAc, double? DesignCapacityMWh, double? FullChargeCapacityMWh, double? WearPercent, double? RateW, double? MinutesRemaining);

public sealed record ProcessInfo
{
    public int Count { get; init; }
    public int? ThreadCount { get; init; }
    public IReadOnlyList<ProcessEntry> TopCpu { get; init; } = [];
    public IReadOnlyList<ProcessEntry> TopRam { get; init; } = [];
    public IReadOnlyList<ProcessEntry> TopGpu { get; init; } = [];
}

public sealed record ProcessEntry(int Pid, string Name, double? CpuPercent, double? RamMb, double? GpuPercent);

/// <summary>Gemessene Komponenten-Leistung + klar markierte Schätzung des Gesamtsystems.</summary>
public sealed record PowerInfo
{
    public double? CpuW { get; init; }
    public double? GpuW { get; init; }
    public double? MeasuredW { get; init; }
    /// <summary>Geschätzter Gesamtverbrauch. Immer eine Schätzung – nie als Messung darstellen.</summary>
    public double? EstimatedTotalW { get; init; }
    public string EstimateMethod { get; init; } = "";
    public double? BatteryRateW { get; init; }
}

public sealed record HealthReport(int Score, string Grade, IReadOnlyList<HealthFactor> Factors, int EvaluatedFactors, int SkippedFactors)
{
    public SensorCoverage? Coverage { get; init; }
    /// <summary>Gesetzt, wenn die Note wegen fehlender/auffälliger Sensoren begrenzt wurde.</summary>
    public string? CapReason { get; init; }
}

/// <summary>Wie vollständig ist die Sensorbasis? Unabhängig vom Health-Score.</summary>
public sealed record SensorCoverage(int Score, int Present, int Expected, IReadOnlyList<CoverageItem> Items);
/// <summary>State: ok | fehlt | auffaellig</summary>
public sealed record CoverageItem(string Key, string Label, string State, bool Important, string? Detail = null);

public sealed record HealthFactor(string Key, string Label, bool Evaluated, double? Value, string? Unit, double Penalty, double MaxPenalty, string Detail);

public enum AlertSeverity { Info, Warning, Critical }

public sealed record Alert
{
    public required string Id { get; init; }
    public required string RuleKey { get; init; }
    public required AlertSeverity Severity { get; init; }
    public required string Title { get; init; }
    public required string Message { get; init; }
    public bool IsHeuristic { get; init; }
    public double? Value { get; init; }
    public double? Threshold { get; init; }
    public DateTimeOffset Since { get; init; }
    public string? Component { get; init; }
}

public sealed record GameSessionInfo(long Id, string Game, string? Executable, DateTimeOffset Start, double DurationSeconds, double? AvgFps, double? EnergyWh, string Detection)
{
    public double? Low1 { get; init; }
    public double? Low01 { get; init; }
    public long Frames { get; init; }
    public bool LowsPreliminary { get; init; }
}

public sealed record SelfStats(double? CpuPercent, double WorkingSetMb, double? GcHeapMb, double LastSampleMs, double IntervalMs, int Clients, string Mode);

public sealed record CapabilityInfo
{
    public bool HardwareMonitor { get; init; }
    public bool Nvml { get; init; }
    public bool PresentMon { get; init; }
    public bool Elevated { get; init; }
    public bool PawnIo { get; init; }
    public IReadOnlyList<string> Notes { get; init; } = [];
}

/// <summary>Generischer Sensoreintrag für das Hardware Lab.</summary>
public sealed record SensorReading(
    string Id, string Hardware, string HardwareType, string SensorType, string Name,
    double? Value, double? Min, double? Max, double? Avg, string Unit, string? Flag = null);
