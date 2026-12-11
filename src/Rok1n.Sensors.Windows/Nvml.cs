using System.Runtime.InteropServices;
using System.Text;

namespace Rok1n.Sensors.Windows;

/// <summary>
/// Minimaler, rein lesender NVML-Zugriff (nvml.dll wird mit jedem NVIDIA-Treiber installiert).
/// Es werden ausschließlich Get-Funktionen verwendet – keine Set-Aufrufe für Takt, Power Limit oder Lüfter.
/// </summary>
internal sealed class Nvml : IDisposable
{
    private const string Lib = "nvml.dll";
    private const int NVML_SUCCESS = 0;

    [DllImport(Lib, EntryPoint = "nvmlInit_v2")] private static extern int nvmlInit();
    [DllImport(Lib)] private static extern int nvmlShutdown();
    [DllImport(Lib, EntryPoint = "nvmlDeviceGetCount_v2")] private static extern int nvmlDeviceGetCount(out uint count);
    [DllImport(Lib, EntryPoint = "nvmlDeviceGetHandleByIndex_v2")] private static extern int nvmlDeviceGetHandleByIndex(uint index, out IntPtr device);
    [DllImport(Lib)] private static extern int nvmlDeviceGetName(IntPtr device, byte[] name, uint length);
    [DllImport(Lib)] private static extern int nvmlSystemGetDriverVersion(byte[] version, uint length);
    [DllImport(Lib)] private static extern int nvmlDeviceGetTemperature(IntPtr device, int sensorType, out uint temp);
    [DllImport(Lib)] private static extern int nvmlDeviceGetUtilizationRates(IntPtr device, out Utilization util);
    [DllImport(Lib)] private static extern int nvmlDeviceGetMemoryInfo(IntPtr device, out MemoryInfo mem);
    [DllImport(Lib)] private static extern int nvmlDeviceGetClockInfo(IntPtr device, int clockType, out uint clockMHz);
    [DllImport(Lib)] private static extern int nvmlDeviceGetPowerUsage(IntPtr device, out uint milliwatts);
    [DllImport(Lib)] private static extern int nvmlDeviceGetEnforcedPowerLimit(IntPtr device, out uint milliwatts);
    [DllImport(Lib)] private static extern int nvmlDeviceGetFanSpeed_v2(IntPtr device, uint fan, out uint percent);
    [DllImport(Lib)] private static extern int nvmlDeviceGetNumFans(IntPtr device, out uint numFans);
    [DllImport(Lib)] private static extern int nvmlDeviceGetEncoderUtilization(IntPtr device, out uint util, out uint samplingPeriodUs);
    [DllImport(Lib)] private static extern int nvmlDeviceGetDecoderUtilization(IntPtr device, out uint util, out uint samplingPeriodUs);
    [DllImport(Lib)] private static extern int nvmlDeviceGetCurrPcieLinkGeneration(IntPtr device, out uint gen);
    [DllImport(Lib)] private static extern int nvmlDeviceGetCurrPcieLinkWidth(IntPtr device, out uint width);
    [DllImport(Lib)] private static extern int nvmlDeviceGetMaxPcieLinkGeneration(IntPtr device, out uint gen);
    [DllImport(Lib)] private static extern int nvmlDeviceGetMaxPcieLinkWidth(IntPtr device, out uint width);
    [DllImport(Lib)] private static extern int nvmlDeviceGetCurrentClocksThrottleReasons(IntPtr device, out ulong reasons);

    [StructLayout(LayoutKind.Sequential)] private struct Utilization { public uint gpu; public uint memory; }
    [StructLayout(LayoutKind.Sequential)] private struct MemoryInfo { public ulong total; public ulong free; public ulong used; }

    public sealed record GpuSample(int Index, string? Name, double? Temp, double? Load, double? MemCtrlLoad, double? MemUsedMb, double? MemTotalMb,
        double? CoreClock, double? MemClock, double? Power, double? PowerLimit, IReadOnlyList<double?> FanPercents,
        double? Encoder, double? Decoder, int? PcieGen, int? PcieWidth, int? PcieMaxGen, int? PcieMaxWidth, bool? Throttling, string? ThrottleReason);

    private readonly List<IntPtr> _devices = new();
    public bool Available { get; }
    public string? DriverVersion { get; }
    public string? Error { get; }

