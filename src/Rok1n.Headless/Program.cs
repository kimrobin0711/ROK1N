using Rok1n.Core.Demo;
using Rok1n.Core.Sensors;
using Rok1n.Server;

// RØK1N Agent – kopfloser Betrieb (Heimserver, Multi-PC) oder Demo/Test.
//   ROK1N.Agent.exe                 → echte Sensoren (nur Windows)
//   ROK1N.Agent.exe --demo          → Demo-Modus mit simulierten Daten (jedes OS)
//   ROK1N.Agent.exe --data <Ordner> → Datenverzeichnis
//   ROK1N.Agent.exe --lan           → LAN-Zugriff aktivieren (Pairing-Code wird auf der Konsole ausgegeben)
var demo = args.Contains("--demo");
var dataIdx = Array.IndexOf(args, "--data");
var portIdx = Array.IndexOf(args, "--port");
var data = dataIdx >= 0 && dataIdx + 1 < args.Length ? args[dataIdx + 1]
    : Environment.GetEnvironmentVariable("ROK1N_DATA")
      ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ROK1N", demo ? "agent-demo" : "agent");

ISensorSource Factory()
{
    if (demo) return new DemoSensorSource();
#if ROK1N_WINDOWS
    return new Rok1n.Sensors.Windows.WindowsSensorSource();
#else
    Console.Error.WriteLine("Echte Sensoren sind nur unter Windows verfügbar. Starte mit --demo für simulierte Daten.");
    Environment.Exit(2);
    return null!;
#endif
}

string? webRoot = null;
foreach (var c in new[] { Path.Combine(AppContext.BaseDirectory, "wwwroot"), Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "web", "dist") })
    if (Directory.Exists(c)) { webRoot = Path.GetFullPath(c); break; }

await using var host = new Rok1nHost(new Rok1nHostOptions
{
    DataDirectory = data, SourceFactory = Factory, WebRoot = webRoot,
#if ROK1N_WINDOWS
    AudioFactory = () => new Rok1n.Sensors.Windows.WasapiAudioCapture(),
    ScreenFactory = () => new Rok1n.Sensors.Windows.GdiScreenCapture(),
#endif
    PortOverride = portIdx >= 0 && portIdx + 1 < args.Length ? int.Parse(args[portIdx + 1]) : null
});
if (args.Contains("--lan")) host.Store.Update(s => s.NetworkAccess.LanEnabled = true);
await host.StartAsync();

Console.WriteLine($"RØK1N // SYSTEM CONTROL – Agent {(demo ? "[DEMO-MODUS: simulierte Daten]" : "")}");
Console.WriteLine($"  Lokal:  {host.LocalUrl}/?token={host.Store.Settings.LocalToken}");
Console.WriteLine($"  Daten:  {data}");
if (host.LanBound)
{
    var (code, exp) = host.Auth.CreatePairingCode();
    foreach (var ip in Rok1nHost.LanAddresses()) Console.WriteLine($"  LAN:    http://{ip}:{host.Port}/pair#{code}  (gültig bis {exp.ToLocalTime():HH:mm})");
    Console.WriteLine($"  Pairing-Code für Multi-PC: {code}");
}
else if (host.LanError is not null) Console.WriteLine("  " + host.LanError);

var done = new TaskCompletionSource();
using var sigInt = System.Runtime.InteropServices.PosixSignalRegistration.Create(System.Runtime.InteropServices.PosixSignal.SIGINT, c => { c.Cancel = true; done.TrySetResult(); });
using var sigTerm = System.Runtime.InteropServices.PosixSignalRegistration.Create(System.Runtime.InteropServices.PosixSignal.SIGTERM, c => { c.Cancel = true; done.TrySetResult(); });
await done.Task;
