using System.Buffers.Binary;
using System.Net.Sockets;
using System.Text;

namespace Rok1n.Core.Rgb;

/// <summary>
/// Minimaler Client für das dokumentierte OpenRGB-SDK-Protokoll (TCP, Standard 127.0.0.1:6742).
/// Verwendet Protokollversion 3 (ohne Segmente), die ältere und neuere Server unterstützen.
/// Schreibt nie dauerhaft in Geräte: kein SAVEMODE, nur Direct-Modus und Wiederherstellen des vorherigen Modus.
/// </summary>
public sealed class OpenRgbClient : IDisposable
{
    public const uint ClientProtocol = 3;
    private const int RequestControllerCount = 0, RequestControllerData = 1, RequestProtocolVersion = 40, SetClientName = 50, DeviceListUpdated = 100;
    private const int ResizeZoneId = 1000, UpdateLeds = 1050, SetCustomMode = 1100, UpdateMode = 1101;
    private const uint ModeFlagPerLed = 1 << 5, ModeFlagBrightness = 1 << 4, ModeFlagManualSave = 1 << 8, ModeFlagAutoSave = 1 << 9;

    private TcpClient? _tcp;
    private NetworkStream? _s;
    public uint Protocol { get; private set; }
    public uint ServerProtocol { get; private set; }
    public bool Connected => _tcp?.Connected == true;
    /// <summary>Der Server hat gemeldet, dass sich die Geräteliste geändert hat.</summary>
    public bool DevicesChanged { get; set; }

    public sealed class Controller
    {
        public int Index { get; init; }
        public int Type { get; init; }
        public string Name { get; init; } = "";
        public string Vendor { get; init; } = "";
        public string Description { get; init; } = "";
        public string Version { get; init; } = "";
        public string Serial { get; init; } = "";
        public string Location { get; init; } = "";
        public int ActiveMode { get; init; }
        public List<Mode> Modes { get; } = [];
        public List<RgbGeometry.ZoneInput> Zones { get; } = [];
        public List<string> LedNames { get; } = [];
        public Rgb[] Colors { get; init; } = [];
    }
    public sealed class Mode
    {
        public string Name { get; init; } = "";
        public uint Flags { get; init; }
        /// <summary>Rohdaten des Modus-Blocks (für eine exakte Wiederherstellung).</summary>
        public byte[] Raw { get; init; } = [];
        public bool PerLed => (Flags & ModeFlagPerLed) != 0;
        public bool Brightness => (Flags & ModeFlagBrightness) != 0;
        public bool Saves => (Flags & (ModeFlagManualSave | ModeFlagAutoSave)) != 0;
    }

    public void Connect(string host, int port, int timeoutMs = 1500)
    {
        Dispose();
        var tcp = new TcpClient { NoDelay = true, ReceiveTimeout = 3000, SendTimeout = 3000 };
        var task = tcp.ConnectAsync(host, port);
        if (!task.Wait(timeoutMs) || !tcp.Connected) { tcp.Dispose(); throw new IOException($"OpenRGB-SDK-Server unter {host}:{port} nicht erreichbar"); }
        _tcp = tcp; _s = tcp.GetStream();
        // Protokollversion aushandeln (Server ohne Antwort = Version 0)
        Send(0, RequestProtocolVersion, U32(ClientProtocol));
        try
        {
            var (_, id, data) = ReadPacket(1500);
            ServerProtocol = id == RequestProtocolVersion && data.Length >= 4 ? BinaryPrimitives.ReadUInt32LittleEndian(data) : 0;
        }
        catch (IOException) { ServerProtocol = 0; }
        Protocol = Math.Min(ServerProtocol, ClientProtocol);
        var name = Encoding.ASCII.GetBytes("RØK1N SYSTEM CONTROL\0".Replace("Ø", "O"));
        Send(0, SetClientName, name);
    }

    public int ControllerCount()
    {
        Send(0, RequestControllerCount, []);
        var data = Expect(RequestControllerCount);
        return (int)BinaryPrimitives.ReadUInt32LittleEndian(data);
    }

