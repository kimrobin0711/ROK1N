using System.Text.RegularExpressions;
using Rok1n.Core.Models;
using Rok1n.Core.Util;

namespace Rok1n.Core.Sensors;

/// <summary>Neutraler Rohsensor (Typ-Namen wie in LibreHardwareMonitor: Temperature, Clock, Load …).</summary>
public sealed record RawSensor(string Type, string Name, double? Value, string? Id = null);

/// <summary>
/// Ordnet Rohsensoren den RØK1N-Modellen zu. Bewusst plattformneutral, damit die Zuordnung mit
/// echten Sensorlisten (Hardware-Lab-Export) getestet werden kann.
/// </summary>
public static partial class SensorMapping
{
    [GeneratedRegex(@"(limit|resolution|threshold|^warning temperature$|^critical temperature$)", RegexOptions.IgnoreCase)]
    private static partial Regex LimitRx();
    [GeneratedRegex(@"^CPU Core #(\d+)(?: Thread #(\d+))?$", RegexOptions.IgnoreCase)] private static partial Regex LoadRx();
    [GeneratedRegex(@"^(?:CPU )?Core #(\d+)$", RegexOptions.IgnoreCase)] private static partial Regex CoreRx();
    [GeneratedRegex(@"^(?:CPU )?Core #(\d+) \(Effective\)$", RegexOptions.IgnoreCase)] private static partial Regex EffRx();
    [GeneratedRegex(@"^(?:CPU )?Core #(\d+)(?: VID)?$", RegexOptions.IgnoreCase)] private static partial Regex VoltRx();
    [GeneratedRegex(@"^(?:CPU )?Core #(\d+) Distance to TjMax$", RegexOptions.IgnoreCase)] private static partial Regex DistRx();
    [GeneratedRegex(@"^CCD ?(\d+)", RegexOptions.IgnoreCase)] private static partial Regex CcdRx();

    /// <summary>
    /// Temperatur-„Sensoren“, die keine Messung, sondern einen hinterlegten Grenzwert liefern
    /// (z. B. DDR5-SPD „Thermal Sensor Critical High Limit“ = 85 °C, NVMe „Warning Temperature“).
    /// </summary>
    public static bool IsLimitSensor(string type, string name) =>
        type.Equals("Temperature", StringComparison.OrdinalIgnoreCase) && LimitRx().IsMatch(name);

    private static double? Get(IEnumerable<RawSensor> s, string type, params string[] names)
    {
        foreach (var n in names)
            foreach (var x in s)
                if (x.Type.Equals(type, StringComparison.OrdinalIgnoreCase) && x.Name.Equals(n, StringComparison.OrdinalIgnoreCase) && x.Value is { } v && !double.IsNaN(v)
                    // 0 °C heißt bei LibreHardwareMonitor „kein Zugriff“ (z. B. ohne Adminrechte/PawnIO) – nicht als Messwert anzeigen
                    && !(type.Equals("Temperature", StringComparison.OrdinalIgnoreCase) && v <= 0))
                    return v;
        return null;
    }

