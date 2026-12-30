using Rok1n.Core.Models;
using Rok1n.Core.Rgb;
using Xunit;

namespace Rok1n.Tests;

public class ReactionsTests
{
    private static SystemSnapshot S(double load = 10, double temp = 50, bool game = false) => new()
    {
        SystemId = "x", SystemName = "x", Timestamp = DateTimeOffset.UtcNow, Cpu = new CpuInfo { Load = load, PackageTemp = temp },
        ActiveSession = game ? new GameSessionInfo(1, "Test", null, DateTimeOffset.UtcNow, 60, null, null, "test") : null,
    };
    private static List<MotionEvent> Run(Reactions r, List<ReactionRule> rules, Func<double, SystemSnapshot> snap, double from, double to, double dt = 0.1)
    {
        var all = new List<MotionEvent>(); for (var t = from; t < to; t += dt) all.AddRange(r.Update(t, rules, snap(t), null, [], 230, 40, 100)); return all;
    }

    [Fact]
    public void Auslastung_mit_Glaettung_Hysterese_und_Abklingzeit()
    {
        var r = new Reactions(); var rules = Reactions.Defaults();
        // schwankt um die Schwelle: darf nur einmal auslösen (Hysterese 15 %)
        var ev = Run(r, rules, t => S(load: t < 2 ? 10 : 86 + 4 * Math.Sin(t * 3)), 0, 60);
        Assert.Single(ev, e => e.Kind == "cpu.load");
        // kurzer Ausreißer wird durch die Glättung (3 s) geschluckt
        var r2 = new Reactions(); var ev2 = Run(r2, rules, t => S(load: t is > 5 and < 5.5 ? 100 : 10), 0, 20);
        Assert.DoesNotContain(ev2, e => e.Kind == "cpu.load");
    }

    [Fact]
    public void Spielstart_wird_entprellt()
    {
        var r = new Reactions(); var rules = Reactions.Defaults();
        var ev = Run(r, rules, t => S(game: t is > 1 and < 2.5 || t > 5), 0, 12);   // kurzes Flackern (1,5 s) zählt nicht
        Assert.Single(ev, e => e.Kind == "game.start");
        Assert.DoesNotContain(ev, e => e.Kind == "game.end");
    }

    [Fact]
    public void Temperaturanstieg_und_Rueckkehr_aus_Energiesparmodus()
    {
        var r = new Reactions(); var rules = Reactions.Defaults();
        var ev = Run(r, rules, t => S(temp: t < 5 ? 50 : 62), 0, 20);
        Assert.Single(ev, e => e.Kind == "temp.rise");
        var after = r.Update(80, rules, S(temp: 62), null, [], 230, 40, 100);   // 60 s Pause
        Assert.Contains(after, e => e.Kind == "resume");
    }

    [Fact]
    public void Abgeschaltete_Regeln_loesen_nie_aus()
    {
        var r = new Reactions(); var rules = Reactions.Defaults().Select(x => { x.Enabled = false; return x; }).ToList();
        Assert.Empty(Run(r, rules, t => S(load: 100, temp: 50 + t, game: t > 3), 0, 30));
    }

    [Fact]
    public void Inaktivitaet_nach_eingestellter_Zeit()
    {
        var r = new Reactions(); var rules = Reactions.Defaults(); rules.First(x => x.Kind == "idle").Threshold = 1;   // 1 Minute
        r.Update(0, rules, S(), null, [new Effects.KeyHit(1, 1, "kb", 1, 0)], 0, 0, 0);
        r.Update(30, rules, S(), null, [], 0, 0, 0); Assert.False(r.Idle);
        for (var t = 30.0; t < 70; t += 1) r.Update(t, rules, S(), null, [], 0, 0, 0);
        Assert.True(r.Idle);
    }
}
