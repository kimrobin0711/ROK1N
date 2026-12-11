using Rok1n.Core.History;
using Rok1n.Core.Models;
using Rok1n.Core.Sensors;
using Rok1n.Core.Util;

namespace Rok1n.Core.Sessions;

/// <summary>
/// Erkennt Gaming-Sessions anhand des vom Sensor-Backend gelieferten Spielkandidaten
/// (Vordergrundprozess mit Frame-Präsentation bzw. Spielbibliothekspfad) und zeichnet Kennzahlen auf.
/// </summary>
public sealed class SessionTracker
{
    private readonly HistoryStore? _store;
    private readonly GamingSettings _settings;
    private GameCandidate? _pendingCandidate; private DateTimeOffset _pendingSince;
    private DateTimeOffset _lastSeen;
    private Active? _active;

    private sealed class Active
    {
        public long Id; public required GameCandidate Game; public DateTimeOffset Start;
        public readonly FrameTimeHistogram Frames = new();
        public double CpuLoadSum, GpuLoadSum, PowerSum; public int CpuN, GpuN, PowerN, Samples;
        public double? MaxCpuT, MaxGpuT; public double EnergyWh; public DateTimeOffset LastUpdate;
    }

    /// <summary>Unterhalb dieser Frame-Anzahl gelten 0,1%-Low-Werte als vorläufig.</summary>
    public const int MinFramesLow01 = 3000;
    private static double? R(double? v) => v is { } x ? Math.Round(x, 1) : null;

    public SessionTracker(HistoryStore? store, GamingSettings settings) { _store = store; _settings = settings; }

    public event EventHandler<SessionRecord>? SessionEnded;
    public bool IsGaming => _active is not null;

    public GameSessionInfo? Update(SensorFrame f, PowerInfo power, DateTimeOffset now, double dtSeconds)
    {
        if (!_settings.AutoDetect) { End(now); return null; }
        var cand = f.Game;
        if (cand is not null)
        {
            _lastSeen = now;
            if (_active is null)
            {
                if (_pendingCandidate?.Executable != cand.Executable) { _pendingCandidate = cand; _pendingSince = now; }
                else if ((now - _pendingSince).TotalSeconds >= 8) StartSession(cand, _pendingSince);
            }
            else if (!string.Equals(_active.Game.Executable, cand.Executable, StringComparison.OrdinalIgnoreCase))
            {
                End(now); _pendingCandidate = cand; _pendingSince = now;
            }
        }
        else
        {
            _pendingCandidate = null;
            if (_active is not null && (now - _lastSeen).TotalSeconds > 15) End(_lastSeen);
        }

        if (_active is not { } a) return null;
        a.Samples++;
        // Alle Frametimes des Spiels gehen in die Session-Verteilung ein (auch während kurzer Pausen gelieferte).
        if (f.Frames is { } fr && fr.ProcessId == a.Game.Pid) a.Frames.AddRange(fr.NewFrameTimes);
        if (f.Cpu?.Load is { } cl) { a.CpuLoadSum += cl; a.CpuN++; }
        if (f.Gpus.FirstOrDefault()?.Load is { } gl) { a.GpuLoadSum += gl; a.GpuN++; }
        var ct = f.Cpu?.PackageTemp; if (ct is not null) a.MaxCpuT = Math.Max(a.MaxCpuT ?? double.MinValue, ct.Value);
        var gt = f.Gpus.FirstOrDefault()?.Temp; if (gt is not null) a.MaxGpuT = Math.Max(a.MaxGpuT ?? double.MinValue, gt.Value);
        if (power.EstimatedTotalW is { } pw) { a.PowerSum += pw; a.PowerN++; if (dtSeconds is > 0 and <= 15) a.EnergyWh += pw * dtSeconds / 3600; }
        if ((now - a.LastUpdate).TotalSeconds >= 30) Persist(a, null);
        return new GameSessionInfo(a.Id, a.Game.DisplayName, a.Game.Executable, a.Start, (now - a.Start).TotalSeconds,
            R(a.Frames.AverageFps), a.PowerN > 0 ? a.EnergyWh : null, a.Game.Detection)
        {
            Low1 = R(a.Frames.LowFps(0.01)), Low01 = R(a.Frames.LowFps(0.001)), Frames = a.Frames.Count,
            LowsPreliminary = a.Frames.Count < MinFramesLow01
        };
    }

    private void StartSession(GameCandidate c, DateTimeOffset start)
    {
        _active = new Active { Game = c, Start = start, LastUpdate = start };
        if (_settings.RecordSessions && _store is not null)
            _active.Id = _store.StartSession(c.DisplayName, c.Executable, start, c.Detection);
        else _active.Id = -1;
    }

    private SessionRecord Persist(Active a, DateTimeOffset? end)
    {
        a.LastUpdate = DateTimeOffset.UtcNow;
        var rec = new SessionRecord(a.Id, a.Game.DisplayName, a.Game.Executable, a.Start.ToUnixTimeSeconds(), end?.ToUnixTimeSeconds(), a.Game.Detection,
            R(a.Frames.AverageFps), R(a.Frames.LowFps(0.01)), a.CpuN > 0 ? a.CpuLoadSum / a.CpuN : null, a.GpuN > 0 ? a.GpuLoadSum / a.GpuN : null,
            a.MaxCpuT, a.MaxGpuT, a.PowerN > 0 ? a.PowerSum / a.PowerN : null, a.PowerN > 0 ? a.EnergyWh : null, a.Samples)
        { Low01 = R(a.Frames.LowFps(0.001)), Frames = a.Frames.Count };
        if (a.Id > 0) _store?.UpdateSession(rec);
        return rec;
    }

    public void End(DateTimeOffset end)
    {
        if (_active is not { } a) return;
        _active = null;
        var rec = Persist(a, end);
        if ((end - a.Start).TotalSeconds < _settings.MinSessionSeconds)
        {
            if (a.Id > 0) _store?.DeleteSession(a.Id);
            return;
        }
        SessionEnded?.Invoke(this, rec);
    }
}
