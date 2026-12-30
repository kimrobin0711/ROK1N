using System.Runtime.InteropServices;
using Rok1n.Core.Rgb;

namespace Rok1n.Desktop;

/// <summary>
/// Tastendrücke für reaktive Lichteffekte über Raw Input (kein Tastatur-Hook, keine Injektion in andere Programme).
/// Nur aktiv, wenn reaktive Effekte eingeschaltet sind. Weitergegeben wird ausschließlich die Tasten-POSITION
/// (Scancode → z. B. „W“) an die Licht-Engine im selben Prozess – kein Text, keine Speicherung, keine Übertragung.
/// </summary>
internal sealed class RawKeyboard : NativeWindow, IDisposable
{
    private const int WM_INPUT = 0x00FF, RIDEV_INPUTSINK = 0x00000100, RIDEV_REMOVE = 0x00000001, RID_INPUT = 0x10000003, RIM_TYPEKEYBOARD = 1;
    private readonly Func<AmbientEngine?> _engine;
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 2000 };
    private readonly HashSet<int> _down = [];
    private bool _registered;

    [StructLayout(LayoutKind.Sequential)]
    private struct RAWINPUTDEVICE { public ushort UsagePage, Usage; public int Flags; public IntPtr Target; }
    [DllImport("user32.dll", SetLastError = true)] private static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] devices, int count, int size);
    [DllImport("user32.dll")] private static extern int GetRawInputData(IntPtr hRawInput, int command, IntPtr data, ref int size, int headerSize);

    public RawKeyboard(Func<AmbientEngine?> engine, Func<bool> enabled)
    {
        _engine = engine;
        CreateHandle(new CreateParams { Caption = "RØK1N Raw Input", ExStyle = 0x80 /* WS_EX_TOOLWINDOW */ });
        _timer.Tick += (_, _) => Set(enabled());
        _timer.Start();
    }

    private void Set(bool on)
    {
        if (on == _registered) return;
        var dev = new[] { new RAWINPUTDEVICE { UsagePage = 0x01, Usage = 0x06, Flags = on ? RIDEV_INPUTSINK : RIDEV_REMOVE, Target = on ? Handle : IntPtr.Zero } };
        if (RegisterRawInputDevices(dev, 1, Marshal.SizeOf<RAWINPUTDEVICE>())) { _registered = on; _down.Clear(); Rok1n.Core.Util.Log.Info(on ? "Reaktive Tasteneffekte: Tastenpositionen werden ausgewertet" : "Reaktive Tasteneffekte aus"); }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_INPUT && _registered)
        {
            try { OnInput(m.LParam); } catch { }
        }
        base.WndProc(ref m);
    }

    private void OnInput(IntPtr lParam)
    {
        var headerSize = IntPtr.Size == 8 ? 24 : 16;
        int size = 0;
        GetRawInputData(lParam, RID_INPUT, IntPtr.Zero, ref size, headerSize);
        if (size <= 0 || size > 256) return;
        var buf = Marshal.AllocHGlobal(size);
        try
        {
            if (GetRawInputData(lParam, RID_INPUT, buf, ref size, headerSize) != size) return;
            if (Marshal.ReadInt32(buf) != RIM_TYPEKEYBOARD) return;
            int make = (ushort)Marshal.ReadInt16(buf, headerSize), flags = (ushort)Marshal.ReadInt16(buf, headerSize + 2);
            var ext = (flags & 2) != 0; var up = (flags & 1) != 0;
            if ((flags & 4) != 0) return;               // E1 (Pause) ignorieren
            var id = make | (ext ? 0x100 : 0);
            if (up) { _down.Remove(id); return; }
            if (!_down.Add(id)) return;                 // automatische Wiederholung beim Halten ignorieren
            if (KeyNames.FromScanCode(make, ext) is { } name) _engine()?.KeyPress(name);
        }
        finally { Marshal.FreeHGlobal(buf); }
    }

    public void Dispose()
    {
        _timer.Dispose();
        try { Set(false); } catch { }
        DestroyHandle();
    }
}
