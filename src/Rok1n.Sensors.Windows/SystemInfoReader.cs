using System.Management;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using Rok1n.Core.Models;
using Rok1n.Sensors.Windows.Native;

namespace Rok1n.Sensors.Windows;

/// <summary>Statische bzw. selten wechselnde Systeminformationen (WMI, Registry, Win32). Wird gecacht.</summary>
internal static class SystemInfoReader
{
    private static IEnumerable<ManagementBaseObject> Wmi(string query, string scope = @"root\cimv2")
    {
        var list = new List<ManagementBaseObject>();
        try
        {
            using var s = new ManagementObjectSearcher(new ManagementScope(scope), new ObjectQuery(query), new System.Management.EnumerationOptions { Timeout = TimeSpan.FromSeconds(5), ReturnImmediately = true, Rewindable = false });
            foreach (var o in s.Get()) list.Add(o);
        }
        catch { /* WMI-Klasse auf diesem System nicht verfügbar */ }
        return list;
    }

    private static string? S(ManagementBaseObject o, string p) { try { return o[p]?.ToString()?.Trim(); } catch { return null; } }
    private static double? D(ManagementBaseObject o, string p) { try { return o[p] is { } v ? Convert.ToDouble(v) : null; } catch { return null; } }

    public sealed record CpuStatic(string? Name, string? Vendor, int? Cores, int? Logical, double? MaxClock);

