using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32;
using Rok1n.Core.Setup;

namespace Rok1n.Setup;

/// <summary>Was installiert werden soll – Ergebnis der Optionsseite.</summary>
internal sealed class InstallOptions
{
    public string InstallDir { get; set; } = Installer.DefaultDir;
    public bool DesktopShortcut { get; set; } = true;
    public bool StartMenu { get; set; } = true;
    public bool Autostart { get; set; }
    public bool PawnIo { get; set; } = true;
    public bool PerfGroup { get; set; } = true;
    public bool Firewall { get; set; }
    public bool SensorPanel { get; set; }
    /// <summary>OpenRGB für AMBIENT STUDIO herunterladen und installieren.</summary>
    public bool OpenRgb { get; set; }
    /// <summary>Autostart mit Adminrechten (Aufgabenplanung) statt normalem Autostart.</summary>
    public bool AdminAutostart { get; set; }
}

/// <summary>Ein Ergebnis für die Abschlussseite.</summary>
internal sealed record StepResult(string Text, bool Ok, string? Hint = null);

/// <summary>Daten für den einmaligen Schritt mit Administratorrechten (wird als Base64-JSON übergeben).</summary>
internal sealed class AdminRequest
{
    public string? UserSid { get; set; }
    public string? PawnIoSetup { get; set; }
    public string? FirewallExe { get; set; }
    /// <summary>RØK1N läuft mit Adminrechten: im erhöhten Schritt beenden (App, Agent, Wächter, PresentMon aus diesem Ordner).</summary>
    public string? StopDir { get; set; }
    public string? OpenRgbMsi { get; set; }
    public string? AdminAutostartExe { get; set; }
    public string? AdminAutostartUser { get; set; }
    public bool AdminAutostartDelete { get; set; }
}

