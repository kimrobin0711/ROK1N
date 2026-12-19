using System.IO.Compression;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Rok1n.Core.Setup;

/// <summary>
/// Plattformneutraler Teil des Setups: Programmdateien aus dem eingebetteten ZIP auspacken und Einstellungen
/// vorbelegen. Die Benutzerdaten (Ordner <c>data</c>: Historie, Einstellungen, Token) werden nie überschrieben.
/// </summary>
public static class InstallPayload
{
    /// <summary>Ordner, die das Setup nie anfasst (Benutzerdaten).</summary>
    public static readonly string[] Protected = ["data/"];

    /// <summary>
    /// Packt alle Einträge aus (ein gemeinsamer Wurzelordner wie <c>ROK1N/</c> wird entfernt) und meldet den Fortschritt
    /// in Bytes. Pfade außerhalb des Zielordners (Zip-Slip) werden abgelehnt. Gibt die Anzahl geschriebener Dateien zurück.
    /// </summary>
    /// <summary>Eine Zieldatei ist von einem laufenden Prozess belegt.</summary>
    public sealed class LockedFileException(string file, Exception inner) : IOException($"Datei belegt: {file}", inner) { public string File { get; } = file; }

    public static (int written, int unchanged) Extract(Stream zip, string targetDir, IProgress<(long done, long total)>? progress = null, CancellationToken ct = default)
    {
        using var archive = new ZipArchive(zip, ZipArchiveMode.Read, leaveOpen: true);
        var files = archive.Entries.Where(e => !string.IsNullOrEmpty(e.Name)).ToList();
        var prefix = CommonRoot(files.Select(e => e.FullName.Replace('\\', '/')));
        var root = Path.GetFullPath(targetDir);
        var rootWithSep = root.EndsWith(Path.DirectorySeparatorChar) ? root : root + Path.DirectorySeparatorChar;
        long total = files.Sum(e => e.Length), done = 0; int written = 0, unchanged = 0;
        Directory.CreateDirectory(root);
        foreach (var e in files)
        {
            ct.ThrowIfCancellationRequested();
            var rel = e.FullName.Replace('\\', '/')[prefix.Length..];
            if (Protected.Any(p => rel.StartsWith(p, StringComparison.OrdinalIgnoreCase))) { done += e.Length; continue; }
            var dest = Path.GetFullPath(Path.Combine(root, rel));
            if (!dest.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException($"Ungültiger Pfad im Paket: {e.FullName}");
            Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
            // Erst in eine Temp-Datei, dann ersetzen: ein Abbruch hinterlässt keine halbe EXE
            var tmp = dest + ".setup-tmp";
            using (var src = e.Open()) using (var dst = File.Create(tmp)) src.CopyTo(dst);
            // Unveränderte Dateien nicht anfassen – so stören auch noch geöffnete, identische Dateien nicht
            if (File.Exists(dest) && SameContent(tmp, dest)) { File.Delete(tmp); done += e.Length; unchanged++; progress?.Report((done, total)); continue; }
            try { File.Move(tmp, dest, overwrite: true); }
            catch (Exception ex) when (ex is UnauthorizedAccessException or IOException)
            {
                try { File.Delete(tmp); } catch { }
                throw new LockedFileException(rel, ex);
            }
            done += e.Length; written++;
            progress?.Report((done, total));
        }
        return (written, unchanged);
    }

    private static bool SameContent(string a, string b)
    {
        try
        {
            var fa = new FileInfo(a); var fb = new FileInfo(b);
            if (fa.Length != fb.Length) return false;
            using var sa = File.OpenRead(a); using var sb = new FileStream(b, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return System.Security.Cryptography.SHA256.HashData(sa).AsSpan().SequenceEqual(System.Security.Cryptography.SHA256.HashData(sb));
        }
        catch { return false; }
    }

    /// <summary>Gemeinsamer erster Ordner aller Einträge (z. B. <c>ROK1N/</c>) oder leer.</summary>
    public static string CommonRoot(IEnumerable<string> paths)
    {
        string? first = null;
        foreach (var p in paths)
        {
            var i = p.IndexOf('/');
            if (i <= 0) return "";
            var seg = p[..(i + 1)];
            first ??= seg;
            if (!string.Equals(first, seg, StringComparison.OrdinalIgnoreCase)) return "";
        }
        return first ?? "";
    }

    /// <summary>
    /// Setzt Werte in <c>data/desktop.json</c>, ohne vorhandene Einstellungen zu verlieren (z. B. Sensor-Panel einschalten).
    /// </summary>
    public static void MergeDesktopSettings(string dataDir, IReadOnlyDictionary<string, JsonNode?> values)
    {
        Directory.CreateDirectory(dataDir);
        var path = Path.Combine(dataDir, "desktop.json");
        JsonObject obj;
        try { obj = File.Exists(path) ? JsonNode.Parse(File.ReadAllText(path)) as JsonObject ?? new JsonObject() : new JsonObject(); }
        catch (JsonException) { obj = new JsonObject(); }
        foreach (var (k, v) in values) obj[k] = v?.DeepClone();
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, obj.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
        File.Move(tmp, path, overwrite: true);
    }
}
