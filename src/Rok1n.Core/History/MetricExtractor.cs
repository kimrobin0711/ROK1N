using Rok1n.Core.Models;
using static Rok1n.Core.Util.MathUtil;

namespace Rok1n.Core.History;

/// <summary>Bestimmt, welche Kennzahlen historisch gespeichert werden. Fehlende Werte werden nicht gespeichert.</summary>
public static class MetricExtractor
{
    public static readonly IReadOnlyDictionary<string, (string Label, string Unit)> Catalog = new Dictionary<string, (string, string)>
    {
        ["cpu.load"] = ("CPU-Auslastung", "%"),
        ["cpu.temp"] = ("CPU-Temperatur", "°C"),
        ["cpu.power"] = ("CPU-Leistung", "W"),
        ["cpu.clock"] = ("CPU-Takt (max.)", "MHz"),
        ["gpu.load"] = ("GPU-Auslastung", "%"),
        ["gpu.temp"] = ("GPU-Temperatur", "°C"),
        ["gpu.hotspot"] = ("GPU-Hotspot", "°C"),
        ["gpu.memtemp"] = ("VRAM-Temperatur", "°C"),
        ["gpu.power"] = ("GPU-Leistung", "W"),
        ["gpu.clock"] = ("GPU-Takt", "MHz"),
        ["gpu.vram"] = ("VRAM belegt", "MB"),
        ["gpu.fan"] = ("GPU-Lüfter", "RPM"),
        ["ram.load"] = ("RAM-Auslastung", "%"),
        ["ram.used"] = ("RAM belegt", "MB"),
        ["net.down"] = ("Download", "B/s"),
        ["net.up"] = ("Upload", "B/s"),
        ["net.latency"] = ("Latenz", "ms"),
        ["net.loss"] = ("Paketverlust", "%"),
        ["fps"] = ("FPS", "fps"),
        ["fps.low1"] = ("1% Low", "fps"),
        ["frametime"] = ("Frametime", "ms"),
        ["power.measured"] = ("Gemessene Leistung (CPU+GPU)", "W"),
        ["power.est"] = ("Gesamtverbrauch (Schätzung)", "W"),
        ["storage.temp"] = ("Laufwerkstemperatur (max.)", "°C"),
        ["storage.read"] = ("Laufwerke lesen", "B/s"),
        ["storage.write"] = ("Laufwerke schreiben", "B/s"),
        ["board.temp"] = ("Mainboard-Temperatur (max.)", "°C"),
        ["health"] = ("Health-Score", "pts"),
    };

    public static Dictionary<string, double> Extract(SystemSnapshot s)
    {
        var d = new Dictionary<string, double>(32);
        void Put(string k, double? v) { if (Clean(v) is { } x) d[k] = x; }

        Put("cpu.load", s.Cpu?.Load);
        Put("cpu.temp", s.Cpu?.PackageTemp ?? Max(s.Cpu?.Cores.Select(c => c.Temp) ?? []));
        Put("cpu.power", s.Cpu?.Power);
        Put("cpu.clock", s.Cpu?.MaxClock);
        var g = s.Gpus.FirstOrDefault();
        Put("gpu.load", g?.Load);
        Put("gpu.temp", g?.Temp);
        Put("gpu.hotspot", g?.HotspotTemp);
        Put("gpu.memtemp", g?.MemoryTemp);
        Put("gpu.power", g?.Power);
        Put("gpu.clock", g?.CoreClock);
        Put("gpu.vram", g?.MemoryUsedMb);
        Put("gpu.fan", Max(g?.Fans.Select(f => f.Rpm) ?? []));
        Put("ram.load", s.Memory?.Load);
        Put("ram.used", s.Memory?.UsedMb);
        Put("net.down", s.Network?.DownBps);
        Put("net.up", s.Network?.UpBps);
        Put("net.latency", s.Network?.LatencyMs);
        Put("net.loss", s.Network?.PacketLoss);
        if (s.Frames is { Available: true }) { Put("fps", s.Frames.Fps); Put("fps.low1", s.Frames.Low1); Put("frametime", s.Frames.FrameTimeMs); }
        Put("power.measured", s.Power?.MeasuredW);
        Put("power.est", s.Power?.EstimatedTotalW);
        Put("storage.temp", Max(s.Storage.Select(x => x.Temp)));
        if (s.Storage.Any(x => x.ReadBps is not null)) Put("storage.read", s.Storage.Sum(x => x.ReadBps ?? 0));
        if (s.Storage.Any(x => x.WriteBps is not null)) Put("storage.write", s.Storage.Sum(x => x.WriteBps ?? 0));
        Put("board.temp", Max(s.Board?.Temps.Select(x => x.Value) ?? []));
        if (s.Health is not null) d["health"] = s.Health.Score;
        return d;
    }
}
