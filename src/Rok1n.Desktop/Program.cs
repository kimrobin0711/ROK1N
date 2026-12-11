namespace Rok1n.Desktop;

internal static class Program
{
    private static Mutex? _mutex;
    private const string MutexName = @"Local\ROK1N.SystemControl.SingleInstance";
    private const string ShowEventName = @"Local\ROK1N.SystemControl.Show";

    [STAThread]
    private static void Main(string[] args)
    {
        // Einzelinstanz: zweiter Start holt das vorhandene Fenster nach vorn.
        _mutex = new Mutex(true, MutexName, out var created);
        if (!created)
        {
            try { using var ev = EventWaitHandle.OpenExisting(ShowEventName); ev.Set(); } catch { }
            return;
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
        Directory.CreateDirectory(dataDir);
        DesktopSettings.MigrateLegacyAutostart();

        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.SetColorMode(SystemColorMode.Dark);
        SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
        Application.ThreadException += (_, e) => Log(dataDir, e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log(dataDir, e.ExceptionObject as Exception);

        var app = new DesktopApp(dataDir, portable, startHidden: args.Contains("--autostart") || args.Contains("--minimized"), devTools: args.Contains("--devtools"));

        var showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEventName);
        var ui = SynchronizationContext.Current!;
        ThreadPool.RegisterWaitForSingleObject(showEvent, (_, _) => ui.Post(_ => app.ShowMain(), null), null, -1, false);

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
