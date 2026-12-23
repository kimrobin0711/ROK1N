using System.Diagnostics;
using Rok1n.Core.Models;

namespace Rok1n.Sensors.Windows;

/// <summary>
/// Top-Prozesse nach CPU, RAM und GPU. CPU über TotalProcessorTime-Differenzen,
/// GPU über den Windows-Leistungsindikator "GPU Engine" (dieselbe Quelle wie der Task-Manager).
/// </summary>
internal sealed class ProcessSampler
{
    private readonly Dictionary<int, (TimeSpan cpu, DateTime t)> _last = new();
    private readonly PerformanceCounterCategory? _gpuEngine;
    private InstanceDataCollectionCollection? _lastGpu;
    public Dictionary<int, double> LastGpuByPid { get; private set; } = new();
    public Dictionary<int, string> LastNames { get; private set; } = new();

    public ProcessSampler()
    {
        try { _gpuEngine = new PerformanceCounterCategory("GPU Engine"); _lastGpu = _gpuEngine.ReadCategory(); } catch { _gpuEngine = null; }
    }

    private Dictionary<int, double> ReadGpu()
    {
        var map = new Dictionary<int, double>();
        if (_gpuEngine is null || _lastGpu is null) return map;
        InstanceDataCollectionCollection cur;
        try { cur = _gpuEngine.ReadCategory(); } catch { return map; }
        var prev = _lastGpu; _lastGpu = cur;
        try
        {
            var curC = cur["Utilization Percentage"]; var prevC = prev["Utilization Percentage"];
            // pro Prozess das am stärksten genutzte Engine-Typ-Aggregat (3D, Compute, Copy, VideoDecode …) bestimmen
            var perPidType = new Dictionary<(int pid, string type), double>();
            foreach (string inst in curC.Keys)
            {
                // Format: pid_1234_luid_0x..._phys_0_eng_0_engtype_3D
                var pidStart = inst.IndexOf("pid_", StringComparison.Ordinal);
                if (pidStart < 0) continue;
                var pidEnd = inst.IndexOf('_', pidStart + 4);
                if (!int.TryParse(inst.AsSpan(pidStart + 4, pidEnd - pidStart - 4), out var pid)) continue;
                var typeIdx = inst.LastIndexOf("engtype_", StringComparison.Ordinal);
                var type = typeIdx >= 0 ? inst[(typeIdx + 8)..] : "";
                var p = prevC[inst]; if (p is null) continue;
                var v = CounterSample.Calculate(p.Sample, curC[inst].Sample);
                if (float.IsNaN(v)) continue;
                perPidType[(pid, type)] = perPidType.GetValueOrDefault((pid, type)) + v;
            }
            foreach (var ((pid, _), v) in perPidType)
                map[pid] = Math.Max(map.GetValueOrDefault(pid), Math.Min(100, v));
        }
        catch { }
        return map;
    }

    public ProcessInfo Sample()
    {
        var now = DateTime.UtcNow;
        var procs = Process.GetProcesses();
        var gpu = ReadGpu();
        LastGpuByPid = gpu;
        var entries = new List<ProcessEntry>(procs.Length);
        var seen = new HashSet<int>();
        var names = new Dictionary<int, string>();
        int threads = 0;
        var cpus = Environment.ProcessorCount;
        foreach (var p in procs)
        {
            try
            {
                seen.Add(p.Id);
                var name = p.ProcessName + ".exe";
                names[p.Id] = name;
                threads += p.Threads.Count;
                double? cpu = null;
                try
                {
                    var t = p.TotalProcessorTime;
                    if (_last.TryGetValue(p.Id, out var l)) cpu = Math.Max(0, (t - l.cpu).TotalSeconds / (now - l.t).TotalSeconds / cpus * 100);
                    _last[p.Id] = (t, now);
                }
                catch { /* geschützte Prozesse (System, Anti-Cheat) liefern keinen CPU-Zähler */ }
                entries.Add(new ProcessEntry(p.Id, name, cpu is { } c ? Math.Round(c, 1) : null, Math.Round(p.WorkingSet64 / 1048576.0, 1), gpu.TryGetValue(p.Id, out var g) ? Math.Round(g, 1) : null));
            }
            catch { }
            finally { p.Dispose(); }
        }
        foreach (var k in _last.Keys.Where(k => !seen.Contains(k)).ToList()) _last.Remove(k);
        LastNames = names;

        // Gleichnamige Prozesse (Browser, Launcher) zusammenfassen – so wie Nutzer sie wahrnehmen.
        var grouped = entries.Where(e => e.Pid != 0 && e.Name != "Idle.exe")
            .GroupBy(e => e.Name, StringComparer.OrdinalIgnoreCase)
            .Select(g => new ProcessEntry(g.OrderByDescending(x => x.RamMb).First().Pid, g.Key,
                g.Any(x => x.CpuPercent is not null) ? Math.Round(g.Sum(x => x.CpuPercent ?? 0), 1) : null,
                Math.Round(g.Sum(x => x.RamMb ?? 0), 1),
                g.Any(x => x.GpuPercent is not null) ? Math.Round(Math.Min(100, g.Sum(x => x.GpuPercent ?? 0)), 1) : null))
            .ToList();

        return new ProcessInfo
        {
            Count = procs.Length, ThreadCount = threads,
            TopCpu = grouped.Where(e => e.CpuPercent > 0).OrderByDescending(e => e.CpuPercent).Take(8).ToList(),
            TopRam = grouped.OrderByDescending(e => e.RamMb).Take(8).ToList(),
            TopGpu = grouped.Where(e => e.GpuPercent > 0.1).OrderByDescending(e => e.GpuPercent).Take(8).ToList(),
        };
    }
}
