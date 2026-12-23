using System.Diagnostics;
using Rok1n.Core.Util;

namespace Rok1n.Sensors.Windows;

/// <summary>
/// Windows-Leistungsindikatoren (ohne Adminrechte):
///  • "% Processor Utility" pro logischem Prozessor – entspricht der Task-Manager-Auslastung
///  • "Processor Frequency" × "% Processor Performance" – effektiver Takt je Kern
///  • PhysicalDisk – Lese-/Schreibrate und Aktivität
/// ReadCategory liest alle Instanzen in einem Aufruf (deutlich günstiger als Einzelzähler).
/// </summary>
internal sealed class PerfCounters
{
    private readonly PerformanceCounterCategory? _proc;
    private readonly PerformanceCounterCategory? _disk;
    private InstanceDataCollectionCollection? _lastProc, _lastDisk;

    public PerfCounters()
    {
        try { _proc = new PerformanceCounterCategory("Processor Information"); _lastProc = _proc.ReadCategory(); } catch { _proc = null; }
        try { _disk = new PerformanceCounterCategory("PhysicalDisk"); _lastDisk = _disk.ReadCategory(); } catch { _disk = null; }
    }

    public bool Available => _proc is not null;

    private static double? Calc(InstanceDataCollectionCollection prev, InstanceDataCollectionCollection cur, string counter, string instance)
    {
        try
        {
            var p = prev[counter]?[instance]; var c = cur[counter]?[instance];
            if (p is null || c is null) return null;
            var v = CounterSample.Calculate(p.Sample, c.Sample);
            return float.IsNaN(v) ? null : v;
        }
        catch { return null; }
    }

    private static double? Raw(InstanceDataCollectionCollection cur, string counter, string instance)
    {
        try { return cur[counter]?[instance]?.RawValue; } catch { return null; }
    }

    public sealed record CpuPerf(double? Total, IReadOnlyList<double?> Threads, IReadOnlyList<double?> ThreadClocks);

    public CpuPerf? ReadCpu()
    {
        if (_proc is null || _lastProc is null) return null;
        InstanceDataCollectionCollection cur;
        try { cur = _proc.ReadCategory(); } catch { return null; }
        var prev = _lastProc; _lastProc = cur;
        // Schlüssel sind intern kleingeschrieben ("0,_total") – Sortierung/Filter daher über ProcessorTopology (robust, getestet).
        IReadOnlyList<string> instances;
        try { instances = ProcessorTopology.OrderLogicalInstances(cur["% Processor Utility"].Keys.Cast<string>()); } catch { return null; }
        var threads = instances.Select(i => Calc(prev, cur, "% Processor Utility", i) is { } v ? Math.Round(Math.Clamp(v, 0, 100), 1) : (double?)null).ToList();
        var clocks = instances.Select(i =>
        {
            var freq = Raw(cur, "Processor Frequency", i);
            var perf = Calc(prev, cur, "% Processor Performance", i);
            return freq is { } f && perf is { } pf ? Math.Round(f * pf / 100) : (double?)null;
        }).ToList();
        var total = Calc(prev, cur, "% Processor Utility", "_Total") ?? Calc(prev, cur, "% Processor Utility", "_total");
        return new CpuPerf(total is { } t ? Math.Round(Math.Clamp(t, 0, 100), 1) : null, threads, clocks);
    }

    public sealed record DiskPerf(int Number, double? ReadBps, double? WriteBps, double? Activity);

    public IReadOnlyList<DiskPerf> ReadDisks()
    {
        if (_disk is null || _lastDisk is null) return [];
        InstanceDataCollectionCollection cur;
        try { cur = _disk.ReadCategory(); } catch { return []; }
        var prev = _lastDisk; _lastDisk = cur;
        var list = new List<DiskPerf>();
        try
        {
            foreach (string inst in cur["Disk Read Bytes/sec"].Keys)
            {
                if (inst.Contains("_total", StringComparison.OrdinalIgnoreCase)) continue;
                if (!int.TryParse(inst.Split(' ')[0], out var num)) continue;
                var idle = Calc(prev, cur, "% Idle Time", inst);
                list.Add(new DiskPerf(num, Calc(prev, cur, "Disk Read Bytes/sec", inst), Calc(prev, cur, "Disk Write Bytes/sec", inst),
                    idle is { } i ? Math.Round(Math.Clamp(100 - i, 0, 100), 1) : null));
            }
        }
        catch { }
        return list;
    }
}
