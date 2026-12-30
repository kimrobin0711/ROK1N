using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Rok1n.Core.Twin;

/// <summary>Optionale Erweiterung: rendert den digitalen Zwilling für eine eigene Konfiguration lokal mit Blender.
/// Blender ist keine Voraussetzung für RØK1N. Gerendert wird nur nach ausdrücklicher Bestätigung, nie während eines Spiels;
/// bei Fehler oder Abbruch bleibt das bisherige Modell aktiv. Das Ergebnis liegt im lokalen Cache (Schlüssel = visuelle Konfiguration).</summary>
public sealed class BlenderRenderer
{
    public const string RendererVersion = "premium-1.46.0";
    public sealed record BlenderInfo(string Path, string Version, bool Supported, string? Note);
    public sealed record CacheEntry(string Key, DateTime Created, string Device, double Seconds, string[] Views, TwinVisual Config);
    public sealed class JobState
    {
        public string Key { get; init; } = "";
        public string Status { get; set; } = "running";     // running | done | failed | cancelled
        public string Step { get; set; } = "";
        public int StepIndex { get; set; }
        public int StepCount { get; set; }
        public double Progress { get; set; }                 // 0..1
        public double? EtaSeconds { get; set; }
        public DateTime Started { get; init; } = DateTime.UtcNow;
        public string? Device { get; set; }
        public string? Error { get; set; }
        public List<string> Log { get; } = [];
    }

    private readonly string _cacheDir, _scriptsDir;
    private readonly Func<bool> _isGaming;
    private readonly object _lock = new();
    private Process? _proc;
    private CancellationTokenSource? _cts;
    public JobState? Job { get; private set; }
    public event Action<string>? Completed;

    public BlenderRenderer(string dataDir, string scriptsDir, Func<bool> isGaming)
    {
        _cacheDir = Path.Combine(dataDir, "twin-cache"); Directory.CreateDirectory(_cacheDir);
        _scriptsDir = scriptsDir; _isGaming = isGaming;
    }
    public string CacheDir => _cacheDir;
    static readonly (string Key, string Name)[] Looks = [("c", "Cinematic"), ("i", "Immersive")];
    public bool ScriptsAvailable => File.Exists(Path.Combine(_scriptsDir, "case.py")) && File.Exists(Path.Combine(_scriptsDir, "pack_twin.py"));