/// <summary>
/// Die eigentliche Installation: ins Benutzerprofil, ohne Adminrechte. Nur Treiber, Gruppe und Firewall-Regel
/// laufen gesammelt in EINEM erhöhten Schritt (eine UAC-Abfrage). Benutzerdaten (Ordner data) bleiben unberührt.
/// </summary>
internal static class Installer
{
    public const string AppName = "RØK1N";
    public const string FirewallRule = "RØK1N (Heimnetz)";
    public const string PawnIoUrl = "https://github.com/namazso/PawnIO.Setup/releases/latest/download/PawnIO_setup.exe";
    /// <summary>OpenRGB (GPL-2.0, openrgb.org) – feste Version, damit RØK1N nur eine geprüfte Protokollversion erwartet.</summary>
    public const string OpenRgbVersion = "1.1";
    public const string OpenRgbUrl = "https://codeberg.org/OpenRGB/OpenRGB/releases/download/release_1.1/OpenRGB_1.1_Windows_64_8e16de2.msi";
    private const string PerfLogUsersSid = "S-1-5-32-559";
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\ROK1N";
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    public static string DefaultDir => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "ROK1N");
    public static string Version => Assembly.GetExecutingAssembly().GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "";

    public static string? InstalledVersion(string dir)
    {
        var exe = Path.Combine(dir, "ROK1N.exe");
        if (!File.Exists(exe)) return null;
        try { var v = FileVersionInfo.GetVersionInfo(exe); return $"{v.FileMajorPart}.{v.FileMinorPart}.{v.FileBuildPart}"; } catch { return "?"; }
    }
    /// <summary>Pfad zu einer vorhandenen OpenRGB-Installation (oder null).</summary>
    public static string? OpenRgbExe()
    {
        foreach (var root in new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86) })
        {
            var p = Path.Combine(root, "OpenRGB", "OpenRGB.exe");
            if (File.Exists(p)) return p;
        }
        try
        {
            foreach (var hive in new[] { Registry.LocalMachine, Registry.CurrentUser })
            {
                using var k = hive.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall");
                if (k is null) continue;
                foreach (var n in k.GetSubKeyNames())
                {
                    using var sk = k.OpenSubKey(n);
                    if (sk?.GetValue("DisplayName") is string dn && dn.StartsWith("OpenRGB", StringComparison.OrdinalIgnoreCase)
                        && sk.GetValue("InstallLocation") is string loc && File.Exists(Path.Combine(loc, "OpenRGB.exe"))) return Path.Combine(loc, "OpenRGB.exe");
                }
            }
        }
        catch { }
        return null;
    }

    public static bool PawnIoInstalled() { try { using var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\PawnIO"); return k is not null; } catch { return false; } }
    public static bool InPerfGroup() { using var id = WindowsIdentity.GetCurrent(); return id.Groups?.Any(g => g.Value == PerfLogUsersSid) == true; }
    public static bool AutostartOn() { using var k = Registry.CurrentUser.OpenSubKey(RunKey); return k?.GetValue("ROK1N") is string; }
    public static bool IsElevated() { using var id = WindowsIdentity.GetCurrent(); return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator); }
    public static bool HasPortraitScreen() => Screen.AllScreens.Any(s => s.Bounds.Height > s.Bounds.Width);
    public static Stream? Payload() => Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip");

    public static async Task<List<StepResult>> RunAsync(InstallOptions o, Action<string> status, Action<double> progress)
    {
        var results = new List<StepResult>();
        var dir = Path.GetFullPath(o.InstallDir);
        var exe = Path.Combine(dir, "ROK1N.exe");

        status("RØK1N wird beendet, falls es läuft …"); progress(0.02);
        await Task.Run(() => StopRunning(dir));
        if (Blocking(dir).Count > 0)
            await StopElevatedAsync(dir, status);

        status("Programmdateien werden kopiert …");
        for (int attempt = 1; ; attempt++)
        {
            try
            {
                await using var payload = Payload() ?? throw new InvalidOperationException("Das Setup enthält kein Programmpaket.");
                var prog = new Progress<(long done, long total)>(p => progress(0.05 + 0.65 * p.done / Math.Max(1, p.total)));
                var (n, same) = await Task.Run(() => InstallPayload.Extract(payload, dir, prog));
                results.Add(new($"Programm installiert ({n} Dateien erneuert, {same} unverändert)", true, dir));
                break;
            }
            catch (InstallPayload.LockedFileException ex) when (attempt == 1)
            {
                // Eine Datei ist noch von einem Prozess mit Adminrechten belegt (z. B. PresentMon) → erhöht beenden, noch einmal
                status($"{ex.File} ist noch belegt …");
                await StopElevatedAsync(dir, status);
            }
            catch (InstallPayload.LockedFileException ex)
            {
                throw new InvalidOperationException($"„{ex.File}“ ist noch von einem laufenden Programm belegt. Bitte Windows neu starten und das Setup erneut ausführen.");
            }
        }

        status("Verknüpfungen werden angelegt …"); progress(0.72);
        if (o.StartMenu) results.Add(Try("Startmenü-Eintrag", () => Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "RØK1N.lnk"), exe, dir)));
        if (o.DesktopShortcut) results.Add(Try("Desktop-Verknüpfung", () => Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "RØK1N.lnk"), exe, dir)));
        results.Add(Try(o.Autostart && !o.AdminAutostart ? "Start mit Windows eingeschaltet" : o.AdminAutostart ? "Normaler Autostart ersetzt" : "Start mit Windows aus", () => SetAutostart(o.Autostart && !o.AdminAutostart, exe)));
        results.Add(Try("In „Apps & Features“ eingetragen", () => RegisterUninstall(dir, exe)));
        if (o.SensorPanel)
            results.Add(Try("Sensor-Panel auf dem Hochkant-Monitor", () => InstallPayload.MergeDesktopSettings(Path.Combine(dir, "data"), new Dictionary<string, JsonNode?> { ["PanelVisible"] = true, ["PanelScreen"] = -1 })));

        // Schritte mit Adminrechten gesammelt
        var req = new AdminRequest();
        if (o.PerfGroup && !InPerfGroup()) { using var id = WindowsIdentity.GetCurrent(); req.UserSid = id.User?.Value; }
        if (o.Firewall) req.FirewallExe = exe;
        if (o.Autostart && o.AdminAutostart) { req.AdminAutostartExe = exe; req.AdminAutostartUser = WindowsIdentity.GetCurrent().Name; }
        else if (Rok1n.Core.Setup.AdminAutostart.Exists()) req.AdminAutostartDelete = true;
        if (o.PawnIo && !PawnIoInstalled())
        {
            status("PawnIO-Treiber wird heruntergeladen …"); progress(0.76);
            try { req.PawnIoSetup = await DownloadAsync(PawnIoUrl, Path.Combine(Path.GetTempPath(), "ROK1N-PawnIO_setup.exe"), p => progress(0.76 + 0.12 * p)); }
            catch (Exception ex) { results.Add(new("PawnIO-Treiber", false, "Download fehlgeschlagen: " + ex.Message + " – später unter pawnio.eu installieren.")); }
        }
        if (o.OpenRgb && OpenRgbExe() is null)
        {
            status($"OpenRGB {OpenRgbVersion} wird heruntergeladen …"); progress(0.82);
            try
            {
                var msi = await DownloadAsync(OpenRgbUrl, Path.Combine(Path.GetTempPath(), $"ROK1N-OpenRGB_{OpenRgbVersion}.msi"), p => progress(0.82 + 0.07 * p));
                // Plausibilität: Windows-Installer-Paket (OLE-Verbunddatei), nicht etwa eine Fehlerseite
                var head = new byte[8];
                await using (var f = File.OpenRead(msi)) { _ = await f.ReadAsync(head); }
                if (!head.AsSpan().SequenceEqual(new byte[] { 0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1 }) || new FileInfo(msi).Length < 2_000_000)
                    throw new InvalidDataException("Die geladene Datei ist kein gültiges Installationspaket");
                req.OpenRgbMsi = msi;
            }
            catch (Exception ex) { results.Add(new("OpenRGB", false, "Download fehlgeschlagen: " + ex.Message + " – später von openrgb.org installieren.")); }
        }
        if (req.UserSid is not null || req.FirewallExe is not null || req.PawnIoSetup is not null || req.OpenRgbMsi is not null || req.AdminAutostartExe is not null || req.AdminAutostartDelete)
        {
            status("Windows fragt jetzt nach Administratorrechten …"); progress(0.9);
            results.AddRange(await Task.Run(() => RunAdmin(req)));
        }
        if (req.PawnIoSetup is not null) try { File.Delete(req.PawnIoSetup); } catch { }
        if (req.OpenRgbMsi is not null) try { File.Delete(req.OpenRgbMsi); } catch { }

        progress(1); status("Fertig.");
        return results;
    }

    private static StepResult Try(string text, Action a)
    {
        try { a(); return new(text, true); }
        catch (Exception ex) { return new(text, false, ex.Message); }
    }

    /// <summary>Prozesse, die Dateien im Installationsordner belegen können. Bei erhöhten Prozessen ist der Pfad nicht lesbar – dann zählt der Name.</summary>
    internal static List<string> Blocking(string dir)
    {
        var list = new List<string>();
        foreach (var name in new[] { "ROK1N", "ROK1N.Agent", "PresentMon" })
            foreach (var p in Process.GetProcessesByName(name))
                using (p)
                {
                    if (p.Id == Environment.ProcessId) continue;
                    string? path = null;
                    try { path = p.MainModule?.FileName; } catch { }
                    if (name == "PresentMon" && path is not null && !path.StartsWith(dir, StringComparison.OrdinalIgnoreCase)) continue;
                    list.Add(name);
                }
        return list;
    }

    private static async Task StopElevatedAsync(string dir, Action<string> status)
    {
        status("RØK1N läuft mit Administratorrechten – Windows fragt nach Bestätigung, um es zu beenden …");
        var r = await Task.Run(() => RunAdmin(new AdminRequest { StopDir = dir }));
        if (Blocking(dir).Count > 0)
            throw new InvalidOperationException("RØK1N läuft noch mit Administratorrechten und konnte nicht beendet werden" +
                (r.FirstOrDefault(x => !x.Ok)?.Hint is { } h ? $" ({h})" : "") + ". Bitte über das Symbol im Infobereich → Beenden schließen und das Setup erneut starten.");
    }

    /// <summary>Laufende App und Agent beenden, damit ihre Dateien ersetzt werden können.</summary>
    internal static void StopRunning(string dir)
    {
        // Erst um sauberes Beenden bitten: RØK1N gibt dabei gesteuerte Lüfter an das BIOS zurück, der Wächter beendet sich danach selbst
        try { using var ev = EventWaitHandle.OpenExisting(@"Local\ROK1N.SystemControl.Exit"); ev.Set(); } catch { }
        for (int i = 0; i < 40 && Process.GetProcessesByName("ROK1N").Length > 0; i++) Thread.Sleep(250);
        foreach (var name in new[] { "ROK1N", "ROK1N.Agent" })
            foreach (var p in Process.GetProcessesByName(name))
                using (p)
                {
                    try { p.CloseMainWindow(); if (!p.WaitForExit(3000)) { p.Kill(); p.WaitForExit(5000); } } catch { }
                }
        // PresentMon aus unserem tools-Ordner (läuft nach einem harten Beenden von RØK1N evtl. weiter)
        foreach (var p in Process.GetProcessesByName("PresentMon"))
            using (p)
            {
                try { if (p.MainModule?.FileName?.StartsWith(dir, StringComparison.OrdinalIgnoreCase) == true) { p.Kill(); p.WaitForExit(3000); } } catch { }
            }
    }

    private static void Shortcut(string lnk, string target, string workDir)
    {
        var t = Type.GetTypeFromProgID("WScript.Shell") ?? throw new InvalidOperationException("WScript.Shell nicht verfügbar");
        dynamic shell = Activator.CreateInstance(t)!;
        try
        {
            dynamic s = shell.CreateShortcut(lnk);
            s.TargetPath = target; s.WorkingDirectory = workDir; s.IconLocation = target + ",0"; s.Description = "RØK1N – System Control";
            s.Save();
            Marshal.FinalReleaseComObject(s);
        }
        finally { Marshal.FinalReleaseComObject(shell); }
    }

    private static void SetAutostart(bool on, string exe)
    {
        using var k = Registry.CurrentUser.OpenSubKey(RunKey, true) ?? Registry.CurrentUser.CreateSubKey(RunKey);
        if (on) k.SetValue("ROK1N", $"\"{exe}\" --autostart"); else k.DeleteValue("ROK1N", false);
    }

    private static void RegisterUninstall(string dir, string exe)
    {
        using var k = Registry.CurrentUser.CreateSubKey(UninstallKey);
        k.SetValue("DisplayName", AppName);
        k.SetValue("DisplayVersion", Version);
        k.SetValue("Publisher", AppName);
        k.SetValue("DisplayIcon", exe + ",0");
        k.SetValue("InstallLocation", dir);
        k.SetValue("UninstallString", $"\"{exe}\" --uninstall");
        k.SetValue("NoModify", 1, RegistryValueKind.DWord);
        k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        try { k.SetValue("EstimatedSize", (int)(Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories).Sum(f => new FileInfo(f).Length) / 1024), RegistryValueKind.DWord); } catch { }
    }

    private static async Task<string> DownloadAsync(string url, string target, Action<double> progress)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(3) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("ROK1N-Setup");
        using var resp = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead);
        resp.EnsureSuccessStatusCode();
        var total = resp.Content.Headers.ContentLength ?? 0;
        await using var src = await resp.Content.ReadAsStreamAsync();
        await using var dst = File.Create(target);
        var buf = new byte[81920]; long done = 0; int r;
        while ((r = await src.ReadAsync(buf)) > 0) { await dst.WriteAsync(buf.AsMemory(0, r)); done += r; if (total > 0) progress((double)done / total); }
        if (done < 100_000) throw new InvalidDataException("Datei unvollständig");
        return target;
    }

    /// <summary>Startet dieses Setup einmal mit Adminrechten für alle gesammelten Schritte und liest die Ergebnisse.</summary>
    private static List<StepResult> RunAdmin(AdminRequest req)
    {
        var resultFile = Path.Combine(Path.GetTempPath(), $"ROK1N-setup-{Guid.NewGuid():N}.txt");
        var b64 = Convert.ToBase64String(JsonSerializer.SerializeToUtf8Bytes(req));
        try
        {
            if (IsElevated()) AdminTasks.Run(resultFile, req);
            else
            {
                using var p = Process.Start(new ProcessStartInfo(Environment.ProcessPath!, $"--admin \"{resultFile}\" {b64}") { UseShellExecute = true, Verb = "runas" });
                p?.WaitForExit();
            }
            return File.Exists(resultFile) ? AdminTasks.ReadResults(resultFile) : [new("Schritte mit Administratorrechten", false, "Keine Rückmeldung erhalten.")];
        }
        catch (System.ComponentModel.Win32Exception ex) when (ex.NativeErrorCode == 1223)
        {
            return [new("Schritte mit Administratorrechten übersprungen", false, "Die Windows-Abfrage wurde abgelehnt. Treiber, FPS-Freigabe und Firewall lassen sich später in RØK1N unter Optionen einrichten.")];
        }
        finally { try { File.Delete(resultFile); } catch { } }
    }

    public static AdminRequest? DecodeRequest(string b64)
    {
        try { return JsonSerializer.Deserialize<AdminRequest>(Convert.FromBase64String(b64)); } catch { return null; }
    }
}

