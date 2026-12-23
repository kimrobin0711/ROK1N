namespace Rok1n.Core.Util;

/// <summary>
/// Standby/Ruhezustand: Zeitmessungen, die über ein Einschlafen hinweg laufen, enthalten die Schlafdauer
/// und sind keine echten Hänger. Die Desktop-App meldet Suspend/Resume hierher.
/// </summary>
public static class PowerEvents
{
    private static long _lastSuspendTicks, _lastResumeTicks;
    public static event EventHandler? Suspending, Resuming;
    public static void Suspended() { Interlocked.Exchange(ref _lastSuspendTicks, DateTime.UtcNow.Ticks); try { Suspending?.Invoke(null, EventArgs.Empty); } catch { } }
    public static void Resumed() { Interlocked.Exchange(ref _lastResumeTicks, DateTime.UtcNow.Ticks); try { Resuming?.Invoke(null, EventArgs.Empty); } catch { } }

    /// <summary>true, wenn seit <paramref name="startUtc"/> ein Standby begonnen oder geendet hat.</summary>
    public static bool SpannedSleep(DateTime startUtc) =>
        Interlocked.Read(ref _lastSuspendTicks) >= startUtc.Ticks || Interlocked.Read(ref _lastResumeTicks) >= startUtc.Ticks;
}