    public static CpuStatic Cpu()
    {
        string? name = null, vendor = null;
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0");
            name = (k?.GetValue("ProcessorNameString") as string)?.Trim();
            vendor = (k?.GetValue("VendorIdentifier") as string)?.Trim() switch { "AuthenticAMD" => "AMD", "GenuineIntel" => "Intel", var v => v };
        }
        catch { }
        int? cores = null, logical = null; double? max = null;
        foreach (var o in Wmi("SELECT NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed FROM Win32_Processor"))
        {
            cores = (cores ?? 0) + (int)(D(o, "NumberOfCores") ?? 0);
            logical = (logical ?? 0) + (int)(D(o, "NumberOfLogicalProcessors") ?? 0);
            max ??= D(o, "MaxClockSpeed");
        }
        return new CpuStatic(name, vendor, cores, logical ?? Environment.ProcessorCount, max);
    }

    public static (string? manufacturer, string? model, string? bios, string? biosDate, string? chipset) Board()
    {
        string? man = null, model = null, bios = null, biosDate = null, chipset = null;
        foreach (var o in Wmi("SELECT Manufacturer, Product FROM Win32_BaseBoard")) { man = S(o, "Manufacturer"); model = S(o, "Product"); }
        foreach (var o in Wmi("SELECT SMBIOSBIOSVersion, ReleaseDate FROM Win32_BIOS"))
        {
            bios = S(o, "SMBIOSBIOSVersion");
            var rd = S(o, "ReleaseDate");
            if (rd is { Length: >= 8 }) biosDate = $"{rd[..4]}-{rd[4..6]}-{rd[6..8]}";
        }
        // Chipsatz: aus PnP-Gerätenamen abgeleitet (LPC/eSPI-Controller bei Intel, "Chipset"/"SMBus" bei AMD).
        foreach (var o in Wmi("SELECT Name FROM Win32_PnPEntity WHERE Name LIKE '%LPC%' OR Name LIKE '%eSPI%' OR Name LIKE '%Chipset%' OR Name LIKE '%SMBus%'"))
        {
            var n = S(o, "Name"); if (n is null) continue;
            if (n.Contains("LPC") || n.Contains("eSPI")) { chipset = n.Replace("LPC/eSPI Controller", "").Replace("LPC Controller", "").Replace("(R)", "").Trim(); break; }
            chipset ??= n;
        }
        return (man, model, bios, biosDate, chipset);
    }

    public static IReadOnlyList<MemoryModule> MemoryModules() =>
        Wmi("SELECT DeviceLocator, BankLabel, Manufacturer, PartNumber, Capacity, Speed, ConfiguredClockSpeed FROM Win32_PhysicalMemory")
            .Select(o => new MemoryModule(S(o, "DeviceLocator") ?? S(o, "BankLabel") ?? "DIMM", S(o, "Manufacturer"), S(o, "PartNumber"),
                D(o, "Capacity") is { } c ? c / 1048576 : null, D(o, "Speed"), D(o, "ConfiguredClockSpeed"), null)).ToList();

    public static (double? totalMb, double? usedMb) PageFile()
    {
        double? total = null, used = null;
        foreach (var o in Wmi("SELECT AllocatedBaseSize, CurrentUsage FROM Win32_PageFileUsage"))
        { total = (total ?? 0) + (D(o, "AllocatedBaseSize") ?? 0); used = (used ?? 0) + (D(o, "CurrentUsage") ?? 0); }
        return (total, used);
    }

    public static (string? name, string? version, string? build) Os()
    {
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
            var name = k?.GetValue("ProductName") as string;
            var build = k?.GetValue("CurrentBuild") as string;
            var ubr = k?.GetValue("UBR");
            // ProductName meldet unter Windows 11 aus Kompatibilitätsgründen weiterhin "Windows 10".
            if (int.TryParse(build, out var b) && b >= 22000 && name is not null) name = name.Replace("Windows 10", "Windows 11");
            return (name, k?.GetValue("DisplayVersion") as string, ubr is null ? build : $"{build}.{ubr}");
        }
        catch { return (RuntimeInformation.OSDescription, null, null); }
    }

    public sealed record VideoController(string Name, string? DriverVersion, double? VramMb);

    public static IReadOnlyList<VideoController> VideoControllers() =>
        Wmi("SELECT Name, DriverVersion, AdapterRAM FROM Win32_VideoController")
            .Select(o => new VideoController(S(o, "Name") ?? "GPU", S(o, "DriverVersion"), D(o, "AdapterRAM") is { } r ? r / 1048576 : null))
            .Where(v => !v.Name.Contains("Basic Display", StringComparison.OrdinalIgnoreCase) && !v.Name.Contains("Remote", StringComparison.OrdinalIgnoreCase)).ToList();

    public sealed record PhysicalDisk(int Number, string Name, string? MediaType, string? Bus, double? SizeGb, string? Health, IReadOnlyList<string> Letters);

    /// <summary>Physische Laufwerke inkl. Laufwerksbuchstaben und Windows-Gesundheitsstatus (ohne Adminrechte).</summary>
    public static IReadOnlyList<PhysicalDisk> PhysicalDisks()
    {
        const string ns = @"root\Microsoft\Windows\Storage";
        var letters = new Dictionary<int, List<string>>();
        foreach (var p in Wmi("SELECT DiskNumber, DriveLetter FROM MSFT_Partition", ns))
        {
            var dn = (int)(D(p, "DiskNumber") ?? -1);
            if (p["DriveLetter"] is char c && c != '\0') (letters.TryGetValue(dn, out var l) ? l : letters[dn] = []).Add($"{c}:");
            else if (D(p, "DriveLetter") is { } dl && dl > 0) (letters.TryGetValue(dn, out var l2) ? l2 : letters[dn] = []).Add($"{(char)dl}:");
        }
        var list = new List<PhysicalDisk>();
        foreach (var o in Wmi("SELECT DeviceId, FriendlyName, MediaType, BusType, Size, HealthStatus FROM MSFT_PhysicalDisk", ns))
        {
            if (!int.TryParse(S(o, "DeviceId"), out var num)) continue;
            var media = (int)(D(o, "MediaType") ?? 0) switch { 3 => "HDD", 4 => "SSD", 5 => "SCM", _ => null };
            var bus = (int)(D(o, "BusType") ?? 0) switch { 7 => "USB", 11 => "SATA", 17 => "NVMe", 8 => "RAID", 10 => "SAS", _ => null };
            var health = (int)(D(o, "HealthStatus") ?? -1) switch { 0 => "Good", 1 => "Warning", 2 => "Bad", _ => null };
            list.Add(new PhysicalDisk(num, S(o, "FriendlyName") ?? $"Disk {num}", bus == "NVMe" ? "NVMe" : media, bus,
                D(o, "Size") is { } sz ? Math.Round(sz / 1e9 / 1.073741824, 1) : null, health, letters.GetValueOrDefault(num) ?? []));
        }
        return list.OrderBy(d => d.Number).ToList();
    }

    public static IReadOnlyList<DisplayInfo> Displays()
    {
        var result = new List<DisplayInfo>();
        try
        {
            if (NativeMethods.GetDisplayConfigBufferSizes(NativeMethods.QDC_ONLY_ACTIVE_PATHS, out var np, out var nm) != 0) return result;
            var paths = new NativeMethods.DISPLAYCONFIG_PATH_INFO[np];
            var modes = new NativeMethods.DISPLAYCONFIG_MODE_INFO[nm];
            if (NativeMethods.QueryDisplayConfig(NativeMethods.QDC_ONLY_ACTIVE_PATHS, ref np, paths, ref nm, modes, IntPtr.Zero) != 0) return result;
            var scale = NativeMethods.GetDpiForSystem() / 96.0;
            for (int i = 0; i < np; i++)
            {
                var p = paths[i];
                var req = new NativeMethods.DISPLAYCONFIG_TARGET_DEVICE_NAME();
                req.header.type = 2; // DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME
                req.header.size = (uint)Marshal.SizeOf<NativeMethods.DISPLAYCONFIG_TARGET_DEVICE_NAME>();
                req.header.adapterId = p.targetInfo.adapterId; req.header.id = p.targetInfo.id;
                var name = NativeMethods.DisplayConfigGetDeviceInfo(ref req) == 0 && !string.IsNullOrWhiteSpace(req.monitorFriendlyDeviceName) ? req.monitorFriendlyDeviceName : $"Display {i + 1}";
                int w = 0, h = 0; bool primary = false;
                var mi = p.sourceInfo.modeInfoIdx;
                if (mi < nm && modes[mi].infoType == 1)
                {
                    var sm = modes[mi].info.sourceMode; w = (int)sm.width; h = (int)sm.height;
                    primary = sm.position.x == 0 && sm.position.y == 0;
                }
                var rr = p.targetInfo.refreshRate;
                double? hz = rr.Denominator > 0 ? Math.Round(rr.Numerator / (double)rr.Denominator, 2) : null;
                result.Add(new DisplayInfo(name, w, h, hz, primary, scale));
            }
        }
        catch { }
        return result;
    }

    public static bool PawnIoInstalled()
    {
        try { using var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\PawnIO"); return k is not null; }
        catch { return false; }
    }

    public static (double? percent, bool? charging, bool? onAc) PowerStatus()
    {
        if (!NativeMethods.GetSystemPowerStatus(out var s)) return default;
        if ((s.BatteryFlag & 128) != 0 || s.BatteryFlag == 255) return (null, null, s.ACLineStatus == 1 ? true : s.ACLineStatus == 0 ? false : null); // keine Batterie
        return (s.BatteryLifePercent <= 100 ? s.BatteryLifePercent : null, (s.BatteryFlag & 8) != 0, s.ACLineStatus == 1);
    }

    public static bool HasBattery()
    {
        if (!NativeMethods.GetSystemPowerStatus(out var s)) return false;
        return !((s.BatteryFlag & 128) != 0 || s.BatteryFlag == 255);
    }
}
