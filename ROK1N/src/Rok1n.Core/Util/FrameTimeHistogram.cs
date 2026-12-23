namespace Rok1n.Core.Util;

/// <summary>
/// Frametime-Verteilung einer ganzen Session mit fester Auflösung (0,05 ms bis 250 ms, darüber Überlauf mit Einzelwerten).
/// Speicherbedarf konstant (~40 KB), unabhängig von der Sessiondauer. Perzentile auf ±0,025 ms genau.
/// </summary>
public sealed class FrameTimeHistogram
{
    public const double BinMs = 0.05, MaxMs = 250;
    private readonly int[] _bins = new int[(int)(MaxMs / BinMs)];
    private readonly List<double> _overflow = new();
    public long Count { get; private set; }
    public double TotalMs { get; private set; }
    public double MaxFrameMs { get; private set; }

    public void Add(double ms)
    {
        if (ms <= 0 || double.IsNaN(ms)) return;
        Count++; TotalMs += ms; if (ms > MaxFrameMs) MaxFrameMs = ms;
        if (ms >= MaxMs) { if (_overflow.Count < 100_000) _overflow.Add(ms); return; }
        _bins[(int)(ms / BinMs)]++;
    }

    public void AddRange(IEnumerable<double> ms) { foreach (var m in ms) Add(m); }

    /// <summary>Mittlere FPS über die gesamte Zeit = Frames / Sekunden (nicht Mittel der FPS-Werte).</summary>
    public double? AverageFps => Count > 0 && TotalMs > 0 ? Count / (TotalMs / 1000) : null;

    /// <summary>Frametime-Perzentil (Nearest-Rank) in ms.</summary>
    public double? Percentile(double p)
    {
        if (Count == 0) return null;
        var rank = (long)Math.Ceiling(p * Count);
        if (rank < 1) rank = 1;
        long cum = 0;
        for (int i = 0; i < _bins.Length; i++)
        {
            cum += _bins[i];
            if (cum >= rank) return (i + 0.5) * BinMs;
        }
        var sorted = _overflow.OrderBy(x => x).ToList();
        var idx = (int)Math.Min(sorted.Count - 1, rank - cum - 1);
        return sorted.Count > 0 ? sorted[Math.Max(0, idx)] : MaxMs;
    }

    /// <summary>1% Low bzw. 0,1% Low als FPS = 1000 / P99 bzw. P99,9 der Frametimes.</summary>
    public double? LowFps(double fraction) => Percentile(1 - fraction) is { } ms && ms > 0 ? 1000 / ms : null;
}
