using System.Buffers.Binary;
using System.Net;
using System.Net.Sockets;
using Rok1n.Core.Models;
using Rok1n.Core.Rgb;

namespace Rok1n.Tests;

/// <summary>Kleiner OpenRGB-Server für Tests: beantwortet Anfragen wie der echte SDK-Server und protokolliert Schreibbefehle.</summary>
internal sealed class FakeOpenRgbServer : IDisposable
{
    private readonly TcpListener _l = new(IPAddress.Loopback, 0);
    private readonly List<byte[]> _controllers;
    public readonly List<(int id, uint dev, byte[] data)> Received = [];
    public int Port => ((IPEndPoint)_l.LocalEndpoint).Port;
    private readonly Thread _t;
    public uint ServerProtocol = 4;

    public FakeOpenRgbServer(List<byte[]> controllers)
    {
        _controllers = controllers; _l.Start();
        _t = new Thread(Run) { IsBackground = true }; _t.Start();
    }
    private void Run()
    {
        try
        {
            using var c = _l.AcceptTcpClient(); var s = c.GetStream();
            while (true)
            {
                var h = new byte[16]; Fill(s, h);
                var dev = BinaryPrimitives.ReadUInt32LittleEndian(h.AsSpan(4)); var id = (int)BinaryPrimitives.ReadUInt32LittleEndian(h.AsSpan(8)); var n = (int)BinaryPrimitives.ReadUInt32LittleEndian(h.AsSpan(12));
                var d = new byte[n]; Fill(s, d);
                lock (Received) Received.Add((id, dev, d));
                switch (id)
                {
                    case 40: Reply(s, 0, 40, U32(ServerProtocol)); break;
                    case 0: Reply(s, 0, 0, U32((uint)_controllers.Count)); break;
                    case 1: Reply(s, dev, 1, _controllers[(int)dev]); break;
                }
            }
        }
        catch { }
    }
    private static byte[] U32(uint v) { var b = new byte[4]; BinaryPrimitives.WriteUInt32LittleEndian(b, v); return b; }
    private static void Fill(NetworkStream s, byte[] b) { var o = 0; while (o < b.Length) { var r = s.Read(b, o, b.Length - o); if (r <= 0) throw new IOException(); o += r; } }
    private static void Reply(NetworkStream s, uint dev, int id, byte[] data)
    {
        var h = new byte[16]; "ORGB"u8.CopyTo(h);
        BinaryPrimitives.WriteUInt32LittleEndian(h.AsSpan(4), dev); BinaryPrimitives.WriteUInt32LittleEndian(h.AsSpan(8), (uint)id); BinaryPrimitives.WriteUInt32LittleEndian(h.AsSpan(12), (uint)data.Length);
        s.Write(h); s.Write(data);
    }
    public List<(int id, uint dev, byte[] data)> Snapshot() { lock (Received) return [.. Received]; }
    public void Dispose() { _l.Stop(); }
}