    public Nvml()
    {
        try
        {
            if (nvmlInit() != NVML_SUCCESS) { Error = "NVML-Initialisierung fehlgeschlagen"; return; }
            if (nvmlDeviceGetCount(out var n) == NVML_SUCCESS)
                for (uint i = 0; i < n; i++)
                    if (nvmlDeviceGetHandleByIndex(i, out var d) == NVML_SUCCESS) _devices.Add(d);
            var buf = new byte[96];
            if (nvmlSystemGetDriverVersion(buf, (uint)buf.Length) == NVML_SUCCESS) DriverVersion = Str(buf);
            Available = _devices.Count > 0;
        }
        catch (DllNotFoundException) { Error = "Kein NVIDIA-Treiber (nvml.dll) gefunden"; }
        catch (EntryPointNotFoundException) { Error = "NVML-Version zu alt"; }
        catch (Exception ex) { Error = ex.Message; }
    }

    private static string Str(byte[] b) => Encoding.ASCII.GetString(b, 0, Math.Max(0, Array.IndexOf(b, (byte)0) is var i && i >= 0 ? i : b.Length)).Trim();

    private static double? U(Func<(int rc, uint v)> f, double scale = 1)
    {
        try { var (rc, v) = f(); return rc == NVML_SUCCESS ? v * scale : null; }
        catch (EntryPointNotFoundException) { return null; }
    }

    public IReadOnlyList<GpuSample> Read()
    {
        var list = new List<GpuSample>();
        for (int i = 0; i < _devices.Count; i++)
        {
            var d = _devices[i];
            string? name = null;
            var nb = new byte[96]; if (nvmlDeviceGetName(d, nb, (uint)nb.Length) == NVML_SUCCESS) name = Str(nb);
            double? load = null, memCtrl = null;
            if (nvmlDeviceGetUtilizationRates(d, out var u) == NVML_SUCCESS) { load = u.gpu; memCtrl = u.memory; }
            double? used = null, total = null;
            if (nvmlDeviceGetMemoryInfo(d, out var m) == NVML_SUCCESS) { used = m.used / 1048576.0; total = m.total / 1048576.0; }
            var fans = new List<double?>();
            try
            {
                if (nvmlDeviceGetNumFans(d, out var nf) == NVML_SUCCESS)
                    for (uint f = 0; f < nf; f++) fans.Add(nvmlDeviceGetFanSpeed_v2(d, f, out var p) == NVML_SUCCESS ? p : null);
            }
            catch (EntryPointNotFoundException) { }

            bool? throttling = null; string? reason = null;
            try
            {
                if (nvmlDeviceGetCurrentClocksThrottleReasons(d, out var r) == NVML_SUCCESS)
                {
                    // Relevante Gründe: SW-Power-Cap (0x4), HW-Slowdown (0x8), SW-Thermal (0x20), HW-Thermal (0x40), HW-Power-Brake (0x80)
                    var parts = new List<string>();
                    if ((r & 0x4) != 0) parts.Add("Power Limit");
                    if ((r & 0x8) != 0) parts.Add("HW Slowdown");
                    if ((r & 0x20) != 0) parts.Add("Thermisch (SW)");
                    if ((r & 0x40) != 0) parts.Add("Thermisch (HW)");
                    if ((r & 0x80) != 0) parts.Add("Power Brake");
                    // Power-Limit allein ist unter Volllast normales Boost-Verhalten → nicht als Drosselung werten.
                    throttling = (r & (0x8 | 0x20 | 0x40 | 0x80)) != 0;
                    reason = parts.Count > 0 ? string.Join(", ", parts) : null;
                }
            }
            catch (EntryPointNotFoundException) { }

            list.Add(new GpuSample(i, name,
                U(() => (nvmlDeviceGetTemperature(d, 0, out var t), t)),
                load, memCtrl, used, total,
                U(() => (nvmlDeviceGetClockInfo(d, 0, out var c), c)),
                U(() => (nvmlDeviceGetClockInfo(d, 2, out var c), c)),
                U(() => (nvmlDeviceGetPowerUsage(d, out var p), p), 0.001),
                U(() => (nvmlDeviceGetEnforcedPowerLimit(d, out var p), p), 0.001),
                fans,
                U(() => (nvmlDeviceGetEncoderUtilization(d, out var e, out _), e)),
                U(() => (nvmlDeviceGetDecoderUtilization(d, out var e, out _), e)),
                (int?)U(() => (nvmlDeviceGetCurrPcieLinkGeneration(d, out var g), g)),
                (int?)U(() => (nvmlDeviceGetCurrPcieLinkWidth(d, out var w), w)),
                (int?)U(() => (nvmlDeviceGetMaxPcieLinkGeneration(d, out var g), g)),
                (int?)U(() => (nvmlDeviceGetMaxPcieLinkWidth(d, out var w), w)),
                throttling, reason));
        }
        return list;
    }

    public void Dispose() { if (Available) try { nvmlShutdown(); } catch { } }
}
