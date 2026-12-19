using Rok1n.Core.Fans;
using Rok1n.Core.Models;

namespace Rok1n.Tests;

public class FanRulesTests
{
    private static FanCurve C(string src, params (double t, double p)[] pts) => new() { ChannelId = "c", Source = src, Points = pts.Select(x => new FanCurvePoint { T = x.t, P = x.p }).ToList() };
    private readonly ThresholdSettings _th = new();

    [Fact]
    public void Valid_curve_passes() => Assert.Empty(FanRules.Validate(C("cpu", (40, 30), (70, 60), (80, 100)), FanKind.Cpu, _th));

    [Fact]
    public void Pump_below_50_is_rejected() => Assert.Contains(FanRules.Validate(C("cpu", (40, 40), (80, 100)), FanKind.Pump, _th), e => e.Contains("50"));

    [Fact]
    public void Cpu_fan_below_20_is_rejected() => Assert.NotEmpty(FanRules.Validate(C("cpu", (40, 0), (80, 100)), FanKind.Cpu, _th));

    [Fact]
    public void Curve_must_reach_100_before_warn()
    {
        Assert.NotEmpty(FanRules.Validate(C("cpu", (40, 30), (95, 90)), FanKind.Case, _th));
        Assert.NotEmpty(FanRules.Validate(C("cpu", (40, 30), (_th.CpuTempWarn + 5, 100)), FanKind.Case, _th));
    }

    [Fact]
    public void Falling_or_unsorted_points_are_rejected()
    {
        Assert.NotEmpty(FanRules.Validate(C("cpu", (40, 60), (60, 40), (80, 100)), FanKind.Case, _th));
        Assert.NotEmpty(FanRules.Validate(C("cpu", (60, 40), (40, 50), (80, 100)), FanKind.Case, _th));
        Assert.NotEmpty(FanRules.Validate(C("bogus", (40, 40), (80, 100)), FanKind.Case, _th));
    }

    [Fact]
    public void Evaluate_interpolates_and_clamps()
    {
        var c = C("cpu", (40, 30), (80, 100));
        Assert.Equal(30, FanRules.Evaluate(c, 20));
        Assert.Equal(65, FanRules.Evaluate(c, 60), 3);
        Assert.Equal(100, FanRules.Evaluate(c, 95));
    }

    [Theory]
    [InlineData("CPU Fan", FanKind.Cpu)]
    [InlineData("Pump Fan", FanKind.Pump)]
    [InlineData("System Fan #1", FanKind.Case)]
    public void Kind_from_name(string n, FanKind k) => Assert.Equal(k, FanRules.KindOf(n));
}

public class FanControlServiceTests : IDisposable
{
    private sealed class FakeHw : IFanHardware
    {
        public readonly Dictionary<string, double> Set_ = new();
        public int ReleaseAllCalls; public bool Fail;
        public IReadOnlyList<FanChannel> Channels() => [new("cpu", "CPU Fan", FanKind.Cpu, 900, null), new("pump", "Pump Fan", FanKind.Pump, 2000, null), new("sys", "System Fan #1", FanKind.Case, 700, null)];
        public void Set(string id, double p) { if (Fail) throw new IOException("boom"); Set_[id] = p; }
        public void Release(string id) => Set_.Remove(id);
        public void ReleaseAll() { ReleaseAllCalls++; Set_.Clear(); }
    }

