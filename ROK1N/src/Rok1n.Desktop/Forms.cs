namespace Rok1n.Desktop;

/// <summary>Hauptfenster. Schließen = in den Infobereich minimieren (Überwachung läuft weiter).</summary>
public sealed class MainForm : WebForm
{
    private readonly DesktopApp _app;
    public MainForm(DesktopApp app) : base(app, WebFormKind.Main, "/")
    {
        _app = app;
        MinimumSize = new Size(900, 560);
        StartPosition = FormStartPosition.Manual;
        var b = app.Settings.Main;
        var wa = Screen.PrimaryScreen!.WorkingArea;
        if (b is not null && Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(new Rectangle(b.X, b.Y, b.W, b.H))))
        { Bounds = new Rectangle(b.X, b.Y, Math.Max(900, b.W), Math.Max(560, b.H)); if (b.Maximized) WindowState = FormWindowState.Maximized; }
        else { Bounds = new Rectangle(wa.X + wa.Width / 10, wa.Y + wa.Height / 10, wa.Width * 8 / 10, wa.Height * 8 / 10); }
        FormClosing += (_, e) =>
        {
            SaveBounds();
            if (!_app.Exiting && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); _app.FirstMinimizeHint(); }
        };
    }

    private void SaveBounds()
    {
        var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        _app.Settings.Main = new WindowBounds { X = r.X, Y = r.Y, W = r.Width, H = r.Height, Maximized = WindowState == FormWindowState.Maximized };
        _app.Settings.Save();
    }
}

/// <summary>
/// Gaming-Overlay: rahmenloses, immer oben liegendes, transparentes Fenster ohne Taskleisteneintrag.
/// Kein Eingriff in Spielprozesse. Funktioniert über Spielen im Fenster- bzw. randlosen Vollbildmodus;
/// bei exklusivem Vollbild zeichnet Windows keine fremden Fenster über das Spiel.
/// </summary>
public sealed class OverlayForm : WebForm
{
    private readonly DesktopApp _app;
    private static readonly Color Key = Color.FromArgb(1, 0, 1);
    public OverlayForm(DesktopApp app) : base(app, WebFormKind.Overlay, "/overlay")
    {
        _app = app;
        FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual;
        if (!app.Settings.OverlayOpaqueFallback)
        {
            BackColor = Key; TransparencyKey = Key;
            Web.DefaultBackgroundColor = Color.Transparent;
        }
        var b = app.Settings.Overlay;
        var wa = Screen.PrimaryScreen!.WorkingArea;
        Bounds = b is not null ? new Rectangle(b.X, b.Y, Math.Max(80, b.W), Math.Max(40, b.H)) : new Rectangle(wa.Left + 24, wa.Top + 24, 220, 300);
        Move += (_, _) => Save(); Resize += (_, _) => Save();
    }

    protected override CreateParams CreateParams
    {
        get { var cp = base.CreateParams; cp.ExStyle |= Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE | Native.WS_EX_LAYERED; return cp; }
    }

    protected override bool ShowWithoutActivation => true;

    public void ApplyClickThrough(bool on)
    {
        if (!IsHandleCreated) { HandleCreated += (_, _) => ApplyClickThrough(on); return; }
        var ex = Native.GetWindowLong(Handle, Native.GWL_EXSTYLE);
        ex = on ? ex | Native.WS_EX_TRANSPARENT | Native.WS_EX_LAYERED : ex & ~Native.WS_EX_TRANSPARENT;
        Native.SetWindowLong(Handle, Native.GWL_EXSTYLE, ex);
        Post(new { type = "overlayMode", clickThrough = on });
    }

    /// <summary>Die Seite meldet die Größe ihres Inhalts; das Fenster passt sich an (keine unsichtbare Fläche über dem Spiel).</summary>
    public void FitContent(int w, int h)
    {
        var scale = DeviceDpi / 96.0;
        Size = new Size(Math.Clamp((int)(w * scale) + 4, 60, 1600), Math.Clamp((int)(h * scale) + 4, 30, 1600));
    }

    private void Save() { if (!IsHandleCreated) return; _app.Settings.Overlay = new WindowBounds { X = Left, Y = Top, W = Width, H = Height }; _app.Settings.Save(); }
}

/// <summary>Schmale Monitoring-Leiste am rechten Bildschirmrand.</summary>
public sealed class StealthForm : WebForm
{
    private readonly DesktopApp _app;
    public StealthForm(DesktopApp app) : base(app, WebFormKind.Stealth, "/stealth")
    {
        _app = app;
        Text = "RØK1N Stealth";
        FormBorderStyle = FormBorderStyle.SizableToolWindow; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
        TopMost = app.Settings.AlwaysOnTop;
        MinimumSize = new Size(260, 400);
        var b = app.Settings.Stealth;
        var wa = Screen.PrimaryScreen!.WorkingArea;
        Bounds = b is not null ? new Rectangle(b.X, b.Y, b.W, b.H) : new Rectangle(wa.Right - 340, wa.Top, 340, wa.Height);
        ResizeEnd += (_, _) => Save(); Move += (_, _) => Save();
    }
    private void Save() { _app.Settings.Stealth = new WindowBounds { X = Left, Y = Top, W = Width, H = Height }; _app.Settings.Save(); }
}

/// <summary>Immersive Mode: randloses Vollbild ohne Titelleiste und Taskleiste auf dem gewählten Monitor. Esc schließt (die Web-Oberfläche fängt Esc ab, wenn ein Dialog offen ist).</summary>
public sealed class CinemaForm : WebForm
{
    public CinemaForm(DesktopApp app, Screen screen) : base(app, WebFormKind.Cinema, "/immersive?window=1")
    {
        FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual; Bounds = screen.Bounds; KeyPreview = true;
        KeyDown += (_, e) => { if (e.KeyCode == Keys.Escape) Close(); };
    }
}

/// <summary>
/// Sensor-Panel: die Overlay-Tabelle randlos und bildschirmfüllend auf einem eigenen (z. B. hochkant gedrehten) Monitor.
/// Kein Klick-Durchlass, kein Topmost – es ist ein normales Fenster auf dem Zweitbildschirm. Esc schließt.
/// </summary>
public sealed class PanelForm : WebForm
{
    public PanelForm(DesktopApp app, Screen screen) : base(app, WebFormKind.Panel, "/panel")
    {
        FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual; Bounds = screen.Bounds; KeyPreview = true;
        ShowInTaskbar = false;
        KeyDown += (_, e) => { if (e.KeyCode == Keys.Escape) Close(); };
    }
}