    public Controller ControllerData(int index)
    {
        Send((uint)index, RequestControllerData, Protocol > 0 ? U32(Protocol) : []);
        return Parse(index, Expect(RequestControllerData), Protocol);
    }

    public void SetDirect(int index) => Send((uint)index, SetCustomMode, []);

    /// <summary>Zonengröße in OpenRGB ändern (offizielle SDK-Anfrage; OpenRGB speichert die Größe selbst). Schreibt nichts ins Gerät.</summary>
    public void ResizeZone(int index, int zone, int size)
    {
        var buf = new byte[8];
        BinaryPrimitives.WriteInt32LittleEndian(buf, zone); BinaryPrimitives.WriteInt32LittleEndian(buf.AsSpan(4), size);
        Send((uint)index, ResizeZoneId, buf);
    }

    public void SetLeds(int index, ReadOnlySpan<Rgb> colors)
    {
        var size = 4 + 2 + colors.Length * 4;
        var buf = new byte[size];
        BinaryPrimitives.WriteUInt32LittleEndian(buf, (uint)size);
        BinaryPrimitives.WriteUInt16LittleEndian(buf.AsSpan(4), (ushort)colors.Length);
        for (int i = 0; i < colors.Length; i++) { var o = 6 + i * 4; buf[o] = colors[i].R; buf[o + 1] = colors[i].G; buf[o + 2] = colors[i].B; }
        Send((uint)index, UpdateLeds, buf);
    }

    /// <summary>Setzt einen Modus aus den beim Verbinden gelesenen Rohdaten – stellt den ursprünglichen Zustand wieder her.</summary>
    public void SetMode(int index, int modeIndex, byte[] rawMode)
    {
        var size = 4 + 4 + rawMode.Length;
        var buf = new byte[size];
        BinaryPrimitives.WriteUInt32LittleEndian(buf, (uint)size);
        BinaryPrimitives.WriteInt32LittleEndian(buf.AsSpan(4), modeIndex);
        rawMode.CopyTo(buf, 8);
        Send((uint)index, UpdateMode, buf);
    }

    /// <summary>Unaufgeforderte Meldungen des Servers abholen (z. B. „Geräteliste geändert“).</summary>
    public void Drain()
    {
        while (_tcp is { Available: >= 16 })
        {
            var (_, id, _) = ReadPacket(500);
            if (id == DeviceListUpdated) DevicesChanged = true;
        }
    }

    // ---------------------------------------------------------------------------------------------

    private static byte[] U32(uint v) { var b = new byte[4]; BinaryPrimitives.WriteUInt32LittleEndian(b, v); return b; }

    private void Send(uint dev, int id, byte[] data)
    {
        var s = _s ?? throw new IOException("Nicht verbunden");
        var h = new byte[16];
        "ORGB"u8.CopyTo(h);
        BinaryPrimitives.WriteUInt32LittleEndian(h.AsSpan(4), dev);
        BinaryPrimitives.WriteUInt32LittleEndian(h.AsSpan(8), (uint)id);
        BinaryPrimitives.WriteUInt32LittleEndian(h.AsSpan(12), (uint)data.Length);
        s.Write(h); if (data.Length > 0) s.Write(data);
    }

    private byte[] Expect(int id)
    {
        for (int i = 0; i < 50; i++)
        {
            var (_, pid, data) = ReadPacket(3000);
            if (pid == id) return data;
            if (pid == DeviceListUpdated) DevicesChanged = true;
        }
        throw new IOException("Keine passende Antwort vom OpenRGB-Server");
    }