    public static CpuInfo MapCpu(string name, IReadOnlyList<RawSensor> s, int? physicalCores = null, int? logicalProcessors = null)
    {
        var clocks = new SortedDictionary<int, double?>(); var eff = new Dictionary<int, double?>();
        var temps = new Dictionary<int, double?>(); var volts = new Dictionary<int, double?>(); var dist = new Dictionary<int, double>();
        var loadsFlat = new SortedDictionary<int, double?>(); var loadsByThread = new SortedDictionary<(int core, int thread), double?>();
        var ccd = new List<NamedValue>();
        foreach (var x in s)
        {
            switch (x.Type)
            {
                case "Clock":
                    if (EffRx().Match(x.Name) is { Success: true } me) eff[int.Parse(me.Groups[1].Value) - 1] = x.Value;
                    else if (CoreRx().Match(x.Name) is { Success: true } mc) clocks[int.Parse(mc.Groups[1].Value) - 1] = x.Value;
                    break;
                case "Load":
                    if (LoadRx().Match(x.Name) is { Success: true } ml)
                    {
                        var i = int.Parse(ml.Groups[1].Value) - 1;
                        if (ml.Groups[2].Success) loadsByThread[(i, int.Parse(ml.Groups[2].Value))] = x.Value; else loadsFlat[i] = x.Value;
                    }
                    break;
                case "Temperature":
                    if (IsLimitSensor(x.Type, x.Name)) break;
                    if (DistRx().Match(x.Name) is { Success: true } md && x.Value is { } dv) dist[int.Parse(md.Groups[1].Value) - 1] = dv;
                    else if (CoreRx().Match(x.Name) is { Success: true } mt) temps[int.Parse(mt.Groups[1].Value) - 1] = x.Value;
                    else if (CcdRx().IsMatch(x.Name) && x.Value is > 0) ccd.Add(new NamedValue(x.Name, x.Value, "°C", x.Id));
                    break;
                case "Voltage":
                    if (VoltRx().Match(x.Name) is { Success: true } mv) volts[int.Parse(mv.Groups[1].Value) - 1] = x.Value;
                    break;
            }
        }

        // Anzahl physischer Kerne: bevorzugt aus Kerntakten (je Kern genau ein Taktsensor), sonst aus WMI.
        int cores = clocks.Count > 0 ? clocks.Keys.Max() + 1 : temps.Count > 0 ? temps.Keys.Max() + 1 : physicalCores ?? 0;
        if (cores == 0 && loadsByThread.Count > 0) cores = loadsByThread.Keys.Max(k => k.core) + 1;
        if (cores == 0) cores = physicalCores ?? loadsFlat.Count;

        // Thread-Auslastungen: entweder ausdrücklich „Core #n Thread #m“ oder – z. B. bei AMD – fortlaufend
        // „CPU Core #1…#16“ je logischem Prozessor. Benachbarte logische Prozessoren gehören (SMT) zum selben Kern.
        List<double?> threads; int tpc;
        var coreThreads = Enumerable.Range(0, cores).Select(_ => new List<double?>()).ToList();
        if (loadsByThread.Count > 0)
        {
            threads = loadsByThread.Values.ToList();
            foreach (var ((c, _), v) in loadsByThread) if (c < cores) coreThreads[c].Add(v);
            tpc = cores > 0 ? Math.Max(1, (int)Math.Round((double)loadsByThread.Count / cores)) : 1;
        }
        else
        {
            threads = loadsFlat.Values.ToList();
            tpc = cores > 0 ? ProcessorTopology.ThreadsPerCore(threads.Count, cores) : 1;
            for (int i = 0; i < threads.Count && cores > 0; i++)
            {
                var c = i / tpc;
                if (c < cores) coreThreads[c].Add(threads[i]);
            }
        }

        var coreList = Enumerable.Range(0, cores).Select(i =>
        {
            var th = coreThreads[i];
            var vals = th.Where(v => v is not null).Select(v => v!.Value).ToList();
            double? load = vals.Count > 0 ? Math.Round(vals.Average(), 1) : null;
            return new CoreInfo(i, load, clocks.GetValueOrDefault(i), temps.GetValueOrDefault(i), volts.GetValueOrDefault(i), eff.GetValueOrDefault(i), th);
        }).ToList();

        double? tjMax = null;
        foreach (var (i, d) in dist) if (temps.GetValueOrDefault(i) is { } t) { tjMax = Math.Round(t + d); break; }

        var reported = coreList.Where(c => c.Clock is not null).Select(c => c.Clock!.Value).ToList();
        var effAvg = Get(s, "Clock", "Cores (Average Effective)")
                     ?? (eff.Count > 0 && eff.Values.All(v => v is not null) ? Math.Round(eff.Values.Average(v => v!.Value)) : null);
        return new CpuInfo
        {
            Name = name,
            Load = Get(s, "Load", "CPU Total"),
            PackageTemp = Get(s, "Temperature", "CPU Package", "Core (Tctl/Tdie)", "Core (Tdie)", "Core (Tctl)", "Package", "Core Max", "Core Average"),
            Power = Get(s, "Power", "CPU Package", "Package"),
            Voltage = Get(s, "Voltage", "CPU Core", "Core (SVI2 TFN)", "Core (SVI3 TFN)", "Core"),
            MaxClock = reported.Count > 0 ? reported.Max() : null,
            AvgClock = reported.Count > 0 ? Math.Round(reported.Average()) : null,
            AvgEffectiveClock = effAvg,
            Throttling = dist.Count > 0 ? dist.Values.Any(d => d <= 1) : null,
            PhysicalCores = cores > 0 ? cores : physicalCores,
            LogicalProcessors = threads.Count > 0 ? threads.Count : logicalProcessors,
            ThreadsPerCore = tpc,
            Cores = coreList,
            ThreadLoads = threads,
            CcdTemps = ccd,
            TjMaxFromSensor = tjMax
        };
    }

    public sealed record MemoryTemps(double? Temp, double? HighLimit, double? CriticalLimit, IReadOnlyList<NamedValue> Dimms);

