// Spiegel der C#-Modelle (camelCase; fehlende Felder = Sensor nicht verfügbar).
export type N = number | undefined | null;

/** clock = gemeldeter Takt (Momentaufnahme), effectiveClock = mittlerer Takt inkl. Schlafzuständen. */
export interface CoreInfo { index: number; load?: number; clock?: number; temp?: number; voltage?: number; effectiveClock?: number; threads?: (number | null)[] }
export interface CpuInfo {
  name?: string; vendor?: string; physicalCores?: number; logicalProcessors?: number; load?: number; packageTemp?: number;
  power?: number; voltage?: number; maxClock?: number; avgClock?: number; baseClock?: number; throttling?: boolean;
  cores: CoreInfo[]; threadLoads: (number | null)[]; avgEffectiveClock?: number; threadsPerCore?: number; ccdTemps: NamedValue[]; tjMaxFromSensor?: number;
}
export interface FanInfo { name: string; rpm?: number; percent?: number; kind: string }
export interface GpuInfo {
  id: string; name?: string; vendor?: string; temp?: number; hotspotTemp?: number; memoryTemp?: number; load?: number;
  memoryLoad?: number; memoryUsedMb?: number; memoryTotalMb?: number; coreClock?: number; memoryClock?: number;
  power?: number; powerLimit?: number; voltage?: number; fans: FanInfo[]; encoderLoad?: number; decoderLoad?: number;
  pcie?: { generation?: number; width?: number; maxGeneration?: number; maxWidth?: number }; driverVersion?: string;
  throttling?: boolean; throttleReason?: string; integrated?: boolean;
}
export interface MemoryModule { slot: string; manufacturer?: string; partNumber?: string; capacityMb?: number; speedMhz?: number; configuredSpeedMhz?: number; temp?: number }
export interface MemoryInfo {
  totalMb?: number; usedMb?: number; availableMb?: number; load?: number; clockMhz?: number; temp?: number;
  pageFileUsedMb?: number; pageFileTotalMb?: number; modules: MemoryModule[]; tempHighLimit?: number; tempCriticalLimit?: number;
}
export interface SmartAttribute { name: string; value?: number; unit?: string; warning: boolean }
export interface StorageInfo {
  id: string; name?: string; model?: string; kind?: string; capacityGb?: number; freeGb?: number; volumes: string[]; temp?: number;
  healthPercent?: number; healthStatus?: string; readBps?: number; writeBps?: number; activity?: number; powerOnHours?: number;
  dataWrittenGb?: number; dataReadGb?: number; smart: SmartAttribute[]; warnTempLimit?: number; criticalTempLimit?: number;
}
/** flag: Grund, warum der Wert angezeigt, aber nicht bewertet wird. */
export interface NamedValue { name: string; value?: number; unit: string; id?: string; flag?: string }
export interface BoardInfo {
  manufacturer?: string; model?: string; biosVersion?: string; biosDate?: string; chipset?: string;
  temps: NamedValue[]; fans: FanInfo[]; voltages: NamedValue[]; vrmTemps: NamedValue[]; silentFanHeaders?: number;
}
export interface NetworkAdapter { name: string; description?: string; kind?: string; linkMbps?: number; downBps?: number; upBps?: number; isUp: boolean; ipv4?: string }
export interface NetworkInfo {
  downBps?: number; upBps?: number; latencyMs?: number; jitterMs?: number; packetLoss?: number; pingTarget?: string;
  sessionDownBytes?: number; sessionUpBytes?: number; adapters: NetworkAdapter[];
}
export interface FrameInfo {
  available: boolean; source?: string; reason?: string; processName?: string; processId?: number; fps?: number; low1?: number;
  low01?: number; frameTimeMs?: number; frameTimeP99Ms?: number; recentFrameTimes: number[];
  state?: FrameState; sampleCount?: number; windowSeconds?: number; low1Preliminary?: boolean; low01Preliminary?: boolean;
}
export type FrameState = 'ok' | 'no_source' | 'no_permission' | 'no_game' | 'paused' | 'background' | 'error';
export interface DisplayInfo { name: string; width: number; height: number; refreshHz?: number; primary: boolean; scale?: number }
export interface BatteryInfo { chargePercent?: number; charging?: boolean; onAc?: boolean; designCapacityMWh?: number; fullChargeCapacityMWh?: number; wearPercent?: number; rateW?: number; minutesRemaining?: number }
export interface OsInfo { name?: string; version?: string; build?: string; machineName?: string; uptimeSeconds?: number; bootTime?: string; displays: DisplayInfo[]; battery?: BatteryInfo; isElevated: boolean }
export interface ProcessEntry { pid: number; name: string; cpuPercent?: number; ramMb?: number; gpuPercent?: number }
export interface ProcessInfo { count: number; threadCount?: number; topCpu: ProcessEntry[]; topRam: ProcessEntry[]; topGpu: ProcessEntry[] }
export interface PowerInfo { cpuW?: number; gpuW?: number; measuredW?: number; estimatedTotalW?: number; estimateMethod: string; batteryRateW?: number }
export interface HealthFactor { key: string; label: string; evaluated: boolean; value?: number; unit?: string; penalty: number; maxPenalty: number; detail: string }
export interface CoverageItem { key: string; label: string; state: 'ok' | 'fehlt' | 'auffaellig'; important: boolean; detail?: string }
export interface SensorCoverage { score: number; present: number; expected: number; items: CoverageItem[] }
export interface HealthReport { score: number; grade: string; factors: HealthFactor[]; evaluatedFactors: number; skippedFactors: number; coverage?: SensorCoverage; capReason?: string }
export type ThresholdKind = 'hersteller' | 'modul' | 'laufwerk' | 'sensor' | 'richtwert' | 'benutzer';
export interface ThresholdInfo { key: string; label: string; warn: number; critical: number; unit: string; kind: ThresholdKind; source: string; sourceUrl?: string }
export interface SensorFlag { key: string; component: string; sensor: string; value?: number; unit: string; level: 'unbestaetigt' | 'auffaellig' | 'statisch' | 'grenzwert'; reason: string; readingId?: string }
export type Severity = 'Info' | 'Warning' | 'Critical';
export interface Alert { id: string; ruleKey: string; severity: Severity; title: string; message: string; isHeuristic: boolean; value?: number; threshold?: number; since: string; component?: string }
export interface GameSessionInfo { id: number; game: string; executable?: string; start: string; durationSeconds: number; avgFps?: number; energyWh?: number; detection: string; low1?: number; low01?: number; frames: number; lowsPreliminary: boolean }
export interface SelfStats { cpuPercent?: number; workingSetMb: number; gcHeapMb?: number; lastSampleMs: number; intervalMs: number; clients: number; mode: string }
export interface Capabilities { hardwareMonitor: boolean; nvml: boolean; presentMon: boolean; elevated: boolean; pawnIo: boolean; notes: string[] }

