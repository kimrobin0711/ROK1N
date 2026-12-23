namespace Rok1n.Core.Util;

/// <summary>
/// Portable Version in neuem Ordner: Einstellungen, Historie, gekoppelte Geräte und PresentMon aus dem neuesten
/// Nachbarordner (ROK1N-*, ROB1N-*, NEXUS-*) übernehmen. Es wird kopiert; die Vorversion bleibt unverändert.
/// </summary>
public static class PortableUpgrade
{
    private static readonly string[] Patterns = ["ROK1N-*", "ROB1N-*", "NEXUS-*"];

    /// <summary>Rückgabe: Ordner der übernommenen Vorversion oder null (nichts zu tun / nichts gefunden).</summary>
    public static string? ImportData(string appDir, string dataDir)
    {
        if (File.Exists(Path.Combine(dataDir, "settings.json"))) return null;
        var src = Siblings(appDir)
            .Select(d => (dir: d, settings: Path.Combine(d, "data", "settings.json")))
            .Where(x => File.Exists(x.settings))
            .OrderByDescending(x => File.GetLastWriteTimeUtc(x.settings))
            .Select(x => x.dir).FirstOrDefault();
        if (src is null) return null;
        // Protokolle bleiben beim Original; SQLite-Begleitdateien (-wal/-shm) werden mitkopiert.
        CopyDir(Path.Combine(src, "data"), dataDir, f => f.EndsWith(".log", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".log.1", StringComparison.OrdinalIgnoreCase));
        return src;
    }

    /// <summary>PresentMon ist nicht im Paket enthalten → aus Vorversion übernehmen, falls hier keine liegt.</summary>
    public static string? ImportPresentMon(string appDir)
    {
        var tools = Path.Combine(appDir, "tools");
        if (Directory.Exists(tools) && Directory.GetFiles(tools, "PresentMon*.exe").Length > 0) return null;
        var found = Siblings(appDir)
            .Where(d => Directory.Exists(Path.Combine(d, "tools")))
            .SelectMany(d => Directory.GetFiles(Path.Combine(d, "tools"), "PresentMon*.exe"))
            .OrderByDescending(File.GetLastWriteTimeUtc).FirstOrDefault();
        if (found is null) return null;
        Directory.CreateDirectory(tools);
        File.Copy(found, Path.Combine(tools, Path.GetFileName(found)), false);
        var lic = Path.Combine(Path.GetDirectoryName(found)!, "PresentMon-LICENSE.txt");
        if (File.Exists(lic)) File.Copy(lic, Path.Combine(tools, "PresentMon-LICENSE.txt"), true);
        return found;
    }

    private static IEnumerable<string> Siblings(string appDir)
    {
        var self = Path.GetFullPath(appDir).TrimEnd('\\', '/');
        var parent = Directory.GetParent(self)?.FullName;
        if (parent is null) return [];
        return Patterns.SelectMany(p => { try { return Directory.GetDirectories(parent, p); } catch { return []; } })
            .Where(d => !string.Equals(Path.GetFullPath(d).TrimEnd('\\', '/'), self, StringComparison.OrdinalIgnoreCase));
    }

    private static void CopyDir(string from, string to, Func<string, bool> skip)
    {
        Directory.CreateDirectory(to);
        foreach (var f in Directory.GetFiles(from)) if (!skip(f)) File.Copy(f, Path.Combine(to, Path.GetFileName(f)), true);
        foreach (var d in Directory.GetDirectories(from)) CopyDir(d, Path.Combine(to, Path.GetFileName(d)), skip);
    }
}
