using System.Net.NetworkInformation;
using System.Net.Sockets;
using Rok1n.Core.Models;

namespace Rok1n.Sensors.Windows;

/// <summary>Netzwerkdurchsatz über Interface-Zähler (ohne Adminrechte) und Latenz/Paketverlust per ICMP-Ping.</summary>
internal sealed class NetworkReader : IDisposable
{
    private readonly Dictionary<string, (long rx, long tx, DateTime t)> _last = new();
    private double _sessionDown, _sessionUp;
    private readonly Pinger _pinger;

    public NetworkReader(string pingTarget) { _pinger = new Pinger(pingTarget); }
    public void SetTarget(string target) => _pinger.Target = target;

    public NetworkInfo Read()
    {
        var adapters = new List<NetworkAdapter>();
        double down = 0, up = 0;
        var now = DateTime.UtcNow;
        foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
            if (ni.Description.Contains("Virtual", StringComparison.OrdinalIgnoreCase) || ni.Description.Contains("Hyper-V", StringComparison.OrdinalIgnoreCase)
                || ni.Description.Contains("Filter", StringComparison.OrdinalIgnoreCase) || ni.Description.Contains("WAN Miniport", StringComparison.OrdinalIgnoreCase)) continue;
            IPInterfaceStatistics st;
            try { st = ni.GetIPStatistics(); } catch { continue; }
            double? dps = null, ups = null;
            if (_last.TryGetValue(ni.Id, out var l))
            {
                var dt = (now - l.t).TotalSeconds;
                if (dt > 0.05)
                {
                    dps = Math.Max(0, (st.BytesReceived - l.rx) / dt);
                    ups = Math.Max(0, (st.BytesSent - l.tx) / dt);
                    _sessionDown += Math.Max(0, st.BytesReceived - l.rx); _sessionUp += Math.Max(0, st.BytesSent - l.tx);
                }
            }
            _last[ni.Id] = (st.BytesReceived, st.BytesSent, now);
            var isUp = ni.OperationalStatus == OperationalStatus.Up;
            if (isUp) { down += dps ?? 0; up += ups ?? 0; }
            string? ip = null;
            try { ip = ni.GetIPProperties().UnicastAddresses.FirstOrDefault(a => a.Address.AddressFamily == AddressFamily.InterNetwork)?.Address.ToString(); } catch { }
            var kind = ni.NetworkInterfaceType switch
            {
                NetworkInterfaceType.Wireless80211 => "Wireless",
                NetworkInterfaceType.Ethernet or NetworkInterfaceType.GigabitEthernet or NetworkInterfaceType.FastEthernetT => "Ethernet",
                _ => ni.NetworkInterfaceType.ToString()
            };
            adapters.Add(new NetworkAdapter(ni.Name, ni.Description, kind, isUp && ni.Speed > 0 ? ni.Speed / 1e6 : null, dps is null ? null : Math.Round(dps.Value), ups is null ? null : Math.Round(ups.Value), isUp, ip));
        }
        var (lat, jit, loss) = _pinger.Stats();
        return new NetworkInfo
        {
            DownBps = Math.Round(down), UpBps = Math.Round(up), LatencyMs = lat, JitterMs = jit, PacketLoss = loss, PingTarget = _pinger.Target,
            SessionDownBytes = _sessionDown, SessionUpBytes = _sessionUp,
            Adapters = adapters.OrderByDescending(a => a.IsUp).ThenByDescending(a => a.DownBps ?? 0).ToList()
        };
    }

    public void Dispose() => _pinger.Dispose();

    /// <summary>Ping alle 2 s auf eigenem Thread; die letzten 30 Ergebnisse ergeben Latenz, Jitter und Verlust.</summary>
    private sealed class Pinger : IDisposable
    {
        private readonly Queue<double?> _results = new();
        private readonly Timer _timer;
        private readonly object _l = new();
        private int _busy;
        public string Target { get; set; }

        public Pinger(string target)
        {
            Target = target;
            _timer = new Timer(_ => Run(), null, 500, 2000);
        }

        private void Run()
        {
            if (Interlocked.Exchange(ref _busy, 1) == 1) return;
            try
            {
                using var p = new Ping();
                var r = p.Send(Target, 1000);
                lock (_l) { _results.Enqueue(r.Status == IPStatus.Success ? r.RoundtripTime : null); while (_results.Count > 30) _results.Dequeue(); }
            }
            catch { lock (_l) { _results.Enqueue(null); while (_results.Count > 30) _results.Dequeue(); } }
            finally { Interlocked.Exchange(ref _busy, 0); }
        }

        public (double? latency, double? jitter, double? loss) Stats()
        {
            lock (_l)
            {
                if (_results.Count < 3) return (null, null, null);
                var ok = _results.Where(x => x is not null).Select(x => x!.Value).ToList();
                var loss = Math.Round((1 - ok.Count / (double)_results.Count) * 100, 1);
                if (ok.Count == 0) return (null, null, loss);
                var recent = ok.TakeLast(5).ToList();
                double? jitter = ok.Count > 1 ? Math.Round(ok.Zip(ok.Skip(1), (a, b) => Math.Abs(a - b)).Average(), 1) : null;
                return (Math.Round(recent.Average(), 1), jitter, loss);
            }
        }

        public void Dispose() => _timer.Dispose();
    }
}
