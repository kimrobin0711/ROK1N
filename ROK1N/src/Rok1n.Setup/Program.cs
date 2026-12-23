namespace Rok1n.Setup;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        // Erhöhter Teilschritt: ROK1N-Setup.exe --admin <Ergebnisdatei> <Base64-JSON>
        if (args.Length >= 3 && args[0] == "--admin")
        {
            var req = Installer.DecodeRequest(args[2]);
            if (req is null) return 2;
            AdminTasks.Run(args[1], req);
            return 0;
        }
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.SetColorMode(SystemColorMode.Dark);
        Application.Run(new Wizard());
        return 0;
    }
}
