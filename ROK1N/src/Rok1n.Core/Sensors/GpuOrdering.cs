using System.Text.RegularExpressions;
using Rok1n.Core.Models;

namespace Rok1n.Core.Sensors;

/// <summary>
/// Reihenfolge der Grafikkarten: dedizierte Karte zuerst, Prozessorgrafik (iGPU) danach.
/// Alle Ansichten zeigen die erste Karte als „die“ GPU – ohne Sortierung landet z. B. die
/// Radeon-Grafik eines Ryzen 7000 vor der RTX, sobald das BIOS die iGPU aktiviert.
/// </summary>
public static partial class GpuOrdering
{
    [GeneratedRegex(@"^(AMD\s+)?Radeon(\(TM\))?\s+(Graphics|Vega|\d{3}M\b)", RegexOptions.IgnoreCase)]
    private static partial Regex AmdIntegrated();

    [GeneratedRegex(@"\b(UHD|Iris|HD Graphics)\b|^Intel(\(R\))?\s+(Arc(\(TM\))?\s+)?Graphics$", RegexOptions.IgnoreCase)]
    private static partial Regex IntelIntegrated();

    /// <param name="hasNvml">Karte wird über NVML gelesen → immer dediziert.</param>
    public static bool IsIntegrated(string? name, string? vendor, double? memoryTotalMb, bool hasNvml)
    {
        if (hasNvml || vendor == "NVIDIA") return false;
        var n = (name ?? "").Trim();
        if (vendor == "AMD" && AmdIntegrated().IsMatch(n)) return true;
        if (vendor == "Intel" && IntelIntegrated().IsMatch(n)) return true;
        // Ohne eindeutigen Namen: sehr wenig eigener Grafikspeicher spricht für reservierten Systemspeicher.
        return vendor is "AMD" or "Intel" && memoryTotalMb is > 0 and <= 2048;
    }

    /// <summary>Dedizierte Karten vor iGPUs, innerhalb einer Gruppe größter Grafikspeicher zuerst; Ids neu vergeben.</summary>
    public static List<GpuInfo> Order(IEnumerable<GpuInfo> gpus) =>
        gpus.Select((g, i) => (g, i))
            .OrderBy(x => x.g.Integrated)
            .ThenByDescending(x => x.g.MemoryTotalMb ?? 0)
            .ThenBy(x => x.i)
            .Select((x, i) => x.g with { Id = $"gpu{i}" })
            .ToList();
}