    private readonly string _dir = Path.Combine(Path.GetTempPath(), "rok1n-fan-" + Guid.NewGuid().ToString("N"));
    private string Marker => Path.Combine(_dir, "fan-control.active");
    private static readonly DateTimeOffset T0 = new(2026, 12, 15, 12, 0, 0, TimeSpan.Zero);
    public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }

    private static SystemSnapshot Snap(double? cpu, double? gpu = 40, double? hot = 50) => new()
    {
        SystemId = "t", SystemName = "t", Timestamp = T0, Cpu = new CpuInfo { PackageTemp = cpu }, Gpus = gpu is null ? [] : [new GpuInfo { Id = "g", Temp = gpu, HotspotTemp = hot }], Thresholds = new ThresholdSettings()
    };
    private static FanCurve Curve(string id, string src = "cpu") => new() { ChannelId = id, Source = src, Points = [new() { T = 40, P = 30 }, new() { T = 80, P = 100 }] };

    [Fact]
    public void Test_run_reverts_after_60_seconds_without_confirmation()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.StartTest([Curve("sys")], T0);
        Assert.True(File.Exists(Marker));
        var st = s.Tick(Snap(60), T0.AddSeconds(1));
        Assert.Equal("testing", st.Mode);
        Assert.Equal(65, hw.Set_["sys"], 1);
        st = s.Tick(Snap(60), T0.AddSeconds(61));
        Assert.Equal("bios", st.Mode);
        Assert.Empty(hw.Set_);
        Assert.False(File.Exists(Marker));
    }

    [Fact]
    public void Confirmed_curve_stays_active()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.StartTest([Curve("sys")], T0);
        Assert.NotNull(s.ConfirmTest());
        Assert.Equal("active", s.Tick(Snap(60), T0.AddSeconds(120)).Mode);
        Assert.True(hw.Set_.ContainsKey("sys"));
    }

    [Fact]
    public void Emergency_sets_100_and_ends_with_hysteresis()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.Apply([Curve("sys")]);
        var warn = new ThresholdSettings().CpuTempWarn;
        var st = s.Tick(Snap(warn + 1), T0);
        Assert.True(st.Emergency);
        Assert.Equal(100, hw.Set_["sys"]);
        Assert.True(s.Tick(Snap(warn - 2), T0.AddSeconds(1)).Emergency);   // noch innerhalb der 5 °C
        Assert.False(s.Tick(Snap(warn - 6), T0.AddSeconds(2)).Emergency);
    }

    [Fact]
    public void Gpu_hotspot_triggers_emergency()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.Apply([Curve("sys")]);
        Assert.True(s.Tick(Snap(50, 60, new ThresholdSettings().GpuHotspotWarn + 1), T0).Emergency);
    }

    [Fact]
    public void Missing_temperature_releases_channel()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.Apply([Curve("sys", "gpu")]);
        s.Tick(Snap(50), T0);
        Assert.True(hw.Set_.ContainsKey("sys"));
        var st = s.Tick(Snap(50, gpu: null), T0.AddSeconds(1));
        Assert.False(hw.Set_.ContainsKey("sys"));
        Assert.Contains(st.Channels, c => c.Id == "sys" && !c.Controlled && c.Note != null);
    }

    [Fact]
    public void Floor_is_enforced_even_if_curve_is_lower()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.Apply([new FanCurve { ChannelId = "pump", Source = "cpu", Points = [new() { T = 30, P = 10 }, new() { T = 80, P = 100 }] }]);
        s.Tick(Snap(30), T0);
        Assert.Equal(FanRules.PumpMin, hw.Set_["pump"]);
    }

    [Fact]
    public void Ramp_down_is_smoothed_ramp_up_is_immediate()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.Apply([Curve("sys")]);
        s.Tick(Snap(80), T0);
        Assert.Equal(100, hw.Set_["sys"]);
        s.Tick(Snap(40), T0.AddSeconds(1));
        Assert.Equal(96, hw.Set_["sys"], 1);
        s.Tick(Snap(80), T0.AddSeconds(2));
        Assert.Equal(100, hw.Set_["sys"]);
    }

    [Fact]
    public void Write_error_releases_everything()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.Apply([Curve("sys")]);
        hw.Fail = true;
        var st = s.Tick(Snap(60), T0);
        Assert.Equal("bios", st.Mode);
        Assert.NotNull(st.LastError);
        Assert.True(hw.ReleaseAllCalls > 0);
        Assert.False(File.Exists(Marker));
    }

    [Fact]
    public void Leftover_marker_from_crash_releases_on_start()
    {
        Directory.CreateDirectory(_dir); File.WriteAllText(Marker, "x");
        var hw = new FakeHw();
        _ = new FanControlService(hw, Marker);
        Assert.Equal(1, hw.ReleaseAllCalls);
        Assert.False(File.Exists(Marker));
    }

    [Fact]
    public void Suspend_releases_and_resume_waits()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.Apply([Curve("sys")]);
        s.Tick(Snap(60), T0);
        s.Suspend();
        Assert.Empty(hw.Set_);
        s.Resume(T0.AddSeconds(100));
        s.Tick(Snap(60), T0.AddSeconds(105));
        Assert.Empty(hw.Set_);
        s.Tick(Snap(60), T0.AddSeconds(111));
        Assert.True(hw.Set_.ContainsKey("sys"));
    }

    [Fact]
    public void Shutdown_releases_and_removes_marker()
    {
        var hw = new FakeHw(); var s = new FanControlService(hw, Marker);
        s.Apply([Curve("sys")]);
        s.Tick(Snap(60), T0);
        s.Shutdown();
        Assert.Empty(hw.Set_);
        Assert.False(File.Exists(Marker));
    }
}
