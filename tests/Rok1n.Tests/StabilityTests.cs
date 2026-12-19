using System.Diagnostics;
using Rok1n.Core.Demo;
using Rok1n.Core.Engine;
using Rok1n.Core.History;
using Rok1n.Core.Models;
using Rok1n.Core.Util;

namespace Rok1n.Tests;

public class StabilityTests(Xunit.Abstractions.ITestOutputHelper output) : IDisposable
{
    private readonly string _dir = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), $"rok1n-stab-{Guid.NewGuid():N}")).FullName;
    public void Dispose() { Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools(); try { Directory.Delete(_dir, true); } catch { } }

    private (MonitorEngine engine, HistoryStore store, Func<DateTimeOffset> now, Action<double> advance) Engine()
    {
        var settings = new Rok1nSettings();
        var store = new HistoryStore(Path.Combine(_dir, "history.db"), settings.History);
        var engine = new MonitorEngine(new DemoSensorSource(7), () => settings, store);
        var t = DateTimeOffset.UtcNow;
        engine.Clock = () => t;
        engine.SetClient("t", new ClientState(true, false, false));
        return (engine, store, () => t, s => t = t.AddSeconds(s));
    }

    [Fact]
    public void Long_run_keeps_memory_flat()
    {
        var (engine, store, _, advance) = Engine();
        using (store) using (engine)
        {
            for (int i = 0; i < 300; i++) { engine.Tick(); advance(1); } // Aufwärmen (JIT, Puffer füllen)
            GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect();
            var before = GC.GetTotalMemory(true);
            var sw = Stopwatch.StartNew();
            const int n = 6000; // ≈ 1 h 40 min Messbetrieb im Sekundentakt
            for (int i = 0; i < n; i++) { engine.Tick(); advance(1); }
            var perTickMs = sw.Elapsed.TotalMilliseconds / n;
            GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect();
            var growthMb = (GC.GetTotalMemory(true) - before) / 1048576.0;
            output.WriteLine($"Dauerlauf: {n} Messungen, Speicherzuwachs {growthMb:0.00} MB, {perTickMs:0.00} ms je Messung (inkl. Health, Warnungen, Historie)");
            Assert.True(growthMb < 8, $"Speicherzuwachs {growthMb:0.0} MB nach {n} Messungen");
            Assert.True(perTickMs < 25, $"{perTickMs:0.0} ms je Messung");
            Assert.True(engine.Alerts.History.Count <= 300);
        }
    }

    [Fact]
    public void Standby_gap_is_detected_and_nothing_is_carried_over()
    {
        var (engine, store, _, advance) = Engine();
        using (store) using (engine)
        {
            for (int i = 0; i < 30; i++) { engine.Tick(); advance(1); }
            advance(45 * 60); // 45 min Standby
            engine.Tick();
            Assert.Equal(1, engine.GapsDetected);
            // Energie: die Pause darf nicht als Verbrauch integriert werden (nur ~30 s aufgezeichnet)
            var e = store.QueryEnergy(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1), 86400 * 2);
            Assert.True(e.Sum(b => b.RecordedSeconds ?? 0) <= 40, $"aufgezeichnet: {e.Sum(b => b.RecordedSeconds ?? 0)} s");
        }
    }

    [Fact]
    public void Corrupt_history_database_is_set_aside()
    {
        var path = Path.Combine(_dir, "history.db");
        File.WriteAllBytes(path, Enumerable.Repeat((byte)0x5A, 8192).ToArray());
        using var store = new HistoryStore(path, new HistorySettings());
        Assert.NotNull(store.RecoveredFrom);
        Assert.True(File.Exists(store.RecoveredFrom));
        store.Record(DateTimeOffset.UtcNow, new Dictionary<string, double> { ["cpu.load"] = 10 });
    }

    [Fact]
    public void Portable_update_takes_over_data_and_presentmon_from_previous_version()
    {
        var oldDir = Path.Combine(_dir, "ROK1N-1.0.1-portable"); var newDir = Path.Combine(_dir, "ROK1N-1.1.1-portable");
        Directory.CreateDirectory(Path.Combine(oldDir, "data")); Directory.CreateDirectory(Path.Combine(oldDir, "tools")); Directory.CreateDirectory(newDir);
        File.WriteAllText(Path.Combine(oldDir, "data", "settings.json"), "{}");
        File.WriteAllText(Path.Combine(oldDir, "data", "history.db"), "db");
        File.WriteAllText(Path.Combine(oldDir, "data", "rok1n.log"), "alt");
        File.WriteAllText(Path.Combine(oldDir, "tools", "PresentMon-2.3.0-x64.exe"), "pm");

        var src = PortableUpgrade.ImportData(newDir, Path.Combine(newDir, "data"));
        Assert.Equal(oldDir, src);
        Assert.True(File.Exists(Path.Combine(newDir, "data", "history.db")));
        Assert.False(File.Exists(Path.Combine(newDir, "data", "rok1n.log")));     // Protokoll bleibt beim Original
        Assert.True(File.Exists(Path.Combine(oldDir, "data", "history.db")));     // Original unverändert
        Assert.NotNull(PortableUpgrade.ImportPresentMon(newDir));
        Assert.True(File.Exists(Path.Combine(newDir, "tools", "PresentMon-2.3.0-x64.exe")));
        // Zweiter Start: nichts mehr zu tun
        Assert.Null(PortableUpgrade.ImportData(newDir, Path.Combine(newDir, "data")));
        Assert.Null(PortableUpgrade.ImportPresentMon(newDir));
    }

    [Fact]
    public void Log_file_starts_with_utf8_bom()
    {
        Log.Configure(_dir);
        Log.Info("Prüfung äöü");
        var bytes = File.ReadAllBytes(Path.Combine(_dir, "rok1n.log"));
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, bytes[..3]);
    }
}

public class PowerEventTests
{
    [Fact]
    public void Measurements_spanning_standby_are_recognized()
    {
        var start = DateTime.UtcNow;
        Assert.False(PowerEvents.SpannedSleep(start.AddSeconds(1)));
        PowerEvents.Suspended();
        Assert.True(PowerEvents.SpannedSleep(start));
        Assert.False(PowerEvents.SpannedSleep(DateTime.UtcNow.AddSeconds(1)));
    }
}