    private (uint dev, int id, byte[] data) ReadPacket(int timeoutMs)
    {
        var s = _s ?? throw new IOException("Nicht verbunden");
        _tcp!.ReceiveTimeout = timeoutMs;
        var h = ReadExact(s, 16);
        if (h[0] != 'O' || h[1] != 'R' || h[2] != 'G' || h[3] != 'B') throw new IOException("Ungültige Antwort (kein OpenRGB-Paket)");
        var dev = BinaryPrimitives.ReadUInt32LittleEndian(h.AsSpan(4));
        var id = (int)BinaryPrimitives.ReadUInt32LittleEndian(h.AsSpan(8));
        var size = BinaryPrimitives.ReadUInt32LittleEndian(h.AsSpan(12));
        if (size > 16 * 1024 * 1024) throw new IOException("Antwort zu groß");
        return (dev, id, size == 0 ? [] : ReadExact(s, (int)size));
    }

    private static byte[] ReadExact(Stream s, int n)
    {
        var b = new byte[n]; var o = 0;
        try
        {
            while (o < n) { var r = s.Read(b, o, n - o); if (r <= 0) throw new IOException("Verbindung zu OpenRGB getrennt"); o += r; }
        }
        catch (IOException ex) when (ex.InnerException is SocketException { SocketErrorCode: SocketError.TimedOut }) { throw new IOException("Zeitüberschreitung bei OpenRGB", ex); }
        return b;
    }

    /// <summary>RGBController-Datenblock lesen (öffentlich für Tests).</summary>
    public static Controller Parse(int index, byte[] d, uint proto)
    {
        var r = new Reader(d);
        r.U32(); // data_size
        var type = r.I32();
        var name = r.Str();
        var vendor = proto >= 1 ? r.Str() : "";
        var desc = r.Str(); var ver = r.Str(); var serial = r.Str(); var loc = r.Str();
        var numModes = r.U16(); var active = r.I32();
        var modes = new List<Mode>();
        for (int i = 0; i < numModes; i++)
        {
            var start = r.Pos;
            var mname = r.Str(); r.I32(); var flags = r.U32(); r.U32(); r.U32();
            if (proto >= 3) { r.U32(); r.U32(); }
            r.U32(); r.U32(); r.U32();
            if (proto >= 3) r.U32();
            r.U32(); r.U32();
            var nc = r.U16(); r.Skip(nc * 4);
            modes.Add(new Mode { Name = mname, Flags = flags, Raw = d[start..r.Pos] });
        }
        var c = new Controller { Index = index, Type = type, Name = name, Vendor = vendor, Description = desc, Version = ver, Serial = serial, Location = loc, ActiveMode = active, Colors = [] };
        c.Modes.AddRange(modes);
        var numZones = r.U16();
        for (int i = 0; i < numZones; i++)
        {
            var zname = r.Str(); var ztype = r.I32(); var zmin = (int)r.U32(); var zmax = (int)r.U32(); var count = (int)r.U32();
            var mlen = r.U16(); int mw = 0, mh = 0; uint[]? map = null;
            if (mlen > 0)
            {
                mh = (int)r.U32(); mw = (int)r.U32();
                map = new uint[(mlen - 8) / 4];
                for (int k = 0; k < map.Length; k++) map[k] = r.U32();
            }
            if (proto >= 4) { var ns = r.U16(); for (int s = 0; s < ns; s++) { r.Str(); r.I32(); r.U32(); r.U32(); } }
            if (proto >= 5) r.U32();
            c.Zones.Add(new RgbGeometry.ZoneInput(zname, ztype switch { 0 => "single", 2 => "matrix", _ => "linear" }, count, mw, mh, map, zmin, zmax));
        }
        var numLeds = r.U16();
        for (int i = 0; i < numLeds; i++) { c.LedNames.Add(r.Str()); r.U32(); }
        var numColors = r.U16();
        var cols = new Rgb[numColors];
        for (int i = 0; i < numColors; i++) { cols[i] = new Rgb(r.U8(), r.U8(), r.U8()); r.U8(); }
        return new Controller
        {
            Index = c.Index, Type = c.Type, Name = c.Name, Vendor = c.Vendor, Description = c.Description, Version = c.Version, Serial = c.Serial, Location = c.Location,
            ActiveMode = c.ActiveMode, Colors = cols,
        }.With(c);
    }

