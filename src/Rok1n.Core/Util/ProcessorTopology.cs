using System.Text.RegularExpressions;

namespace Rok1n.Core.Util;

/// <summary>
/// Ordnet Instanzen des Leistungsindikators „Processor Information“ (Format „Gruppe,Index“).
/// Windows liefert die Schlüssel kleingeschrieben („0,_total“), auf Systemen mit mehreren Prozessorgruppen
/// gibt es zusätzlich Gruppensummen („1,_total“). Alles, was nicht exakt „Zahl,Zahl“ ist, wird ignoriert –
/// unabhängig von Sprache, Groß-/Kleinschreibung und Reihenfolge der Rohdaten.
/// </summary>
public static partial class ProcessorTopology
{
    [GeneratedRegex(@"^\s*(\d+)\s*,\s*(\d+)\s*$")] private static partial Regex InstanceRx();

    public static IReadOnlyList<string> OrderLogicalInstances(IEnumerable<string> instances) =>
        instances
            .Select(i => (name: i, m: InstanceRx().Match(i ?? "")))
            .Where(x => x.m.Success)
            .Select(x => (x.name, group: int.Parse(x.m.Groups[1].Value), index: int.Parse(x.m.Groups[2].Value)))
            .OrderBy(x => x.group).ThenBy(x => x.index)
            .Select(x => x.name)
            .ToList();

    /// <summary>Verteilt logische Prozessoren auf physische Kerne (SMT: aufeinanderfolgende Threads gehören zu einem Kern).</summary>
    public static int ThreadsPerCore(int logical, int physical) =>
        physical > 0 && logical >= physical && logical % physical == 0 ? logical / physical : 1;
}
