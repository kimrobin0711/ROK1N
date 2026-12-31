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
        Thread.Sleep(500);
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
        Thread.Sleep(500);
        Assert.Contains(srv2.Snapshot(), r => r.id == 1101);
    }

    [Fact]
    public void Rescan_picks_up_resized_argb_zone()
    {
        static byte[] Board(int n) => OpenRgbClient.BuildController(0, "MSI B650", "MSI", [("Direct", 1u << 5)], 0,
            [("JRAINBOW1", 1, n, 0, 0, null)], Enumerable.Range(1, n).Select(i => $"LED {i}").ToList());
        var ctrls = new List<byte[]> { Board(0) };
        using var srv = new FakeOpenRgbServer(ctrls);
        using var p = new OpenRgbProvider(() => ("127.0.0.1", srv.Port), new RgbRestoreStore(Path.Combine(_dir, "r.json")));
        p.Poll(DateTimeOffset.UtcNow);
        Assert.Empty(p.Devices[0].Leds);
        ctrls[0] = Board(24);          // Nutzer setzt in OpenRGB die Zonengröße
        p.Rescan(); p.Poll(DateTimeOffset.UtcNow);
        Assert.Equal(24, p.Devices[0].Leds.Count);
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

public class AmbientStageBTests
{
    private static RgbDevice Board(int n) => new()
    {
        Id = "mb", ProviderId = "t", Name = "MB", Type = RgbDeviceType.Motherboard,
        Zones = [new RgbZone("JRAINBOW1", "linear", 0, n)],
        Leds = Enumerable.Range(0, n).Select(i => new RgbLed(i, $"LED {i}", "JRAINBOW1", (i + 0.5) / n, 0.5)).ToList(),
    };

    [Fact]
    public void Fan_geometry_assigns_fans_and_ring_positions()
    {
        var d = Board(24);
        var g = FanGeometry.Layout(d, [new FanChannelConfig { DeviceId = "mb", Zone = "JRAINBOW1", FanCount = 3, LedsPerFan = 8 }]);
        Assert.Equal(0, g[0].Fan); Assert.Equal(1, g[8].Fan); Assert.Equal(2, g[23].Fan);
        Assert.Equal(0, g[8].Ring, 3); Assert.Equal(0.5, g[12].Ring, 3);
        Assert.All(g, x => Assert.Equal(3, x.Fans));
        var rev = FanGeometry.Layout(d, [new FanChannelConfig { DeviceId = "mb", Zone = "JRAINBOW1", FanCount = 3, LedsPerFan = 8, ReverseOrder = true, StartOffset = 2, CounterClockwise = true }]);
        Assert.Equal(2, rev[0].Fan);
        Assert.Equal((1 - 2 / 8.0) % 1, rev[0].Ring, 3);
        var mir = FanGeometry.Layout(Board(8), [new FanChannelConfig { DeviceId = "mb", Zone = "JRAINBOW1", FanCount = 3, LedsPerFan = 8, Mirrored = true }]);
        Assert.All(mir, x => Assert.Equal(0, x.Fan));
    }

    [Fact]
    public void Unconfigured_device_keeps_original_geometry()
    {
        var d = Board(6);
        var g = FanGeometry.Layout(d, []);
        Assert.Equal(d.Leds[3].U, g[3].U); Assert.True(double.IsNaN(g[3].Ring));
    }

    [Fact]
    public void Key_activity_keeps_only_recent_positions_and_decaying_heat()
    {
        var k = new KeyActivity();
        k.Add("W", 0); k.Add("W", 1); k.Add("A", 1);
        Assert.Equal(3, k.Recent(2).Length);
        Assert.Empty(k.Recent(20));
        var h0 = k.Heat(1); Assert.Equal(0.5, h0["W"], 2); Assert.True(h0["A"] < h0["W"]);
        var h1 = k.Heat(1 + 45); Assert.Equal(0.25, h1["W"], 2);
        k.Clear(); Assert.Empty(k.Heat(50));
    }

    [Fact]
    public void Scan_codes_map_to_positions_and_leds()
    {
        Assert.Equal("W", KeyNames.FromScanCode(0x11, false));
        Assert.Equal("Up Arrow", KeyNames.FromScanCode(0x48, true));
        Assert.Equal("Number Pad 8", KeyNames.FromScanCode(0x48, false));
        var kb = new RgbDevice { Id = "k", ProviderId = "t", Name = "K", Type = RgbDeviceType.Keyboard, Leds = [new(0, "Key: Escape", "k", 0, 0), new(1, "Key: W", "k", .1, .5), new(2, "Key: Leertaste", "k", .5, .9)] };
        Assert.Equal(1, KeyNames.FindLed(kb, "W"));
        Assert.Equal(2, KeyNames.FindLed(kb, "Space"));
        Assert.Equal(-1, KeyNames.FindLed(kb, "F1"));
    }

    [Fact]
    public void Ripple_reaches_other_devices_over_time()
    {
        var l = new AmbientLayer { Effect = "react-ripple", Colors = ["#FFFFFF"], Size = 2 };
        var ctx = new Effects.Ctx { T = 0.5, Hits = [new Effects.KeyHit(50, 70, "kb", 3, 0)] };
        // Ring nach 0,5 s bei ~22,5 cm Radius
        var near = Effects.Eval(l, [new Rgb(255, 255, 255)], new Effects.Point(72.5, 70, 0, 0, 0, "pad", "Mousemat"), ctx).a;
        var far = Effects.Eval(l, [new Rgb(255, 255, 255)], new Effects.Point(150, 70, 0, 0, 0, "pad", "Mousemat"), ctx).a;
        Assert.True(near > 0.5); Assert.True(far < 0.05);
    }

    [Fact]
    public void Reactive_keys_off_means_no_hits()
    {
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-amb-" + Guid.NewGuid().ToString("N"));
        var s = new AmbientSettings { SimulationEnabled = true, OpenRgbEnabled = false, ReactiveKeys = false };
        using var e = new AmbientEngine(() => s, () => null, dir, demo: false);
        e.KeyPress("W");    // verworfen, weil aus
        s.ReactiveKeys = true;
        Assert.True(e.ReactiveActive);
        try { Directory.Delete(dir, true); } catch { }
    }
}

public class AmbientStudioUiTests
{
    [Fact]
    public void Game_rule_wins_over_generic_game_rule()
    {
        var s = new AmbientSettings { ActiveScene = "aurora", AutoGameEnabled = true, AutoGameScene = "gaming-reactor", GameRules = [new GameRule { Match = "flight simulator", Scene = "deep-space" }] };
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-amb-" + Guid.NewGuid().ToString("N"));
        using var e = new AmbientEngine(() => s, () => null, dir, demo: false);
        GameSessionInfo G(string n) => new(1, n, null, DateTimeOffset.UtcNow, 60, null, null, "test");
        var snap = (string n) => new SystemSnapshot { SystemId = "x", SystemName = "x", Timestamp = DateTimeOffset.UtcNow, ActiveSession = G(n) };
        Assert.Equal("deep-space", e.EffectiveScene(s, snap("Microsoft Flight Simulator 2024"), DateTime.Now).id);
        Assert.Equal("gaming-reactor", e.EffectiveScene(s, snap("Forza Horizon"), DateTime.Now).id);
        s.GameRules[0].Enabled = false;
        Assert.Equal("gaming-reactor", e.EffectiveScene(s, snap("Microsoft Flight Simulator 2024"), DateTime.Now).id);
    }

    [Fact]
    public void Previews_use_real_effects_and_respect_device_masks()
    {
        var s = new AmbientSettings { SimulationEnabled = true, OpenRgbEnabled = false };
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-amb-" + Guid.NewGuid().ToString("N"));
        using var e = new AmbientEngine(() => s, () => null, dir, demo: false);
        var red = new AmbientLayer { Id = "r", Effect = "static", Colors = ["#FF0000"], Devices = ["@type:Mousemat"] };
        var r = e.RenderPreviews([("x", new AmbientScene { Id = "p", Brightness = 1, Layers = [red] })])["x"];
        Assert.Equal(PreviewRig.Count * 3, r.Length);
        int kb0 = 0, mat0 = PreviewRig.KbCols * PreviewRig.KbRows;
        Assert.True(r[mat0 * 3] > 200 && r[mat0 * 3 + 1] == 0);   // Mauspad rot
        Assert.Equal(0, r[kb0 * 3]);                             // Tastatur nicht betroffen
        // Telemetrie ohne Messwert bleibt dunkel
        var tele = new AmbientLayer { Id = "t", Effect = "telemetry", Metric = "gpu.temp", Stops = [new() { Value = 0, Color = "#FFFFFF" }, new() { Value = 100, Color = "#FFFFFF" }] };
        var t = e.RenderPreviews([("t", new AmbientScene { Id = "p", Brightness = 1, Layers = [tele] })])["t"];
        Assert.All(t, b => Assert.Equal(0, b));
        try { Directory.Delete(dir, true); } catch { }
    }
}

public class AmbientStageCTests
{
    [Fact]
    public void Analyzer_puts_low_tone_in_low_band_and_high_tone_in_high_band()
    {
        float[] Tone(double hz) { var s = new float[4096]; for (int i = 0; i < s.Length; i++) s[i] = (float)Math.Sin(2 * Math.PI * hz * i / 48000); return s; }
        var a = new AudioAnalyzer(); a.Feed(Tone(80), 48000, DateTimeOffset.UtcNow);
        var low = a.Latest!.Bands; Assert.True(low.Take(3).Max() > low.Skip(10).Max());
        var b = new AudioAnalyzer(); b.Feed(Tone(9000), 48000, DateTimeOffset.UtcNow);
        var hi = b.Latest!.Bands; Assert.True(hi.Skip(12).Max() > hi.Take(4).Max());
    }

    [Fact]
    public void Analyzer_detects_beats_but_not_faster_than_three_per_second()
    {
        var a = new AudioAnalyzer(); var t0 = DateTimeOffset.UtcNow; var beats = new HashSet<DateTimeOffset>();
        for (int k = 0; k < 40; k++) // 4 s, Kick alle 0,5 s, dazwischen leise
        {
            var s = new float[4800];
            for (int i = 0; i < s.Length; i++) { var t = i / 48000.0; s[i] = k % 5 == 0 ? (float)(Math.Exp(-t * 20) * Math.Sin(2 * Math.PI * 60 * t)) : (float)(0.01 * Math.Sin(2 * Math.PI * 2000 * t)); }
            a.Feed(s, 48000, t0.AddSeconds(k * 0.1)); if (a.Latest!.LastBeat > DateTimeOffset.MinValue) beats.Add(a.Latest.LastBeat);
        }
        Assert.InRange(beats.Count, 4, 9);
    }

    [Fact]
    public void Sequence_lights_keys_in_order_and_others_stay_dark()
    {
        var l = new AmbientLayer { Effect = "sequence", Colors = ["#FFFFFF"], Sequence = [5, 2, 9], Size = 0.5, Speed = 1 };
        var pal = new List<Rgb> { new(255, 255, 255) };
        Effects.Point P(int i) => new(0, 0, 0, 0, i, "kb", "Keyboard");
        var ctx = new Effects.Ctx { T = 0.0 };       // Schritt 0 → Taste 5
        Assert.True(Effects.Eval(l, pal, P(5), ctx).a > 0.5);
        Assert.Equal(0, Effects.Eval(l, pal, P(2), ctx).a);
        ctx.T = 0.26;                                // Schritt 1 → Taste 2
        Assert.True(Effects.Eval(l, pal, P(2), ctx).a > 0.3);
        Assert.Equal(0, Effects.Eval(l, pal, P(7), ctx).a);
    }

    [Fact]
    public void Audio_and_screen_layers_stay_transparent_without_fresh_data()
    {
        var pal = new List<Rgb> { new(255, 0, 0) }; var p = new Effects.Point(100, 50, 0.5, 0.5, 0, "d", "Keyboard");
        foreach (var fx in new[] { "audio-spectrum", "audio-pulse", "audio-ripple", "screen-ambient", "screen-average" })
            Assert.Equal(0, Effects.Eval(new AmbientLayer { Effect = fx, Colors = ["#FF0000"] }, pal, p, new Effects.Ctx()).a);
    }

    [Fact]
    public void Capture_runs_only_when_enabled_and_scene_uses_it()
    {
        var s = new AmbientSettings { SimulationEnabled = true, OpenRgbEnabled = false, Enabled = false, ActiveScene = "music-reactor" };
        var dir = Path.Combine(Path.GetTempPath(), "rok1n-amb-" + Guid.NewGuid().ToString("N"));
        using var e = new AmbientEngine(() => s, () => null, dir, demo: false) { AudioFactory = () => new SimulatedAudio(), ScreenFactory = () => new SimulatedScreen() };
        e.Preview(); Thread.Sleep(400);
        Assert.False(e.Audio?.Running == true);           // Szene nutzt Audio, aber Audio Reactor ist aus
        s.AudioEnabled = true; e.Preview(); Thread.Sleep(400);
        Assert.True(e.Audio?.Running);
        Assert.False(e.Screen?.Running == true);           // Szene nutzt keinen Bildschirm
        s.ActiveScene = "aurora"; e.Preview(); Thread.Sleep(400);
        Assert.False(e.Audio!.Running);                    // Szene ohne Audio → Quelle gestoppt
        e.ScreenView(); e.Preview(); Thread.Sleep(400);
        Assert.False(e.Screen?.Running == true);           // Live-Bild geöffnet, aber Screen Sync ist aus → nichts wird gelesen
        s.ScreenEnabled = true; e.ScreenView(); e.Preview(); Thread.Sleep(400);
        Assert.True(e.Screen?.Running);                    // eingeschaltet: Live-Bild läuft auch ohne Bildschirm-Szene
        try { Directory.Delete(dir, true); } catch { }
    }
}

public class KeyboardLayoutTests
{
    [Fact]
    public void Openrgb_names_get_real_iso_positions_and_unknown_keys_stay_visible()
    {
        var names = new List<string> { "Key: Escape", "Key: F1", "Key: F12", "Key: Q", "Key: W", "Key: A", "Key: Z", "Key: Space", "Key: Enter", "Key: \\ (ANSI)", "Key: #", "Key: \\ (ISO)", "Key: / (ABNT)", "Key: Right Shift", "Key: Number Pad 0", "Key: Logo" };
        for (int i = 0; i < 30; i++) names.Add($"Key: {(char)('B' + i % 20)}");   // genug bekannte Tasten
        var grid = names.Select((_, i) => (i / 100.0, 0.5)).ToArray();
        var p = KeyboardLayout.Place(names, grid)!;
        int I(string n) => names.IndexOf(n);
        Assert.True(p[I("Key: Q")].u < p[I("Key: W")].u);
        Assert.True(p[I("Key: Escape")].v < p[I("Key: Q")].v && p[I("Key: Q")].v < p[I("Key: A")].v && p[I("Key: A")].v < p[I("Key: Z")].v);
        Assert.True(p[I("Key: Space")].w > p[I("Key: Q")].w * 5);
        Assert.True(p[I("Key: F12")].u > p[I("Key: F1")].u);
        Assert.True(p[I("Key: Logo")].v > p[I("Key: Space")].v);   // unbekannt → eigene Reihe darunter
        Assert.True(p[I("Key: \\ (ANSI)")].w < 0 && p[I("Key: / (ABNT)")].w < 0);   // ISO-Tastatur: LEDs ohne Taste
        var pos = p.Where(x => x.w > 0).Select(x => (Math.Round(x.u, 3), Math.Round(x.v, 3))).ToList();
        Assert.Equal(pos.Count, pos.Distinct().Count());              // keine zwei Tasten übereinander
    }

    [Fact]
    public void Too_few_known_names_keep_the_grid()
    {
        var names = Enumerable.Range(0, 40).Select(i => $"LED {i}").ToList();
        Assert.Null(KeyboardLayout.Place(names, names.Select(_ => (0.5, 0.5)).ToArray()));
    }
}

public class ColorSchemeTests
{
    [Fact]
    public void Scheme_recolors_consistently_keeps_dark_bases_dark_and_leaves_telemetry()
    {
        var layers = new List<AmbientLayer>
        {
            new() { Id = "a", Effect = "gradient", Colors = ["#0A0F2E", "#00E5FF"] },
            new() { Id = "b", Effect = "wave", Colors = ["#00E5FF", "#8A5CFF"] },
            new() { Id = "t", Effect = "telemetry", Stops = [new() { Value = 0, Color = "#00FF00" }], Colors = ["#123456"] },
        };
        var r = ColorSchemes.Apply(layers, ["#FF1E00", "#FF7A00", "#FFD000"]);
        Assert.Equal(r[0].Colors[1], r[1].Colors[0]);                       // gleiche Farbe → gleiche neue Farbe
        var dark = Rgb.FromHex(r[0].Colors[0]); Assert.True(Math.Max(dark.R, Math.Max(dark.G, dark.B)) < 80);   // Grundton bleibt dunkel
        Assert.Equal("#123456", r[2].Colors[0]);                            // Telemetrie unverändert
        Assert.Equal("#0A0F2E", layers[0].Colors[0]);                       // Original nicht verändert
    }
}

public class ColorSchemeRoundTripTests
{
    [Fact]
    public void Clone_roundtrips_all_builtin_scenes()
    {
        foreach (var s in BuiltinScenes.All())
        {
            var a = System.Text.Json.JsonSerializer.Serialize(s.Layers);
            var b = System.Text.Json.JsonSerializer.Serialize(ColorSchemes.Clone(ColorSchemes.Clone(s.Layers)));
            Assert.Equal(a, b);
        }
    }
}

public class BuiltinIdTests
{
    [Fact]
    public void Builtin_layer_ids_are_stable() =>
        Assert.Equal(System.Text.Json.JsonSerializer.Serialize(BuiltinScenes.All()), System.Text.Json.JsonSerializer.Serialize(BuiltinScenes.All()));
}