export interface Snapshot {
  systemId: string; systemName: string; timestamp: string; isDemo: boolean; sequence: number;
  cpu?: CpuInfo; gpus: GpuInfo[]; memory?: MemoryInfo; storage: StorageInfo[]; board?: BoardInfo; network?: NetworkInfo;
  frames?: FrameInfo; os?: OsInfo; processes?: ProcessInfo; power?: PowerInfo; health?: HealthReport; alerts: Alert[];
  activeSession?: GameSessionInfo; self?: SelfStats; capabilities: Capabilities;
  thresholds?: import('./metrics').Thresholds; thresholdSources: ThresholdInfo[]; sensorFlags: SensorFlag[];
  fanControl?: FanControlStatus;
}

export interface SensorReading { id: string; hardware: string; hardwareType: string; sensorType: string; name: string; value?: number; min?: number; max?: number; avg?: number; unit: string; flag?: string }
export interface SeriesPoint { t: number; avg: number; min: number; max: number }
export interface Series { metric: string; label: string; unit: string; resolutionSeconds: number; points: SeriesPoint[]; min?: number; max?: number; avg?: number }

export interface Status {
  app: string; version: string; demo: boolean; source: string; systemId: string; systemName: string; principal: 'Local' | 'Device';
  port: number; lan: { enabled: boolean; bound: boolean; error?: string; addresses: string[]; pairing: boolean; firewall?: string; firewallManaged?: boolean };
  capabilities?: Capabilities; dataDirectory?: string; historyBytes: number; clients: number; intervalMs: number;
  engine?: { stage: string; lastError?: string; lastErrorAt?: string; consecutiveErrors: number; hasSnapshot: boolean; tickMs?: number; maxTickMs?: number; timings?: { area: string; lastMs: number; maxMs: number }[] };
  logFile?: string;
}

export interface RemoteStatus { id: string; name: string; baseUrl: string; enabled: boolean; state: string; error?: string; lastUpdate?: string; latest?: Snapshot }

/** Normalisiert Snapshots (Arrays immer vorhanden). */
export function normalize(s: Snapshot): Snapshot {
  s.gpus ??= []; s.storage ??= []; s.alerts ??= []; s.thresholdSources ??= []; s.sensorFlags ??= [];
  s.capabilities ??= { hardwareMonitor: false, nvml: false, presentMon: false, elevated: false, pawnIo: false, notes: [] };
  s.capabilities.notes ??= [];
  if (s.cpu) { s.cpu.cores ??= []; s.cpu.threadLoads ??= []; s.cpu.ccdTemps ??= []; }
  for (const g of s.gpus) g.fans ??= [];
  if (s.memory) s.memory.modules ??= [];
  for (const d of s.storage) { d.volumes ??= []; d.smart ??= []; }
  if (s.board) { s.board.temps ??= []; s.board.fans ??= []; s.board.voltages ??= []; s.board.vrmTemps ??= []; }
  if (s.network) s.network.adapters ??= [];
  if (s.frames) s.frames.recentFrameTimes ??= [];
  if (s.os) s.os.displays ??= [];
  if (s.processes) { s.processes.topCpu ??= []; s.processes.topRam ??= []; s.processes.topGpu ??= []; }
  if (s.health) s.health.factors ??= [];
  return s;
}

export interface FanChannelStatus { id: string; name: string; kind: 'cpu' | 'pump' | 'case'; rpm?: number; target?: number; controlled: boolean; note?: string }
export interface FanControlStatus { mode: 'bios' | 'active' | 'testing'; emergency: boolean; emergencyReason?: string; testSecondsLeft?: number; channels: FanChannelStatus[]; lastError?: string }