    // ---------- Blender finden ----------
    public static IEnumerable<string> Candidates(string? configured)
    {
        if (!string.IsNullOrWhiteSpace(configured)) yield return configured;
        if (Environment.GetEnvironmentVariable("BLENDER_PATH") is { Length: > 0 } env) yield return env;
        if (OperatingSystem.IsWindows())
        {
            foreach (var pf in new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86) })
            {
                var root = Path.Combine(pf, "Blender Foundation");
                if (Directory.Exists(root))
                    foreach (var d in Directory.GetDirectories(root).OrderByDescending(VersionOf)) yield return Path.Combine(d, "blender.exe");
            }
            yield return @"C:\Program Files (x86)\Steam\steamapps\common\Blender\blender.exe";
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var store = Path.Combine(local, "Microsoft", "WindowsApps", "blender.exe");   // Microsoft Store
            yield return store;
            string? reg = null;
            try { reg = Microsoft.Win32.Registry.GetValue(@"HKEY_CLASSES_ROOT\blendfile\shell\open\command", "", null) as string; } catch { }
            if (reg is not null && Regex.Match(reg, "\"([^\"]+blender\\.exe)\"", RegexOptions.IgnoreCase) is { Success: true } m) yield return m.Groups[1].Value;
        }
        else
        {
            yield return "/usr/bin/blender"; yield return "/usr/local/bin/blender"; yield return "/snap/bin/blender";
            yield return "/Applications/Blender.app/Contents/MacOS/Blender";
        }
        foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
            if (dir.Length > 0) yield return Path.Combine(dir, OperatingSystem.IsWindows() ? "blender.exe" : "blender");
    }
    private static Version VersionOf(string dir) => Regex.Match(Path.GetFileName(dir), @"(\d+)\.(\d+)") is { Success: true } m ? new Version(int.Parse(m.Groups[1].Value), int.Parse(m.Groups[2].Value)) : new Version(0, 0);

    public static BlenderInfo? Detect(string? configured)
    {
        foreach (var c in Candidates(configured).Distinct())
        {
            try
            {
                if (!File.Exists(c)) continue;
                var psi = new ProcessStartInfo(c, "-b --factory-startup --version") { RedirectStandardOutput = true, RedirectStandardError = false, UseShellExecute = false, CreateNoWindow = true };
                using var p = Process.Start(psi)!;
                var outp = p.StandardOutput.ReadToEnd();
                if (!p.WaitForExit(20000)) { try { p.Kill(true); } catch { } continue; }
                var m = Regex.Match(outp, @"Blender (\d+)\.(\d+)(?:\.(\d+))?");
                if (!m.Success) continue;
                var ver = new Version(int.Parse(m.Groups[1].Value), int.Parse(m.Groups[2].Value), m.Groups[3].Success ? int.Parse(m.Groups[3].Value) : 0);
                var ok = ver >= new Version(4, 2);
                return new BlenderInfo(c, ver.ToString(), ok, ok ? null : "Benötigt Blender 4.2 oder neuer (AgX-Farbraum, WebP-Ausgabe).");
            }
            catch { /* nächster Kandidat */ }
        }
        return null;
    }

    // ---------- Cache ----------
    public List<CacheEntry> Cache()
    {
        var list = new List<CacheEntry>();
        foreach (var d in Directory.GetDirectories(_cacheDir))
        {
            var meta = Path.Combine(d, "meta.json");
            if (!File.Exists(meta) || Path.GetFileName(d).EndsWith(".partial")) continue;
            try { if (JsonSerializer.Deserialize<CacheEntry>(File.ReadAllText(meta)) is { } e) list.Add(e); } catch { }
        }
        return list.OrderByDescending(e => e.Created).ToList();
    }
    public bool Has(string key) => File.Exists(Path.Combine(_cacheDir, key, "meta.json"));
    public bool Delete(string key)
    {
        if (!Regex.IsMatch(key, "^[0-9a-f]{16}$")) return false;
        var d = Path.Combine(_cacheDir, key);
        if (!Directory.Exists(d) || (Job is { Status: "running" } j && j.Key == key)) return false;
        Directory.Delete(d, true); return true;
    }

    // ---------- Rendern ----------
    public sealed record Plan(string[] Views, int Spp, double EstimatedMinutesGpu, double EstimatedMinutesCpu);
    public static Plan MakePlan(bool includeDesk, bool explode, string quality)
    {
        var views = new List<string> { "cinematic", "editor" };
        if (explode) views.Add("explode");
        if (includeDesk) views.Add("desk");
        var spp = quality == "high" ? 128 : 64;
        // grobe Schätzung: GPU (RTX-Klasse) ~ 1–2 min pro Ansicht, CPU (8 Kerne) ~ 15–25 min pro Ansicht
        // Explosion: 12 Bauteilgruppen je zweimal (im Verbund und freigestellt) – etwa so viel wie zwei bis drei Ansichten
        var w = views.Count + (explode ? 1.5 : 0);
        return new Plan([.. views], spp, w * (spp / 64.0) * 1.6, w * (spp / 64.0) * 20);
    }

    public string? Start(BlenderInfo blender, TwinVisual cfg, Plan plan)
    {
        lock (_lock)
        {
            if (Job is { Status: "running" }) return "Es läuft bereits ein Rendering.";
            if (!blender.Supported) return blender.Note ?? "Blender-Version wird nicht unterstützt.";
            if (!ScriptsAvailable) return "Die Renderskripte fehlen in der Installation.";
            if (_isGaming()) return "Während eines Spiels wird nicht gerendert. Bitte nach dem Spielen erneut starten.";
            if (TwinVisualRules.Validate(cfg) is { Count: > 0 } errs) return string.Join(" ", errs);
            var key = TwinVisualRules.Key(cfg, RendererVersion);
            Job = new JobState { Key = key };
            _cts = new CancellationTokenSource();
            var ct = _cts.Token;
            _ = Task.Run(() => Run(blender, cfg, plan, key, ct));
            return null;
        }
    }

    public void Cancel(string reason = "Abgebrochen")
    {
        lock (_lock)
        {
            if (Job is not { Status: "running" } j) return;
            j.Status = "cancelled"; j.Error = reason;
            _cts?.Cancel();
            try { _proc?.Kill(true); } catch { }
        }
    }

    private static readonly Regex Sample = new(@"Sample (\d+)/(\d+)", RegexOptions.Compiled);

    private async Task Run(BlenderInfo blender, TwinVisual cfg, Plan plan, string key, CancellationToken ct)
    {
        var job = Job!;
        var work = Path.Combine(_cacheDir, key + ".partial");
        var sw = Stopwatch.StartNew();
        try
        {
            if (Directory.Exists(work)) Directory.Delete(work, true);
            Directory.CreateDirectory(work);
            var cfgPath = Path.Combine(work, "config.json"); await File.WriteAllTextAsync(cfgPath, TwinVisualRules.ToRenderJson(cfg), ct);
            var steps = new List<(string label, string script, string[] args, double weight)>();
            // Nur für automatische Tests: ROK1N_TWIN_TESTSCALE (0..1) verkleinert Auflösung und Samples drastisch
            var ts = double.TryParse(Environment.GetEnvironmentVariable("ROK1N_TWIN_TESTSCALE"), NumberStyles.Float, CultureInfo.InvariantCulture, out var tsv) && tsv is > 0 and < 1 ? tsv : 1.0;
            string Wh(int w, int h) => $"--w {Math.Max(32, (int)(w * ts))} --h {Math.Max(18, (int)(h * ts))}";
            int Sp(int spp) => ts < 1 ? Math.Min(spp, 2) : spp;
            string Res(string v) => v switch { "editor" => Wh(1760, 968), "desk" => Wh(2400, 1108), _ => Wh(2200, 1210) };
            // Lüfterliste je Konfiguration ermitteln (info-Pass, ohne Rendern)
            var info = await RunBlender(blender, "case.py", ["info", "x", "--config", cfgPath], null, ct);
            var fansLine = info.FirstOrDefault(l => l.StartsWith("FANS ")) ?? "FANS []";
            await File.WriteAllTextAsync(Path.Combine(work, "fans.json"), fansLine[5..], ct);
            var lit = JsonDocument.Parse(fansLine[5..]).RootElement.EnumerateArray().Where(e => e.GetProperty("lit").GetBoolean()).Select(e => e.GetProperty("slot").GetInt32()).ToList();
            foreach (var v in plan.Views.Where(v => v != "desk"))
            {
                var dir = Path.Combine(work, "passes", v); Directory.CreateDirectory(dir);
                if (v == "explode")
                {
                    // Interaktive Explosion: jede Bauteilgruppe einzeln (im Verbund und freigestellt), Kabel als Kurven, danach Atlas
                    var xres = Wh(2800, 1750).Split(' '); var xinfo = Path.Combine(dir, "xinfo.json");
                    await RunBlender(blender, "case.py", ["xinfo", xinfo, .. xres, "--shot", "xplode", "--config", cfgPath], null, ct);
                    var groups = JsonDocument.Parse(await File.ReadAllTextAsync(xinfo, ct)).RootElement.GetProperty("groups").EnumerateArray().Select(e => e.GetProperty("g").GetString()!).ToList();
                    var xs = Sp(Math.Max(16, plan.Spp / 2)).ToString(CultureInfo.InvariantCulture);
                    foreach (var g in groups)
                    {
                        steps.Add(($"Explosion: {g} im Verbund", "case.py", [$"x:{g}", Path.Combine(dir, $"x_{g}"), .. xres, "--shot", "xplode", "--spp", xs, "--config", cfgPath, "--device", "AUTO"], 1.0));
                        steps.Add(($"Explosion: {g} freigestellt", "case.py", [$"xi:{g}", Path.Combine(dir, $"xi_{g}.exr"), .. xres, "--shot", "xplode", "--spp", xs, "--config", cfgPath, "--device", "AUTO"], 0.6));
                    }
                    steps.Add(("Explosion: Packen", "pack_x.py", [dir, Path.Combine(work, v)], 0.5));
                    continue;
                }
                var shot = v == "editor" ? "editor" : "cinematic";
                string[] A(string pass, string file, int spp) => [pass, Path.Combine(dir, file), .. Res(v).Split(' '), "--shot", shot, "--spp", Sp(spp).ToString(CultureInfo.InvariantCulture), "--config", cfgPath, "--device", "AUTO"];
                steps.Add(($"{Label(v)}: Licht-IDs", "case.py", A("id", "id.png", 1), 0.3));
                steps.Add(($"{Label(v)}: Bauteile", "case.py", A("part", "part.png", 1), 0.3));
                steps.Add(($"{Label(v)}: Grundbild", "case.py", A("base", "base.exr", plan.Spp), 3));
                foreach (var (k, n) in Looks) steps.Add(($"{Label(v)}: Lichtset {n}", "case.py", A($"base_{k}", $"base_{k}.exr", plan.Spp), 3));
                steps.Add(($"{Label(v)}: ohne Seitenwand", "case.py", A("open", "open.exr", plan.Spp), 3));
                foreach (var (k, n) in Looks) steps.Add(($"{Label(v)}: ohne Seitenwand, {n}", "case.py", A($"open_{k}", $"open_{k}.exr", plan.Spp), 3));
                foreach (var f in lit) steps.Add(($"{Label(v)}: Lüfterlicht {f}", "case.py", A($"f{f}", $"f{f}.exr", Math.Max(16, plan.Spp / 2)), 1.2));
                steps.Add(($"{Label(v)}: Packen", "pack_twin.py", [dir, Path.Combine(work, v), "case"], 0.5));
            }
            if (plan.Views.Contains("desk"))
            {
                var dir = Path.Combine(work, "passes", "desk"); Directory.CreateDirectory(dir);
                var blend = Path.Combine(work, "case.blend");
                steps.Add(("Gesamtansicht: Gehäusemodell", "case.py", ["preview", Path.Combine(work, "x.png"), "--w", "64", "--h", "64", "--blend", blend, "--config", cfgPath], 0.3));
                string[] D(string pass, string file, int spp) => [pass, Path.Combine(dir, file), .. Res("desk").Split(' '), "--shot", "cinematic", "--spp", Sp(spp).ToString(CultureInfo.InvariantCulture), "--device", "AUTO", "--caseblend", blend];
                steps.Add(("Gesamtansicht: Licht-IDs", "desk2.py", D("id", "id.png", 1), 0.3));
                steps.Add(("Gesamtansicht: Bildschirm-UV", "desk2.py", D("uv", "uv.png", 1), 0.3));
                steps.Add(("Gesamtansicht: Grundbild", "desk2.py", D("base", "base.exr", plan.Spp), 3));
                foreach (var (k, n) in Looks) steps.Add(($"Gesamtansicht: Lichtset {n}", "desk2.py", D($"base_{k}", $"base_{k}.exr", plan.Spp), 3));
                foreach (var p in new[] { "kb", "mz0", "mz1", "mz2" }.Concat(lit.Select(f => $"f{f}")))
                    steps.Add(($"Gesamtansicht: Licht {p}", "desk2.py", D(p, $"{p}.exr", Math.Max(16, plan.Spp / 2)), 1.2));
                steps.Add(("Gesamtansicht: Packen", "pack_twin.py", [dir, Path.Combine(work, "desk"), "desk"], 0.5));
            }
            // Echtzeit-3D: dasselbe Modell als glTF (mit vorberechnetem Innenlicht) und Studio-Umgebung – für jede eigene Konfiguration
            var rtDir = Path.Combine(work, "rt"); Directory.CreateDirectory(rtDir);
            steps.Add(("3D-Modell", "case.py", ["gltf", Path.Combine(rtDir, "case.glb"), .. Wh(2200, 1210).Split(' '), "--shot", "cinematic", "--config", cfgPath, "--device", "AUTO"], 1.5));
            steps.Add(("3D-Umgebung", "case.py", ["hdri", Path.Combine(rtDir, "studio.hdr"), "--w", "1024", "--h", "512", "--config", cfgPath, "--device", "AUTO"], 0.2));
            var pcb = Path.Combine(_scriptsDir, "tex", "pcb.png"); if (File.Exists(pcb)) File.Copy(pcb, Path.Combine(rtDir, "pcb.png"), true);
            foreach (var v in plan.Views.Where(v => v != "desk"))
                File.Copy(Path.Combine(work, "fans.json"), Path.Combine(work, "passes", v, "fans.json"), true);
            var total = steps.Sum(s => s.weight); var done = 0.0;
            job.StepCount = steps.Count;
            for (var i = 0; i < steps.Count; i++)
            {
                ct.ThrowIfCancellationRequested();
                if (_isGaming()) { Cancel("Spiel gestartet – Rendering abgebrochen, bisheriges Modell bleibt aktiv."); ct.ThrowIfCancellationRequested(); }
                var (label, script, args, weight) = steps[i];
                job.Step = label; job.StepIndex = i + 1;
                var d0 = done;
                await RunBlender(blender, script, args, frac =>
                {
                    job.Progress = Math.Min(0.999, (d0 + weight * frac) / total);
                    var el = sw.Elapsed.TotalSeconds; job.EtaSeconds = job.Progress > 0.02 ? el / job.Progress - el : null;
                }, ct);
                done += weight; job.Progress = done / total;
            }
            foreach (var v in plan.Views)
                if (!File.Exists(Path.Combine(work, v, "manifest.json"))) throw new InvalidOperationException($"Ansicht „{Label(v)}“ wurde nicht vollständig erzeugt.");
            Directory.Delete(Path.Combine(work, "passes"), true);
            foreach (var f in new[] { "x.png", "case.blend", "case.blend1" }) { var p = Path.Combine(work, f); if (File.Exists(p)) File.Delete(p); }
            var entry = new CacheEntry(key, DateTime.UtcNow, job.Device ?? "?", Math.Round(sw.Elapsed.TotalSeconds), plan.Views, TwinVisualRules.Clone(cfg));
            await File.WriteAllTextAsync(Path.Combine(work, "meta.json"), JsonSerializer.Serialize(entry), CancellationToken.None);
            var final = Path.Combine(_cacheDir, key);
            if (Directory.Exists(final)) Directory.Delete(final, true);
            Directory.Move(work, final);
            job.Status = "done"; job.Progress = 1; job.EtaSeconds = 0;
            Util.Log.Info($"Zwilling lokal gerendert: {key} ({sw.Elapsed.TotalMinutes:0.0} min, {job.Device})");
            Completed?.Invoke(key);
        }
        catch (Exception ex)
        {
            if (job.Status == "running") { job.Status = ct.IsCancellationRequested ? "cancelled" : "failed"; job.Error ??= ex is OperationCanceledException ? "Abgebrochen" : ex.Message; }
            Util.Log.Warn($"Zwilling-Rendering {job.Status}: {job.Error}");
            try { if (Directory.Exists(work)) Directory.Delete(work, true); } catch { }
        }
        finally { lock (_lock) { _proc = null; } }
    }

    private static string Label(string v) => v switch { "cinematic" => "Cinematic", "editor" => "Innenansicht", "explode" => "Explosion", "desk" => "Gesamtansicht", _ => v };

    private async Task<List<string>> RunBlender(BlenderInfo b, string script, string[] args, Action<double>? progress, CancellationToken ct)
    {
        var psi = new ProcessStartInfo(b.Path) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = _scriptsDir };
        // Blender nimmt den Skriptordner nicht in sys.path auf und ignoriert PYTHONPATH → vorab per --python-expr ergänzen
        foreach (var a in new[] { "-b", "--factory-startup", "--python-exit-code", "1", "--python-expr", $"import sys; sys.path.insert(0, r'{_scriptsDir}')", "--python", Path.Combine(_scriptsDir, script), "--" }.Concat(args)) psi.ArgumentList.Add(a);
        psi.Environment["PYTHONDONTWRITEBYTECODE"] = "1";
        var lines = new List<string>();
        using var p = new Process { StartInfo = psi };
        lock (_lock) { _proc = p; }
        p.Start();
        try { p.PriorityClass = ProcessPriorityClass.BelowNormal; } catch { }      // RØK1N und Spiele bleiben flüssig
        var job = Job!;
        async Task Pump(StreamReader r)
        {
            while (await r.ReadLineAsync(ct) is { } line)
            {
                lock (lines) { lines.Add(line); if (lines.Count > 400) lines.RemoveAt(0); }
                if (line.StartsWith("DEVICE ")) job.Device = line[7..].Trim();
                if (Sample.Match(line) is { Success: true } m && progress is not null && int.TryParse(m.Groups[2].Value, out var n) && n > 0)
                    progress(double.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture) / n);
                if (line.Contains("Error", StringComparison.Ordinal) || line.StartsWith("Traceback")) lock (job.Log) { job.Log.Add(line); if (job.Log.Count > 40) job.Log.RemoveAt(0); }
            }
        }
        await Task.WhenAll(Pump(p.StandardOutput), Pump(p.StandardError), p.WaitForExitAsync(ct));
        if (p.ExitCode != 0)
            throw new InvalidOperationException($"Blender meldet einen Fehler ({script}, Code {p.ExitCode}): " + string.Join(" | ", lines.Where(l => l.Contains("Error") || l.StartsWith("  File")).TakeLast(3)));
        return lines;
    }
}