    /// <summary>RAM-Temperatur = heißestes Modul; Grenzwerte vom SPD des Moduls (niemals als Messwert verwenden).</summary>
    public static MemoryTemps MapMemoryModules(IEnumerable<(string module, IReadOnlyList<RawSensor> sensors)> modules)
    {
        var dimms = new List<NamedValue>(); var highs = new List<double>(); var crits = new List<double>();
        foreach (var (module, sensors) in modules)
        {
            foreach (var x in sensors.Where(x => x.Type == "Temperature"))
            {
                if (IsLimitSensor(x.Type, x.Name))
                {
                    if (x.Value is not { } lv) continue;
                    if (Regex.IsMatch(x.Name, @"Critical High Limit", RegexOptions.IgnoreCase)) crits.Add(lv);
                    else if (Regex.IsMatch(x.Name, @"^Thermal Sensor High Limit$", RegexOptions.IgnoreCase)) highs.Add(lv);
                    continue;
                }
                if (x.Value is { } v && v > 0) dimms.Add(new NamedValue($"{module} · {x.Name}", v, "°C", x.Id));
            }
        }
        // Plausibilität: nur Grenzwerte übernehmen, die ein sinnvolles Paar bilden
        double? hi = highs.Count > 0 ? highs.Min() : null, cr = crits.Count > 0 ? crits.Min() : null;
        if (hi is not (>= 40 and <= 100) || cr is not (>= 50 and <= 110) || hi >= cr) { hi = null; cr = null; }
        return new MemoryTemps(dimms.Count > 0 ? dimms.Max(d => d.Value) : null, hi, cr, dimms);
    }

    public sealed record StorageTemps(double? Temp, double? WarnLimit, double? CriticalLimit);

    public static StorageTemps MapStorageTemps(IReadOnlyList<RawSensor> s)
    {
        var temps = s.Where(x => x.Type == "Temperature").ToList();
        var measured = temps.Where(x => !IsLimitSensor(x.Type, x.Name) && x.Value is > 0).ToList();
        var main = measured.FirstOrDefault(x => x.Name.Equals("Composite Temperature", StringComparison.OrdinalIgnoreCase))
                   ?? measured.FirstOrDefault(x => x.Name.Equals("Temperature", StringComparison.OrdinalIgnoreCase))
                   ?? measured.FirstOrDefault();
        var warn = Get(temps, "Temperature", "Warning Temperature");
        var crit = Get(temps, "Temperature", "Critical Temperature");
        if (warn is not (>= 40 and <= 110)) warn = null;
        if (crit is not (>= 40 and <= 120) || (warn is not null && crit < warn)) crit = null;
        return new StorageTemps(main?.Value, warn, crit);
    }

    public sealed record BoardSensors(IReadOnlyList<NamedValue> Temps, IReadOnlyList<NamedValue> Vrm, IReadOnlyList<FanInfo> Fans, IReadOnlyList<NamedValue> Volts, int SilentFans);

    public static BoardSensors MapBoard(IReadOnlyList<RawSensor> s)
    {
        var temps = new List<NamedValue>(); var vrm = new List<NamedValue>(); var fans = new List<FanInfo>(); var volts = new List<NamedValue>();
        int silent = 0;
        foreach (var x in s)
        {
            switch (x.Type)
            {
                case "Temperature":
                    // Unbelegte SuperIO-Eingänge liefern 0 °C bzw. ≥ 125 °C → nicht angeschlossen, nicht anzeigen.
                    if (IsLimitSensor(x.Type, x.Name) || x.Value is not { } t || t <= 0 || t >= 125) break;
                    var nv = new NamedValue(x.Name, t, "°C", x.Id);
                    if (IsVrmName(x.Name)) vrm.Add(nv); else temps.Add(nv);
                    break;
                case "Fan":
                    if (x.Value is { } rpm && rpm > 0)
                    {
                        var pump = x.Name.Contains("Pump", StringComparison.OrdinalIgnoreCase) || x.Name.Contains("AIO", StringComparison.OrdinalIgnoreCase);
                        fans.Add(new FanInfo(x.Name, rpm, Get(s, "Control", x.Name), pump ? "pump" : "fan"));
                    }
                    else if (Get(s, "Control", x.Name) is > 0) silent++;
                    break;
                case "Voltage":
                    if (x.Value is { } v && v > 0) volts.Add(new NamedValue(x.Name, Math.Round(v, 3), "V", x.Id));
                    break;
            }
        }
        return new BoardSensors(temps, vrm, fans, volts, silent);
    }

    public static bool IsVrmName(string n) => n.Contains("VRM", StringComparison.OrdinalIgnoreCase) || n.Contains("MOS", StringComparison.OrdinalIgnoreCase);
    public static bool IsChipsetName(string n) => Regex.IsMatch(n, @"\b(PCH|Chipset|FCH)\b", RegexOptions.IgnoreCase);
}