public class OpenRgbTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "rok1n-rgb-" + Guid.NewGuid().ToString("N"));
    public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }

    private static byte[] Keyboard(uint proto = 3)
    {
        // 2×3-Matrix mit einer Lücke → 5 LEDs
        uint X = uint.MaxValue;
        return OpenRgbClient.BuildController(5, "Test Keyboard", "HyperX", [("Static", 1u << 5 | 1u << 8), ("Direct", 1u << 5)], 0,
            [("Keyboard", 2, 5, 3, 2, [0, 1, 2, 3, X, 4])], ["Key: Escape", "Key: Q", "Key: W", "Key: A", "Key: S"], proto);
    }
    private static byte[] Mousemat() => OpenRgbClient.BuildController(7, "Test Mousemat", "Corsair", [("Rainbow", 1), ("Direct", 1u << 5)], 0,
        [("Edge", 1, 8, 0, 0, null)], Enumerable.Range(1, 8).Select(i => $"LED {i}").ToList());
    private static byte[] HwOnly() => OpenRgbClient.BuildController(0, "Board", "MSI", [("Rainbow", 1), ("Static", 1u << 5 | 1u << 9)], 0,
        [("JARGB", 1, 4, 0, 0, null)], ["L1", "L2", "L3", "L4"]);

    [Theory]
    [InlineData(3u)]
    [InlineData(1u)]
    public void Parses_controller_block(uint proto)
    {
        var c = OpenRgbClient.Parse(0, Keyboard(proto), proto);
        Assert.Equal("Test Keyboard", c.Name);
        Assert.Equal(proto >= 1 ? "HyperX" : "", c.Vendor);
        Assert.Equal(2, c.Modes.Count);
        Assert.True(c.Modes[1].PerLed); Assert.True(c.Modes[0].Saves); Assert.False(c.Modes[1].Saves);
        Assert.Single(c.Zones); Assert.Equal("matrix", c.Zones[0].Kind); Assert.Equal(3, c.Zones[0].MatrixW);
        Assert.Equal(5, c.LedNames.Count); Assert.Equal(5, c.Colors.Length);
    }

    [Fact]
    public void Matrix_geometry_uses_device_positions()
    {
        var c = OpenRgbClient.Parse(0, Keyboard(), 3);
        var leds = RgbGeometry.Layout(RgbDeviceType.Keyboard, c.Zones, i => c.LedNames[i]);
        Assert.Equal(5, leds.Count);
        var s = leds.First(l => l.Name.EndsWith("S"));
        Assert.Equal(5.0 / 6, s.U, 3);     // Spalte 2 von 3
        Assert.Equal(0.75, s.V, 3);        // Zeile 2 von 2
    }

    [Fact]
    public void Provider_discovers_takes_control_writes_and_restores()
    {
        using var srv = new FakeOpenRgbServer([Keyboard(), Mousemat(), HwOnly()]);
        var store = new RgbRestoreStore(Path.Combine(_dir, "rgb-restore.json"));
        using var p = new OpenRgbProvider(() => ("127.0.0.1", srv.Port), store);
        p.Poll(DateTimeOffset.UtcNow);
        Assert.Equal("connected", p.Status.State);
        Assert.Equal(3, p.Devices.Count);
        var kb = p.Devices.First(d => d.Type == RgbDeviceType.Keyboard);
        var board = p.Devices.First(d => d.Type == RgbDeviceType.Motherboard);
        Assert.True(kb.DirectCapable); Assert.Equal(RgbSupport.Untested, kb.Support);
        Assert.False(board.DirectCapable); Assert.Equal(RgbSupport.Unsupported, board.Support);   // nur mit Speichern im Gerät → nicht steuern
        Assert.False(p.TakeControl(board));   // ohne Direct: nie steuern

        Assert.True(p.TakeControl(kb));
        Assert.NotNull(store.Get(kb.Id));
        p.Write(kb, [new Rgb(1, 2, 3), new Rgb(4, 5, 6), Rgb.Black, Rgb.Black, Rgb.Black]);
        p.Release(kb);
        Assert.Null(store.Get(kb.Id));
        Thread.Sleep(150);
        var rx = srv.Snapshot();
        Assert.Contains(rx, r => r.id == 1100 && r.dev == 0);                       // Direct-Modus
        var upd = rx.First(r => r.id == 1050);
        Assert.Equal(5, BinaryPrimitives.ReadUInt16LittleEndian(upd.data.AsSpan(4)));
        Assert.Equal(new byte[] { 1, 2, 3, 0 }, upd.data[6..10]);
        var mode = rx.Last(r => r.id == 1101);                                      // Wiederherstellung: Modus 0 („Static“)
        Assert.Equal(0, BinaryPrimitives.ReadInt32LittleEndian(mode.data.AsSpan(4)));
        Assert.DoesNotContain(rx, r => r.id == 1102);                                // nie SAVEMODE
    }

    [Fact]
    public void Leftover_restore_entry_is_applied_on_connect()
    {
        using var srv = new FakeOpenRgbServer([Keyboard()]);
        var store = new RgbRestoreStore(Path.Combine(_dir, "rgb-restore.json"));
        using (var p1 = new OpenRgbProvider(() => ("127.0.0.1", srv.Port), store)) { p1.Poll(DateTimeOffset.UtcNow); Assert.True(p1.TakeControl(p1.Devices[0])); }
        // Absturz simulieren: Eintrag bleibt liegen (Dispose oben hat sauber wiederhergestellt → erneut anlegen)
        var id = "openrgb:hyperx:testkeyboard:hid/dev/test";
        store.Put(new RgbRestoreStore.Entry(id, 0, Convert.ToBase64String(OpenRgbClient.BuildMode("Static", 1u << 5)), ""));
        using var srv2 = new FakeOpenRgbServer([Keyboard()]);
        using var p2 = new OpenRgbProvider(() => ("127.0.0.1", srv2.Port), store);
        p2.Poll(DateTimeOffset.UtcNow);
        Assert.Equal(id, p2.Devices[0].Id);
        Assert.Null(store.Get(id));
        Thread.Sleep(150);
        Assert.Contains(srv2.Snapshot(), r => r.id == 1101);
    }

    [Fact]
    public void Unreachable_server_reports_error_without_throwing()
    {
        using var p = new OpenRgbProvider(() => ("127.0.0.1", 1), new RgbRestoreStore(Path.Combine(_dir, "r.json")));
        p.Poll(DateTimeOffset.UtcNow);
        Assert.Equal("error", p.Status.State);
        Assert.Empty(p.Devices);
    }
}