/// <summary>Läuft im erhöhten Setup-Prozess: Treiber, Gruppe „Leistungsprotokollbenutzer“, Firewall-Regel.</summary>
internal static class AdminTasks
{
    public static void Run(string resultFile, AdminRequest req)
    {
        var lines = new List<string>();
        void Add(string text, bool ok, string? hint = null) => lines.Add($"{(ok ? 1 : 0)}\t{text}\t{hint}");

        if (req.StopDir is not null)
        {
            // Erhöht: sauber beenden lassen (Lüfter zurück an das BIOS), dann hart
            Installer.StopRunning(req.StopDir);
            foreach (var p in Process.GetProcessesByName("PresentMon")) using (p) { try { p.Kill(); p.WaitForExit(3000); } catch { } }
            var left = Installer.Blocking(req.StopDir);
            Add("Laufendes RØK1N beendet", left.Count == 0, left.Count == 0 ? null : "Noch aktiv: " + string.Join(", ", left.Distinct()));
        }

        if (req.UserSid is not null)
        {
            try
            {
                var group = new SecurityIdentifier("S-1-5-32-559").Translate(typeof(NTAccount)).Value.Split('\\').Last();
                var user = new SecurityIdentifier(req.UserSid).Translate(typeof(NTAccount)).Value;
                var code = Exec("net", $"localgroup \"{group}\" \"{user}\" /add", 15000, out var output);
                // Systemfehler 1378 = Konto ist bereits Mitglied
                var ok = code == 0 || output.Contains("1378");
                Add("FPS-Messung freigeschaltet", ok, ok ? "Wirkt nach dem nächsten Abmelden und Anmelden." : $"net localgroup meldete Code {code}");
            }
            catch (Exception ex) { Add("FPS-Messung freigeschaltet", false, ex.Message); }
        }
        if (req.AdminAutostartDelete) Add("Start mit Adminrechten entfernt", Rok1n.Core.Setup.AdminAutostart.Delete());
        if (req.AdminAutostartExe is not null && req.AdminAutostartUser is not null)
        {
            var (ok, err) = Rok1n.Core.Setup.AdminAutostart.Create(req.AdminAutostartExe, req.AdminAutostartUser);
            Add("Start mit Windows mit Adminrechten (ohne Nachfrage)", ok, ok ? "Über die Windows-Aufgabenplanung – Lüftersteuerung und RGB sind damit nach jedem Start verfügbar." : err);
        }
        if (req.OpenRgbMsi is not null && File.Exists(req.OpenRgbMsi))
        {
            // Stille Standardinstallation; RØK1N startet OpenRGB später selbst mit SDK-Server nur auf 127.0.0.1
            var code = Exec("msiexec.exe", $"/i \"{req.OpenRgbMsi}\" /qn /norestart", 300000);
            Add($"OpenRGB {Installer.OpenRgbVersion} installiert", code is 0 or 3010,
                code is 0 or 3010 ? "RØK1N startet OpenRGB bei Bedarf automatisch (Ambient Studio)." : code == 1618 ? "Eine andere Installation lief gerade – später erneut versuchen." : $"Windows Installer meldete Code {code}");
        }
        if (req.PawnIoSetup is not null && File.Exists(req.PawnIoSetup))
        {
            var code = Exec(req.PawnIoSetup, "-install -silent", 180000);
            Add("PawnIO-Treiber installiert", code is 0 or 3010, code is 0 or 3010 ? (code == 3010 ? "Wirkt nach einem Neustart." : null) : $"Installer meldete Code {code}");
        }
        if (req.FirewallExe is not null)
        {
            Exec("netsh", $"advfirewall firewall delete rule name=\"{Installer.FirewallRule}\"", 8000);
            var code = Exec("netsh", $"advfirewall firewall add rule name=\"{Installer.FirewallRule}\" dir=in action=allow program=\"{req.FirewallExe}\" profile=private enable=yes", 8000);
            Add("Firewall-Regel für das Heimnetz", code == 0, code == 0 ? "Nur private Netzwerke. Der Zugriff bleibt aus, bis du ihn in RØK1N einschaltest." : $"netsh meldete Code {code}");
        }
        File.WriteAllLines(resultFile, lines, Encoding.UTF8);
    }

    public static List<StepResult> ReadResults(string file) =>
        File.ReadAllLines(file, Encoding.UTF8).Select(l => l.Split('\t')).Where(p => p.Length >= 2)
            .Select(p => new StepResult(p[1], p[0] == "1", p.Length > 2 && p[2].Length > 0 ? p[2] : null)).ToList();

    private static int Exec(string file, string args, int timeoutMs) => Exec(file, args, timeoutMs, out _);
    private static int Exec(string file, string args, int timeoutMs, out string output)
    {
        output = "";
        try
        {
            using var p = Process.Start(new ProcessStartInfo(file, args) { CreateNoWindow = true, UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true });
            if (p is null) return -1;
            var o = p.StandardOutput.ReadToEndAsync(); var e = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(timeoutMs)) { try { p.Kill(); } catch { } return -2; }
            output = o.Result + e.Result;
            return p.ExitCode;
        }
        catch { return -1; }
    }
}
