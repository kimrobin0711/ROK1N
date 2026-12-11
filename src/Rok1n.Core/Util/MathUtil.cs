namespace Rok1n.Core.Util;

public static class MathUtil
{
    public static double Ramp(double value, double start, double end, double max)
    {
        if (end <= start) return value >= end ? max : 0;
        var t = (value - start) / (end - start);
        return Math.Clamp(t, 0, 1) * max;
    }

    public static double? Max(IEnumerable<double?> values)
    {
        double? m = null;
        foreach (var v in values)
            if (v is { } x && !double.IsNaN(x) && (m is null || x > m)) m = x;
        return m;
    }

    public static double? Sum(params double?[] values)
    {
        double? s = null;
        foreach (var v in values) if (v is { } x && !double.IsNaN(x)) s = (s ?? 0) + x;
        return s;
    }

    public static double? Clean(double? v) => v is { } x && (double.IsNaN(x) || double.IsInfinity(x)) ? null : v;

    public static double Percentile(IReadOnlyList<double> sortedAscending, double p)
    {
        if (sortedAscending.Count == 0) return double.NaN;
        var idx = (sortedAscending.Count - 1) * p;
        var lo = (int)Math.Floor(idx); var hi = (int)Math.Ceiling(idx);
        return lo == hi ? sortedAscending[lo] : sortedAscending[lo] + (sortedAscending[hi] - sortedAscending[lo]) * (idx - lo);
    }
}
