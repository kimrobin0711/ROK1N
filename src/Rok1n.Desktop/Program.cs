namespace Rok1n.Desktop;

internal static class Program
{
    private static Mutex? _mutex;
    private const string MutexName = @"Local\ROK1N.SystemControl.SingleInstance";
    private const string ShowEventName = @"Local\ROK1N.SystemControl.Show";
    /// <summary>Setup/Deinstallation bitten RØK1N hierüber um ein sauberes Beenden (Lüfter zurück an das BIOS, Historie schreiben).</summary>
    public const string ExitEventName = @"Local\ROK1N.SystemControl.Exit";

    [STAThread]
    private static void Main(string[] args)
    {
        if (Array.IndexOf(args, "--admin-autostart") is var ai and >= 0 && ai + 1 < args.Length)
        {
            Environment.ExitCode = DesktopSettings.DoAdminAutostart(args[ai + 1], Environment.ProcessPath!) is null ? 0 : 1;
            return;
        }
        if (args.Contains("--fan-watchdog-launch")) { FanWatchdog.Launch(args); return; }
        if (args.Contains("--fan-watchdog")) { FanWatchdog.Run(args); return; }
        if (args.Contains("--uninstall"))
        {
            Application.EnableVisualStyles();
            Uninstall.Run();
            return;
        }
        // Einzelinstanz: zweiter Start holt das vorhandene Fenster nach vorn.
        _mutex = new Mutex(true, MutexName, out var created);
        if (!created)
        {
            // Läuft eine ANDERE Version (anderer Ordner), wäre ein Update sonst wirkungslos → Wechsel anbieten.
            using var other = Upgrade.OtherVersion();
            if (other is not null)
            {
                var path = "";
                try { path = other.MainModule?.FileName ?? ""; } catch { }
                var answer = MessageBox.Show($"Eine andere RØK1N-Version läuft noch:\n{path}\n\nSoll sie beendet und diese Version gestartet werden?",
                    "RØK1N – Versionswechsel", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                if (answer != DialogResult.Yes || !Upgrade.StopOther(other)) return;
                _mutex.Dispose();
                _mutex = new Mutex(true, MutexName, out created);
                if (!created && !_mutex.WaitOne(5000)) return;
            }
            else
            {
                try { using var ev = EventWaitHandle.OpenExisting(ShowEventName); ev.Set(); } catch { }
                return;
            }
        }

        // Portabler Modus: Datei "portable.flag" neben der EXE oder --portable → Daten im App-Ordner.
        var portable = args.Contains("--portable") || File.Exists(Path.Combine(AppContext.BaseDirectory, "portable.flag"));
        var dataDir = portable ? Path.Combine(AppContext.BaseDirectory, "data")
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ROK1N");
        // Frühere Namen (NEXUS, RØB1N): vorhandene Einstellungen und Historie übernehmen.
        foreach (var legacy in new[] { "ROB1N", "NEXUS" })
        {
            var legacyDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), legacy);
            if (!portable && !Directory.Exists(dataDir) && Directory.Exists(legacyDir))
                try { Directory.Move(legacyDir, dataDir); } catch { /* alte Version läuft noch → frischer Start */ }
        }
        string? imported = null, importedPm = null;
        if (portable)
        {
            try { imported = Rok1n.Core.Util.PortableUpgrade.ImportData(AppContext.BaseDirectory, dataDir); } catch (Exception ex) { Log(Path.GetTempPath(), ex); }
            try { importedPm = Rok1n.Core.Util.PortableUpgrade.ImportPresentMon(AppContext.BaseDirectory); } catch { }
        }
        Directory.CreateDirectory(dataDir);
        DesktopSettings.MigrateLegacyAutostart();
        DesktopSettings.RepairAutostartPath();

        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.SetColorMode(SystemColorMode.Dark);
        SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
        Application.ThreadException += (_, e) => Log(dataDir, e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log(dataDir, e.ExceptionObject as Exception);

        Rok1n.Core.Util.Log.Configure(dataDir);
        if (imported is not null) Rok1n.Core.Util.Log.Info($"Daten der Vorversion übernommen aus {imported} (Original unverändert)");
        if (importedPm is not null) Rok1n.Core.Util.Log.Info($"PresentMon übernommen aus {importedPm}");
        var app = new DesktopApp(dataDir, portable, startHidden: args.Contains("--autostart") || args.Contains("--minimized"), devTools: args.Contains("--devtools"));

        var showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEventName);
        var ui = SynchronizationContext.Current!;
        ThreadPool.RegisterWaitForSingleObject(showEvent, (_, _) => ui.Post(_ => app.ShowMain(), null), null, -1, false);
        var exitEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ExitEventName);
        ThreadPool.RegisterWaitForSingleObject(exitEvent, (_, _) => ui.Post(_ => app.ExitApp(), null), null, -1, true);

        Application.Run(app);
        _mutex.ReleaseMutex();
    }

    public static void ReleaseSingleInstance() { try { _mutex?.ReleaseMutex(); _mutex?.Dispose(); _mutex = null; } catch { } }
    public static void ReacquireSingleInstance() { _mutex = new Mutex(true, MutexName, out _); }

    private static void Log(string dir, Exception? ex)
    {
        try { File.AppendAllText(Path.Combine(dir, "error.log"), $"{DateTime.Now:O} {ex}\n\n"); } catch { }
        Rok1n.Core.Util.Log.Error("Unbehandelter Fehler in der Desktop-App", ex);
    }
}