    private sealed class Reader(byte[] d)
    {
        public int Pos;
        private ReadOnlySpan<byte> Take(int n) { if (Pos + n > d.Length) throw new InvalidDataException("OpenRGB-Datenblock zu kurz"); var s = d.AsSpan(Pos, n); Pos += n; return s; }
        public byte U8() => Take(1)[0];
        public ushort U16() => BinaryPrimitives.ReadUInt16LittleEndian(Take(2));
        public uint U32() => BinaryPrimitives.ReadUInt32LittleEndian(Take(4));
        public int I32() => BinaryPrimitives.ReadInt32LittleEndian(Take(4));
        public void Skip(int n) => Take(n);
        public string Str() { var n = U16(); var s = Take(n); return Encoding.UTF8.GetString(s).TrimEnd('\0'); }
    }

    public void Dispose()
    {
        try { _s?.Dispose(); } catch { }
        try { _tcp?.Dispose(); } catch { }
        _s = null; _tcp = null;
    }

    // ---------------- Zum Testen: Datenblöcke erzeugen (Gegenstück zu Parse) ----------------

    public static byte[] BuildMode(string name, uint flags, uint proto = ClientProtocol)
    {
        using var ms = new MemoryStream(); using var w = new BinaryWriter(ms);
        Str(w, name); w.Write(0); w.Write(flags); w.Write(0u); w.Write(0u);
        if (proto >= 3) { w.Write(0u); w.Write(100u); }
        w.Write(0u); w.Write(0u); w.Write(0u);
        if (proto >= 3) w.Write(100u);
        w.Write(0u); w.Write(0u); w.Write((ushort)0);
        return ms.ToArray();
    }

    public static byte[] BuildController(int type, string name, string vendor, IReadOnlyList<(string name, uint flags)> modes, int active,
        IReadOnlyList<(string name, int type, int count, int mw, int mh, uint[]? map)> zones, IReadOnlyList<string> ledNames, uint proto = ClientProtocol)
    {
        using var ms = new MemoryStream(); using var w = new BinaryWriter(ms);
        w.Write(0u); w.Write(type); Str(w, name); if (proto >= 1) Str(w, vendor); Str(w, "Test"); Str(w, "1.0"); Str(w, "SN"); Str(w, "HID: /dev/test");
        w.Write((ushort)modes.Count); w.Write(active);
        foreach (var m in modes) w.Write(BuildMode(m.name, m.flags, proto));
        w.Write((ushort)zones.Count);
        foreach (var z in zones)
        {
            Str(w, z.name); w.Write(z.type); w.Write((uint)z.count); w.Write((uint)z.count); w.Write((uint)z.count);
            if (z.map is null) w.Write((ushort)0);
            else { w.Write((ushort)(z.map.Length * 4 + 8)); w.Write((uint)z.mh); w.Write((uint)z.mw); foreach (var v in z.map) w.Write(v); }
            if (proto >= 4) w.Write((ushort)0);
            if (proto >= 5) w.Write(0u);
        }
        w.Write((ushort)ledNames.Count); foreach (var l in ledNames) { Str(w, l); w.Write(0u); }
        w.Write((ushort)ledNames.Count); foreach (var _ in ledNames) w.Write(0x00FF0000u);
        var b = ms.ToArray(); BinaryPrimitives.WriteUInt32LittleEndian(b, (uint)b.Length);
        return b;
    }
    private static void Str(BinaryWriter w, string s) { var b = Encoding.UTF8.GetBytes(s + "\0"); w.Write((ushort)b.Length); w.Write(b); }
}

internal static class OpenRgbControllerExt
{
    public static OpenRgbClient.Controller With(this OpenRgbClient.Controller target, OpenRgbClient.Controller src)
    {
        target.Modes.AddRange(src.Modes); target.Zones.AddRange(src.Zones); target.LedNames.AddRange(src.LedNames);
        return target;
    }
}
