using System.Runtime.InteropServices;

namespace Rok1n.Desktop;

internal static class Native
{
    public const int GWL_EXSTYLE = -20;
    public const int WS_EX_TRANSPARENT = 0x20, WS_EX_LAYERED = 0x80000, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000;
    public const int WM_HOTKEY = 0x0312;
    public const uint MOD_ALT = 1, MOD_CONTROL = 2, MOD_SHIFT = 4, MOD_WIN = 8, MOD_NOREPEAT = 0x4000;

    [DllImport("user32.dll", SetLastError = true)] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll", SetLastError = true)] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    /// <summary>Dunkle Titelleiste (Windows 11) + Rahmenfarbe Schwarz.</summary>
    public static void DarkTitleBar(IntPtr hwnd)
    {
        int on = 1; DwmSetWindowAttribute(hwnd, 20, ref on, sizeof(int));
        int black = 0x000000; DwmSetWindowAttribute(hwnd, 34, ref black, sizeof(int)); // Rahmen
        DwmSetWindowAttribute(hwnd, 35, ref black, sizeof(int)); // Titelleiste
    }

    public static (uint mods, uint vk)? ParseHotkey(string s)
    {
        uint mods = 0; uint vk = 0;
        foreach (var part in s.Split('+', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            switch (part.ToLowerInvariant())
            {
                case "ctrl": case "strg": mods |= MOD_CONTROL; break;
                case "alt": mods |= MOD_ALT; break;
                case "shift": case "umschalt": mods |= MOD_SHIFT; break;
                case "win": mods |= MOD_WIN; break;
                default:
                    if (Enum.TryParse<Keys>(part, true, out var k)) vk = (uint)k;
                    break;
            }
        }
        return vk == 0 ? null : (mods | MOD_NOREPEAT, vk);
    }
}