public class AmbientEffectTests
{
    private static Effects.Point P(double x, double y, double u = 0.5) => new(x, y, u, 0.5, 0, "d", "Keyboard");

    [Fact]
    public void Every_catalog_effect_evaluates_in_range()
    {
        var ctx = new Effects.Ctx { T = 12.3, Telemetry = _ => 50 };
        foreach (var e in Effects.Catalog)
        {
            var l = new AmbientLayer { Effect = e.Id, Colors = ["#00E5FF", "#8A5CFF"], Metric = "cpu.temp", Stops = BuiltinScenes.DefaultTempStops(), Paint = new() { ["d"] = new() { [0] = "#FF0000" } } };
            for (int i = 0; i < 40; i++)
            {
                var (_, a) = Effects.Eval(l, [new Rgb(0, 229, 255), new Rgb(138, 92, 255)], P(i * 6.5, i * 2.7), ctx);
                Assert.InRange(a, 0, 1);
            }
        }
    }

    [Fact]
    public void Missing_telemetry_is_transparent()
    {
        var l = new AmbientLayer { Effect = "telemetry", Metric = "cpu.temp", Stops = BuiltinScenes.DefaultTempStops() };
        var (_, a) = Effects.Eval(l, [], P(10, 10), new Effects.Ctx { Telemetry = _ => null });
        Assert.Equal(0, a);
    }

    [Fact]
    public void Telemetry_gradient_and_bar()
    {
        var stops = new List<GradStop> { new() { Value = 30, Color = "#0000FF" }, new() { Value = 80, Color = "#FF0000" } };
        Assert.Equal(new Rgb(128, 0, 128), Effects.Grad(stops, 55));
        var bar = new AmbientLayer { Effect = "telemetry", Metric = "cpu.load", Stops = stops, Display = "bar" };
        var ctx = new Effects.Ctx { Telemetry = _ => 55 };   // 50 % des Bereichs
        Assert.Equal(1, Effects.Eval(bar, [], P(0, 0, u: 0.3), ctx).a);
        Assert.Equal(Rgb.Black, Effects.Eval(bar, [], P(0, 0, u: 0.8), ctx).c);
    }

