using System.Diagnostics;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Rok1n.Core.Models;
using Rok1n.Sensors.Windows;
using Rok1n.Server;

namespace Rok1n.Desktop;

/// <summary>Lebenszyklus der Desktop-App: Dienst, Tray, Fenster, Hotkeys, Benachrichtigungen.</summary>
public sealed class DesktopApp : ApplicationContext
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public Rok1nHost Host { get; }
    private RawKeyboard? _rawKeys;
    public DesktopSettings Settings { get; }
    public CoreWebView2Environment? WebEnvironment { get; private set; }
    public Icon AppIcon { get; }
    public bool DevTools { get; }
    public bool Portable { get; }
    private readonly string _dataDir;
    private readonly NotifyIcon _tray;
    private readonly HotkeyWindow _hotkeys;
    private readonly SynchronizationContext _ui;
    private WebForm? _main, _overlay, _stealth, _cinema, _panel;
    private bool _mainAfterImmersive;
    private readonly Dictionary<string, DateTimeOffset> _lastNotified = new();
    private bool _exiting;

    public DesktopApp(string dataDir, bool portable, bool startHidden, bool devTools)
    {
        _dataDir = dataDir; Portable = portable; DevTools = devTools;
        _ui = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
        using (var s = typeof(DesktopApp).Assembly.GetManifestResourceStream("Rok1n.Desktop.rok1n.ico"))
            AppIcon = s is null ? SystemIcons.Application : new Icon(s);
        Settings = DesktopSettings.Load(dataDir);

        // Tokens entfernter Systeme per DPAPI (Benutzerkonto) verschlüsseln.
        Host = new Rok1nHost(new Rok1nHostOptions
        {
            DataDirectory = dataDir,
            SourceFactory = () => new WindowsSensorSource(),
            WebRoot = Path.Combine(AppContext.BaseDirectory, "wwwroot"),
            Protect = t => Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(t), null, DataProtectionScope.CurrentUser)),
            Unprotect = t => Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(t), null, DataProtectionScope.CurrentUser)),
            OnLanChanged = (lan, _) => Firewall.Apply(lan),
            StartFanWatchdog = FanWatchdog.Start,
            AudioFactory = () => new Rok1n.Sensors.Windows.WasapiAudioCapture(),
            ScreenFactory = () => new Rok1n.Sensors.Windows.GdiScreenCapture(),
        });
        Host.Engine.Alerts.AlertRaised += (_, a) => _ui.Post(_ => Notify(a), null);
        // Nach Standby/Ruhezustand sofort neu messen (die Engine erkennt die Lücke selbst und schreibt nichts fort).
        Microsoft.Win32.SystemEvents.PowerModeChanged += (_, e) =>
        {
            if (e.Mode == Microsoft.Win32.PowerModes.Resume) { Rok1n.Core.Util.PowerEvents.Resumed(); Rok1n.Core.Util.Log.Info("Windows meldet: Fortsetzen nach Standby"); Host.Engine.Wake(); }
            else if (e.Mode == Microsoft.Win32.PowerModes.Suspend) { Rok1n.Core.Util.PowerEvents.Suspended(); Rok1n.Core.Util.Log.Info("Windows meldet: Wechsel in Standby"); }
        };
        Host.Restarted += (_, _) => _ui.Post(_ => { foreach (var f in Forms()) f.Navigate(); }, null);

        _tray = new NotifyIcon { Icon = AppIcon, Text = "RØK1N // SYSTEM CONTROL", Visible = true, ContextMenuStrip = BuildMenu() };
        _tray.DoubleClick += (_, _) => ShowMain();

        _hotkeys = new HotkeyWindow();
        RegisterHotkeys();

        _ = StartAsync(startHidden || Settings.StartMinimized);
    }

    private async Task StartAsync(bool hidden)
    {
        try { await Host.StartAsync(); try { _rawKeys = new RawKeyboard(() => Host.Ambient, () => Host.Store.Settings.Ambient.ReactiveKeys && Host.Ambient is not null); } catch (Exception rex) { Rok1n.Core.Util.Log.Warn("Raw Input: " + rex.Message); } }
        catch (Exception ex)
        {
            MessageBox.Show($"Der RØK1N-Dienst konnte nicht gestartet werden:\n{ex.Message}", "RØK1N", MessageBoxButtons.OK, MessageBoxIcon.Error);
            ExitApp(); return;
        }
        try
        {
            // Eigener Ordner für den Admin-Start: WebView2 kann einen Datenordner nicht gleichzeitig mit und ohne Adminrechte nutzen
            // (sonst E_ABORT beim Wechsel „Mit Adminrechten neu starten“, solange die alten Browserprozesse noch laufen).
            WebEnvironment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(_dataDir, Environment.IsPrivilegedProcess ? "webview-admin" : "webview"),
                new CoreWebView2EnvironmentOptions("--disable-features=msSmartScreenProtection --enable-features=OverlayScrollbar"));
        }
        catch (Exception ex) { WebViewMissing(ex); return; }
        // Immersive Mode beim Start: statt des Hauptfensters direkt das randlose Vollbild (nicht beim minimierten Autostart)
        if (!hidden && Settings.ImmersiveOnStart) { OpenCinema(); _mainAfterImmersive = true; }
        else if (!hidden) ShowMain();
        if (Settings.OverlayVisible) SetOverlay(true);
        if (Settings.PanelVisible) SetPanel(true);
        if (Settings.StealthVisible) SetStealth(true);
    }

    public void WebViewMissing(Exception? ex)
    {
        if (ex is System.Runtime.InteropServices.COMException { HResult: unchecked((int)0x80004004) })
        {
            MessageBox.Show("Die Oberfläche konnte nicht starten, weil noch eine andere RØK1N-Instanz die Anzeige belegt (E_ABORT).\n\n" +
                "RØK1N läuft im Hintergrund weiter (Tray → Im Browser öffnen). Abhilfe: RØK1N über das Tray-Symbol beenden und neu starten.",
                "RØK1N", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        var r = MessageBox.Show("Die Microsoft Edge WebView2-Laufzeit fehlt oder konnte nicht gestartet werden. Unter Windows 11 ist sie normalerweise vorinstalliert.\n\n" +
            "Jetzt die Download-Seite öffnen? RØK1N läuft im Hintergrund weiter und ist über den Browser erreichbar (Tray → Im Browser öffnen).\n\n" + ex?.Message,
            "RØK1N", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
        if (r == DialogResult.Yes) OpenExternal("https://developer.microsoft.com/microsoft-edge/webview2/");
    }

    private IEnumerable<WebForm> Forms() => new[] { _main, _overlay, _stealth, _cinema, _panel }.Where(f => f is { IsDisposed: false })!;

    // ---------------- Fenster ----------------
    public void ShowMain()
    {
        if (_main is null || _main.IsDisposed)
        {
            _main = new MainForm(this);
            _main.FormClosed += (_, _) => _main = null;
        }
        _main.TopMost = Settings.AlwaysOnTop;
        _main.Show();
        if (_main.WindowState == FormWindowState.Minimized) _main.WindowState = FormWindowState.Normal;
        _main.Activate();
    }

    public void ToggleMain()
    {
        if (_main is { Visible: true, IsDisposed: false } && _main.WindowState != FormWindowState.Minimized) _main.Hide(); else ShowMain();
    }

    public void SetOverlay(bool on)
    {
        Settings.OverlayVisible = on; Settings.Save();
        if (on)
        {
            if (_overlay is null || _overlay.IsDisposed) { _overlay = new OverlayForm(this); _overlay.FormClosed += (_, _) => _overlay = null; }
            ((OverlayForm)_overlay).ApplyClickThrough(Settings.OverlayClickThrough);
            _overlay.Show();
        }
        else _overlay?.Close();
        BroadcastState();
    }

    public void SetStealth(bool on)
    {
        Settings.StealthVisible = on; Settings.Save();
        if (on)
        {
            if (_stealth is null || _stealth.IsDisposed) { _stealth = new StealthForm(this); _stealth.FormClosed += (_, _) => { _stealth = null; if (!_exiting) { Settings.StealthVisible = false; Settings.Save(); BroadcastState(); } }; }
            _stealth.Show();
        }
        else _stealth?.Close();
        BroadcastState();
    }

    public void OpenCinema()
    {
        _cinema?.Close();
        var screens = Screen.AllScreens;
        var screen = screens[Math.Clamp(Settings.CinemaScreen, 0, screens.Length - 1)];
        _cinema = new CinemaForm(this, screen);
        _cinema.FormClosed += (_, _) =>
        {
            _cinema = null;
            // Wurde direkt im Immersive Mode gestartet, öffnet Esc danach das normale Dashboard
            if (_mainAfterImmersive && !_exiting) { _mainAfterImmersive = false; ShowMain(); }
        };
        _cinema.Show();
    }

    /// <summary>Sensor-Panel auf dem gewählten Bildschirm; ohne Wahl der erste hochkant gedrehte, sonst der letzte Bildschirm.</summary>
    public void SetPanel(bool on)
    {
        Settings.PanelVisible = on; Settings.Save();
        if (!on) { var p = _panel; _panel = null; p?.Close(); BroadcastState(); return; }
        _panel?.Close();
        var screens = Screen.AllScreens;
        var idx = Settings.PanelScreen;
        if (idx < 0 || idx >= screens.Length)
        {
            idx = Array.FindIndex(screens, sc => sc.Bounds.Height > sc.Bounds.Width);
            if (idx < 0) idx = screens.Length - 1;
        }
        var form = new PanelForm(this, screens[idx]);
        form.FormClosed += (_, _) =>
        {
            if (_panel != form) return;
            _panel = null;
            if (!_exiting) { Settings.PanelVisible = false; Settings.Save(); BroadcastState(); }
        };
        _panel = form;
        form.Show();
        BroadcastState();
    }

    public void ToggleCinema() { if (_cinema is { IsDisposed: false }) _cinema.Close(); else OpenCinema(); }

    // ---------------- Brücke zur Weboberfläche ----------------
    public void HandleMessage(WebForm from, JsonElement m)
    {
        var cmd = m.TryGetProperty("cmd", out var c) ? c.GetString() : null;
        bool B() => m.TryGetProperty("value", out var v) && v.ValueKind == JsonValueKind.True;
        switch (cmd)
        {
            case "getState": break;
            case "autostart": DesktopSettings.SetAutostartMode(B() ? "normal" : "off"); break;
            case "autostartMode":
                if (m.TryGetProperty("value", out var am) && am.GetString() is "off" or "normal" or "admin")
                {
                    var err = DesktopSettings.SetAutostartMode(am.GetString()!);
                    if (err is not null) _tray.ShowBalloonTip(5000, "RØK1N", "Autostart: " + err, ToolTipIcon.Warning);
                }
                break;
            case "startMinimized": Settings.StartMinimized = B(); break;
            case "alwaysOnTop": Settings.AlwaysOnTop = B(); if (_main is not null) _main.TopMost = Settings.AlwaysOnTop; break;
            case "notifications": Settings.Notifications = B(); break;
            case "overlay": SetOverlay(B()); return;
            case "overlayClickThrough": Settings.OverlayClickThrough = B(); (_overlay as OverlayForm)?.ApplyClickThrough(Settings.OverlayClickThrough); break;
            case "overlaySize":
                if (from is OverlayForm of && m.TryGetProperty("value", out var sz)) of.FitContent(sz.GetProperty("w").GetInt32(), sz.GetProperty("h").GetInt32());
                return;
            case "stealth": SetStealth(B()); return;
            case "showMain": ShowMain(); return;
            case "immersiveOnStart": Settings.ImmersiveOnStart = B(); break;
            case "cinemaScreen": if (m.TryGetProperty("value", out var si)) Settings.CinemaScreen = si.GetInt32(); break;
            case "openCinema": OpenCinema(); return;
            case "panel": SetPanel(B()); return;
            case "panelScreen": if (m.TryGetProperty("value", out var pi)) { Settings.PanelScreen = pi.GetInt32(); if (_panel is { IsDisposed: false }) { Settings.Save(); SetPanel(true); return; } } break;
            case "closeCinema": _cinema?.Close(); return;
            case "restartElevated": RestartElevated(); return;
            default: return;
        }
        Settings.Save();
        BroadcastState();
    }

    public void BroadcastState()
    {
        var state = new
        {
            type = "state",
            state = new
            {
                autostart = DesktopSettings.AutostartMode != "off", autostartMode = DesktopSettings.AutostartMode, Settings.StartMinimized, Settings.AlwaysOnTop, Settings.OverlayVisible, Settings.OverlayClickThrough,
                Settings.StealthVisible, Settings.Notifications, Settings.CinemaScreen, Settings.ImmersiveOnStart, Settings.PanelScreen, panelVisible = _panel is { IsDisposed: false }, Portable,
                elevated = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator),
                hotkeys = new { overlay = Settings.HotkeyOverlay, main = Settings.HotkeyMain, stealth = Settings.HotkeyStealth, cinema = Settings.HotkeyCinema },
                screens = Screen.AllScreens.Select((s, i) => new { index = i, name = s.DeviceName.Replace(@"\\.\", ""), width = s.Bounds.Width, height = s.Bounds.Height, primary = s.Primary }),
                version = Application.ProductVersion
            }
        };
        foreach (var f in Forms()) f.Post(state);
    }

    // ---------------- Benachrichtigungen ----------------
    private void Notify(Alert a)
    {
        if (!Settings.Notifications || a.Severity == AlertSeverity.Info) return;
        if (_lastNotified.TryGetValue(a.Id, out var last) && DateTimeOffset.UtcNow - last < TimeSpan.FromMinutes(10)) return;
        _lastNotified[a.Id] = DateTimeOffset.UtcNow;
        _tray.ShowBalloonTip(8000, $"RØK1N · {a.Title}", a.Message + (a.IsHeuristic ? " (Hinweis)" : ""), a.Severity == AlertSeverity.Critical ? ToolTipIcon.Error : ToolTipIcon.Warning);
    }

    // ---------------- Tray & Hotkeys ----------------
    private ContextMenuStrip BuildMenu()
    {
        var m = new ContextMenuStrip { ShowImageMargin = false, RenderMode = ToolStripRenderMode.System };
        m.Items.Add("RØK1N öffnen", null, (_, _) => ShowMain());
        m.Items.Add("Immersive Mode", null, (_, _) => OpenCinema());
        m.Items.Add("Sensor-Panel ein/aus", null, (_, _) => SetPanel(_panel is not { IsDisposed: false }));
        var stealth = new ToolStripMenuItem("Stealth-Leiste") { CheckOnClick = true };
        stealth.Click += (_, _) => SetStealth(stealth.Checked);
        var overlay = new ToolStripMenuItem("Gaming-Overlay") { CheckOnClick = true };
        overlay.Click += (_, _) => SetOverlay(overlay.Checked);
        m.Items.Add(stealth); m.Items.Add(overlay);
        m.Items.Add(new ToolStripSeparator());
        m.Items.Add("Im Browser öffnen", null, (_, _) => OpenExternal($"{Host.LocalUrl}/?token={Uri.EscapeDataString(Host.Store.Settings.LocalToken)}"));
        var lan = new ToolStripMenuItem("LAN-Zugriff: aus") { Enabled = false };
        m.Items.Add(lan);
        m.Items.Add(new ToolStripSeparator());
        m.Items.Add("Beenden", null, (_, _) => ExitApp());
        m.Opening += (_, _) =>
        {
            stealth.Checked = Settings.StealthVisible; overlay.Checked = Settings.OverlayVisible;
            lan.Text = Host.LanBound ? $"LAN-Zugriff: aktiv (Port {Host.Port})" : "LAN-Zugriff: aus";
        };
        return m;
    }

    private void RegisterHotkeys()
    {
        void Reg(int id, string key, Action a)
        {
            if (Native.ParseHotkey(key) is { } hk && Native.RegisterHotKey(_hotkeys.Handle, id, hk.mods, hk.vk)) _hotkeys.Actions[id] = a;
        }
        Reg(1, Settings.HotkeyOverlay, () => SetOverlay(!Settings.OverlayVisible));
        Reg(2, Settings.HotkeyMain, ToggleMain);
        Reg(3, Settings.HotkeyStealth, () => SetStealth(!Settings.StealthVisible));
        Reg(4, Settings.HotkeyCinema, ToggleCinema);
    }

    private sealed class HotkeyWindow : NativeWindow
    {
        public readonly Dictionary<int, Action> Actions = new();
        public HotkeyWindow() { CreateHandle(new CreateParams()); }
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Native.WM_HOTKEY && Actions.TryGetValue((int)m.WParam, out var a)) a();
            base.WndProc(ref m);
        }
    }

    public void OpenExternal(string url)
    {
        if (!url.StartsWith("http://") && !url.StartsWith("https://")) return;
        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
    }

    private void RestartElevated()
    {
        try
        {
            var args = Portable ? "--portable" : "";
            Program.ReleaseSingleInstance();
            var p = Process.Start(new ProcessStartInfo(Environment.ProcessPath!, args) { UseShellExecute = true, Verb = "runas" });
            if (p is not null) ExitApp();
        }
        catch (System.ComponentModel.Win32Exception) { Program.ReacquireSingleInstance(); /* UAC abgelehnt */ }
    }

    public bool FirstMinimizeHint()
    {
        if (Settings.TrayHintShown) return false;
        Settings.TrayHintShown = true; Settings.Save();
        _tray.ShowBalloonTip(5000, "RØK1N läuft weiter", "Die Überwachung läuft im Infobereich weiter. Beenden über das Tray-Menü.", ToolTipIcon.Info);
        return true;
    }

    public bool Exiting => _exiting;

    public void ExitApp()
    {
        if (_exiting) return;
        _exiting = true;
        foreach (var f in Forms().ToList()) { try { f.Close(); } catch { } }
        _tray.Visible = false; _tray.Dispose();
        try { _rawKeys?.Dispose(); } catch { }
        for (int i = 1; i <= 4; i++) Native.UnregisterHotKey(_hotkeys.Handle, i);
        _hotkeys.DestroyHandle();
        try { Host.DisposeAsync().AsTask().Wait(5000); } catch { }
        ExitThread();
    }
}