    [Fact]
    public void Breathing_is_slow_no_strobe()
    {
        var l = new AmbientLayer { Effect = "breathing", Speed = 4, Colors = ["#FFFFFF"] };
        // Höchstgeschwindigkeit: Periode ≥ 1 s → zwischen zwei Abtastungen im Abstand von 1/60 s kaum Sprung
        double max = 0; Rgb prev = Effects.Eval(l, [new Rgb(255, 255, 255)], P(0, 0), new Effects.Ctx { T = 0 }).c;
        for (int i = 1; i < 240; i++)
        {
            var c = Effects.Eval(l, [new Rgb(255, 255, 255)], P(0, 0), new Effects.Ctx { T = i / 60.0 }).c;
            max = Math.Max(max, Math.Abs(c.R - prev.R)); prev = c;
        }
        Assert.True(max < 40, $"Sprung {max}");
    }

    [Fact]
    public void Blend_modes()
    {
        var b = new Rgb(100, 100, 100); var c = new Rgb(200, 50, 0);
        Assert.Equal(c, Effects.Blend(b, c, 1, "normal"));
        Assert.Equal(b, Effects.Blend(b, c, 0, "normal"));
        Assert.Equal(new Rgb(255, 150, 100), Effects.Blend(b, c, 1, "add"));
        Assert.Equal(new Rgb(200, 100, 100), Effects.Blend(b, c, 1, "max"));
    }

    [Fact]
    public void Hex_roundtrip_and_hsv()
    {
        Assert.Equal("#00E5FF", Rgb.FromHex("#00e5ff").Hex);
        Assert.Equal(new Rgb(255, 0, 0), Rgb.Hsv(0, 1, 1));
        Assert.Equal(Rgb.Black, Rgb.FromHex("kaputt"));
    }

    [Fact]
    public void Builtin_scenes_use_known_effects()
    {
        foreach (var s in BuiltinScenes.All())
            foreach (var l in s.Layers) Assert.Contains(Effects.Catalog, e => e.Id == l.Effect);
    }

    [Fact]
    public void Engine_renders_simulation_preview_without_hardware()
    {
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-amb-" + Guid.NewGuid().ToString("N"));
        var s = new AmbientSettings { SimulationEnabled = true, OpenRgbEnabled = false };
        using var e = new AmbientEngine(() => s, () => null, dir, demo: false);
        e.Preview();
        for (int i = 0; i < 40 && (e.Frame is null || e.Frame.Colors.Count < 5); i++) Thread.Sleep(50);
        Assert.NotNull(e.Frame);
        Assert.Equal(5, e.Frame!.Colors.Count);
        Assert.All(e.Devices(), d => Assert.True(d.Simulated));
        var kb = e.Devices().First(d => d.Type == RgbDeviceType.Keyboard);
        Assert.Equal(kb.Leds.Count * 3, e.Frame.Colors[kb.Id].Length);
        try { Directory.Delete(dir, true); } catch { }
    }

    [Fact]
    public void Automation_picks_game_scene_then_night_then_active()
    {
        var s = new AmbientSettings { ActiveScene = "aurora", AutoGameEnabled = true, AutoGameScene = "gaming-reactor", NightEnabled = true, NightFrom = 23, NightTo = 7, NightScene = "oled-black" };
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-amb-" + Guid.NewGuid().ToString("N"));
        using var e = new AmbientEngine(() => s, () => null, dir, demo: false);
        var game = new SystemSnapshot { SystemId = "x", SystemName = "x", Timestamp = DateTimeOffset.UtcNow, ActiveSession = new GameSessionInfo(1, "Flight Simulator", null, DateTimeOffset.UtcNow, 60, null, null, "test") };
        Assert.Equal("gaming-reactor", e.EffectiveScene(s, game, new DateTime(2026, 1, 1, 14, 0, 0)).id);
        Assert.Equal("oled-black", e.EffectiveScene(s, null, new DateTime(2026, 1, 1, 2, 0, 0)).id);
        Assert.Equal("aurora", e.EffectiveScene(s, null, new DateTime(2026, 1, 1, 14, 0, 0)).id);
    }
}
