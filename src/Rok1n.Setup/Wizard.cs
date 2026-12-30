using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;

namespace Rok1n.Setup;

/// <summary>
/// Einrichtungsassistent im RØK1N-Stil: randloses dunkles Fenster, links Marke und Schritte, rechts der Inhalt.
/// Seiten: Willkommen → Optionen → Installation → Fertig.
/// </summary>
internal sealed class Wizard : Form
{
    private static readonly string[] Steps = ["Willkommen", "Optionen", "Installation", "Fertig"];
    private int _step;
    private readonly Panel _side = new() { Dock = DockStyle.Left, BackColor = Theme.Panel };
    private readonly Panel _content = new() { BackColor = Theme.Bg };
    private readonly Panel _footer = new() { Dock = DockStyle.Bottom, BackColor = Theme.Bg };
    private readonly FlatButton _next = new() { Primary = true, Text = "Weiter" };
    private readonly FlatButton _back = new() { Text = "Zurück" };
    private readonly FlatButton _cancel = new() { Text = "Abbrechen" };
    private readonly InstallOptions _opt = new();
    private readonly string? _installed;
    private List<StepResult> _results = [];
    private bool _busy, _launch = true;

    public Wizard()
    {
        Text = "RØK1N Setup";
        FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.CenterScreen;
        BackColor = Theme.Bg; ForeColor = Theme.Ink; Font = Theme.F(10f);
        AutoScaleMode = AutoScaleMode.Dpi; AutoScaleDimensions = new SizeF(96, 96);
        ClientSize = new Size(860, 560); Padding = new Padding(1);
        DoubleBuffered = true; KeyPreview = true;
        try { using var s = typeof(Wizard).Assembly.GetManifestResourceStream("rok1n.ico"); if (s is not null) Icon = new Icon(s); } catch { }

        _installed = Installer.InstalledVersion(_opt.InstallDir);
        _opt.Autostart = Installer.AutostartOn() || Rok1n.Core.Setup.AdminAutostart.Exists();
        _opt.AdminAutostart = Rok1n.Core.Setup.AdminAutostart.Exists();
        _opt.PawnIo = !Installer.PawnIoInstalled();
        _opt.OpenRgb = Installer.OpenRgbExe() is null;
        _opt.PerfGroup = !Installer.InPerfGroup();
        _opt.SensorPanel = Installer.HasPortraitScreen();

        _side.Width = 250;
        _side.Paint += PaintSide;
        _side.MouseDown += Drag;
        _footer.Height = 72;
        _next.Click += (_, _) => Next();
        _back.Click += (_, _) => { if (_step > 0 && !_busy) { _step--; ShowPage(); } };
        _cancel.Click += (_, _) => { if (!_busy) Close(); };
        _footer.Controls.AddRange([_next, _back, _cancel]);
        _footer.Resize += (_, _) => LayoutFooter();

        var right = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Bg, Padding = new Padding(40, 34, 40, 0) };
        _content.Dock = DockStyle.Fill;
        right.Controls.Add(_content);
        right.Controls.Add(_footer);
        right.MouseDown += Drag;

        var close = new Label { Text = "✕", ForeColor = Theme.Dim, Font = Theme.F(12f), AutoSize = true, Cursor = Cursors.Hand, BackColor = Theme.Bg, Anchor = AnchorStyles.Top | AnchorStyles.Right };
        close.Click += (_, _) => { if (!_busy) Close(); };
        close.MouseEnter += (_, _) => close.ForeColor = Theme.Ink; close.MouseLeave += (_, _) => close.ForeColor = Theme.Dim;
        Controls.Add(close);
        Controls.Add(right);
        Controls.Add(_side);
        close.Location = new Point(ClientSize.Width - 34, 10); close.BringToFront();
        Resize += (_, _) => close.Location = new Point(ClientSize.Width - close.Width - 14, 10);

        KeyDown += (_, e) => { if (e.KeyCode == Keys.Escape && !_busy && _step < 2) Close(); };
    }

    // Erste Seite erst nach dem Layout aufbauen: dann stimmen Breiten und DPI-Skalierung
    protected override void OnLoad(EventArgs e) { base.OnLoad(e); LayoutFooter(); ShowPage(); }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        using var p = new Pen(Theme.Line); e.Graphics.DrawRectangle(p, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
    }

    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
    private void Drag(object? s, MouseEventArgs e) { if (e.Button == MouseButtons.Left) { ReleaseCapture(); SendMessage(Handle, 0xA1, 2, 0); } }

    private int S(int px) => (int)Math.Round(px * DeviceDpi / 96f);

    private void LayoutFooter()
    {
        int w = S(150), h = S(40), gap = S(12), y = (_footer.Height - h) / 2 - S(4), r = _footer.Width;
        foreach (var b in new[] { _next, _back, _cancel }) b.Size = new Size(w, h);
        _next.Location = new Point(r - w, y);
        _back.Location = new Point(_next.Left - gap - w, y);
        _cancel.Location = new Point(0, y);
    }

    /// <summary>Linke Spalte: Marke, Schritte, Version.</summary>
    private void PaintSide(object? sender, PaintEventArgs e)
    {
        var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias;
        var w = _side.Width; var h = _side.Height;
        // dezenter Lichtschein oben links
        using (var path = new GraphicsPath())
        {
            path.AddEllipse(-w * 0.6f, -h * 0.35f, w * 1.6f, h * 0.9f);
            using var pg = new PathGradientBrush(path) { CenterColor = Color.FromArgb(38, Theme.Cyan), SurroundColors = [Color.FromArgb(0, Theme.Cyan)] };
            g.FillPath(pg, path);
        }
        using (var p = new Pen(Theme.Line)) g.DrawLine(p, w - 1, 0, w - 1, h);
        int x = S(30), y = S(38);
        using (var f = Theme.D(28f, FontStyle.Bold)) TextRenderer.DrawText(g, "RØK1N", f, new Point(x - S(3), y), Theme.Ink);
        y += S(50);
        using (var f = Theme.D(9f)) TextRenderer.DrawText(g, "S Y S T E M   C O N T R O L", f, new Point(x, y), Theme.Cyan);
        y += S(64);
        using var sf = Theme.F(10.5f); using var sb = Theme.F(10.5f, FontStyle.Bold);
        for (int i = 0; i < Steps.Length; i++)
        {
            var done = i < _step; var cur = i == _step;
            var c = cur ? Theme.Cyan : done ? Theme.Ok : Theme.Line;
            using (var b = new SolidBrush(c)) g.FillEllipse(b, x, y + S(5), S(10), S(10));
            if (i < Steps.Length - 1) using (var p = new Pen(done ? Theme.Ok : Theme.Line, 1.5f)) g.DrawLine(p, x + S(5), y + S(19), x + S(5), y + S(42));
            TextRenderer.DrawText(g, Steps[i], cur ? sb : sf, new Point(x + S(24), y), cur ? Theme.Ink : done ? Theme.Dim : Color.FromArgb(110, 122, 132));
            y += S(46);
        }
        using var vf = Theme.F(9f);
        TextRenderer.DrawText(g, $"Version {Installer.Version}", vf, new Point(x, h - S(54)), Theme.Dim);
        TextRenderer.DrawText(g, "Your machine. Alive.", vf, new Point(x, h - S(34)), Color.FromArgb(110, 122, 132));
    }

    private void ShowPage()
    {
        _content.SuspendLayout();
        foreach (Control c in _content.Controls) c.Dispose();
        _content.Controls.Clear();
        switch (_step)
        {
            case 0: PageWelcome(); break;
            case 1: PageOptions(); break;
            case 2: PageInstall(); break;
            default: PageDone(); break;
        }
        _back.Visible = _step == 1;
        _cancel.Visible = _step < 2;
        _next.Text = _step switch { 0 => "Weiter", 1 => _installed is null ? "Installieren" : "Aktualisieren", 2 => "Bitte warten", _ => "Fertig" };
        _next.Enabled = _step != 2;
        _content.ResumeLayout(true);
        _side.Invalidate();
        _next.Focus();
    }

    private void Next()
    {
        if (_busy) return;
        if (_step == 3) { Finish(); return; }
        _step++; ShowPage();
        if (_step == 2) _ = InstallAsync();
    }

    // ---------- Seiten ----------

    private Label Title(string text, int y)
    {
        var l = new Label { Text = text, Font = Theme.D(20f, FontStyle.Bold), ForeColor = Theme.Ink, AutoSize = true, Location = new Point(0, y), BackColor = Theme.Bg };
        _content.Controls.Add(l); return l;
    }
    private Label Para(string text, int y, Color? color = null, float size = 10.5f, int? width = null)
    {
        var l = new Label { Text = text, Font = Theme.F(size), ForeColor = color ?? Theme.Dim, Location = new Point(0, y), BackColor = Theme.Bg, AutoSize = true,
            MaximumSize = new Size(width ?? _content.ClientSize.Width - S(10), 0) };
        _content.Controls.Add(l); return l;
    }

    private void PageWelcome()
    {
        var t = Title(_installed is null ? "Willkommen bei RØK1N" : "RØK1N aktualisieren", 0);
        var y = t.Bottom + S(14);
        var p = Para(_installed is null
            ? "Hardware-Monitor und Gaming-Cockpit für Windows. Temperaturen, Auslastung, Leistung und FPS live – als Cockpit, als Overlay im Spiel, als Sensor-Panel auf dem Zweitmonitor und auf dem Handy."
            : $"Installiert ist Version {_installed}. Das Setup ersetzt die Programmdateien durch Version {Installer.Version}. Einstellungen, Historie und gekoppelte Geräte bleiben erhalten.", y, Theme.Ink);
        y = p.Bottom + S(26);
        var facts = new (string k, string v)[]
        {
            ("Version", Installer.Version),
            ("Ordner", _opt.InstallDir),
            ("Rechte", "Installation ohne Administrator. Nur Treiber, FPS-Freigabe und Firewall fragen einmal nach."),
            ("Grundsatz", "RØK1N liest nur. Spannungen, Takt, Lüfter, BIOS und Power Limits bleiben unberührt."),
        };
        foreach (var (k, v) in facts)
        {
            _content.Controls.Add(new Label { Text = k, Font = Theme.F(9.5f, FontStyle.Bold), ForeColor = Theme.Cyan, Location = new Point(0, y), AutoSize = true, BackColor = Theme.Bg });
            var l = Para(v, y, Theme.Ink, 9.5f, _content.ClientSize.Width - S(120)); l.Left = S(110);
            y = l.Bottom + S(12);
        }
        if (Installer.Payload() is null)
        {
            Para("Dieses Setup enthält kein Programmpaket und kann nicht installieren.", y + S(8), Theme.Hot);
            _next.Enabled = false;
        }
    }

    private void PageOptions()
    {
        var t = Title("Was soll eingerichtet werden?", 0);
        var y = t.Bottom + S(10);

        _content.Controls.Add(new Label { Text = "Ordner", Font = Theme.F(9.5f, FontStyle.Bold), ForeColor = Theme.Cyan, Location = new Point(0, y + S(4)), AutoSize = true, BackColor = Theme.Bg });
        var dir = new Label { Text = _opt.InstallDir, Font = Theme.F(9.5f), ForeColor = Theme.Ink, Location = new Point(S(70), y + S(4)), AutoEllipsis = true, Size = new Size(_content.ClientSize.Width - S(200), S(22)), BackColor = Theme.Bg };
        var change = new FlatButton { Text = "Ändern …", Size = new Size(S(110), S(30)), Location = new Point(_content.ClientSize.Width - S(112), y), Font = Theme.F(9f, FontStyle.Bold) };
        change.Click += (_, _) =>
        {
            using var d = new FolderBrowserDialog { Description = "Ordner für RØK1N", UseDescriptionForTitle = true, SelectedPath = _opt.InstallDir };
            if (d.ShowDialog(this) == DialogResult.OK)
            {
                var path = d.SelectedPath;
                if (!path.TrimEnd('\\').EndsWith("ROK1N", StringComparison.OrdinalIgnoreCase)) path = Path.Combine(path, "ROK1N");
                _opt.InstallDir = path; dir.Text = path;
            }
        };
        _content.Controls.AddRange([dir, change]);
        y += S(44);

        var list = new FlowLayoutPanel { Location = new Point(0, y), Size = new Size(_content.ClientSize.Width, _content.ClientSize.Height - y - S(34)), FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true, BackColor = Theme.Bg };
        _content.Controls.Add(list);
        var rowW = list.ClientSize.Width - SystemInformation.VerticalScrollBarWidth - S(4);
        OptionRow Row(string title, string detail, bool value, Action<bool> set, bool admin = false, bool enabled = true)
        {
            var r = new OptionRow { Title = title, Detail = detail, Checked = value, NeedsAdmin = admin, Enabled = enabled, Width = rowW, Height = S(60), Margin = new Padding(0, 0, 0, S(4)) };
            r.CheckedChanged += (_, _) => set(r.Checked);
            list.Controls.Add(r); return r;
        }
        Row("Startmenü-Eintrag", "RØK1N im Startmenü und in der Windows-Suche.", _opt.StartMenu, v => _opt.StartMenu = v);
        Row("Desktop-Verknüpfung", "Symbol auf dem Desktop.", _opt.DesktopShortcut, v => _opt.DesktopShortcut = v);
        Row("Mit Windows starten", "Startet nach der Anmeldung im Hintergrund (Symbol im Infobereich).", _opt.Autostart, v => _opt.Autostart = v);
        Row("… und dabei mit Adminrechten", "Ohne Nachfrage über die Aufgabenplanung. Nötig für Lüftersteuerung, alle Sensoren und Mainboard-RGB. Wirkt nur zusammen mit „Mit Windows starten“.", _opt.AdminAutostart, v => _opt.AdminAutostart = v, admin: true);
        var pawn = Installer.PawnIoInstalled();
        Row("CPU-Temperaturen und Mainboard-Werte", pawn ? "PawnIO-Treiber ist bereits installiert." : "Installiert den signierten PawnIO-Treiber (ersetzt den unsicheren WinRing0). Wird von GitHub geladen.", _opt.PawnIo, v => _opt.PawnIo = v, admin: !pawn, enabled: !pawn);
        var perf = Installer.InPerfGroup();
        Row("FPS-Messung freischalten", perf ? "Ist bereits eingerichtet." : "Nimmt dein Konto in die Gruppe „Leistungsprotokollbenutzer“ auf. Wirkt nach dem nächsten Abmelden.", _opt.PerfGroup, v => _opt.PerfGroup = v, admin: !perf, enabled: !perf);
        if (Installer.HasPortraitScreen())
            Row("Sensor-Panel auf dem Hochkant-Monitor", "Zeigt die Werte bildschirmfüllend auf dem hochkant gedrehten Bildschirm.", _opt.SensorPanel, v => _opt.SensorPanel = v);
        var orgb = Installer.OpenRgbExe();
        Row("OpenRGB für Ambient Studio", orgb is not null ? "OpenRGB ist bereits installiert." : $"Lädt OpenRGB {Installer.OpenRgbVersion} (kostenlos, Open Source) von codeberg.org und installiert es. Nötig, damit RØK1N Tastatur, Mauspad und ARGB steuern kann.", _opt.OpenRgb, v => _opt.OpenRgb = v, admin: orgb is null, enabled: orgb is null);
        Row("Zugriff vom Handy vorbereiten", "Firewall-Regel nur für private Netzwerke. Der Zugriff selbst bleibt aus, bis du ihn in RØK1N einschaltest.", _opt.Firewall, v => _opt.Firewall = v, admin: true);

        var hint = Para("Für Schritte mit „Administrator“ fragt Windows einmal nach. Lehnst du ab, wird der Rest trotzdem installiert.", _content.ClientSize.Height - S(26), null, 9f);
        hint.Anchor = AnchorStyles.Bottom | AnchorStyles.Left;
    }

    private Label? _status;
    private Bar? _bar;
    private FlowLayoutPanel? _log;

    private void PageInstall()
    {
        var t = Title(_installed is null ? "RØK1N wird installiert" : "RØK1N wird aktualisiert", 0);
        _status = Para("Vorbereitung …", t.Bottom + S(18), Theme.Ink);
        _bar = new Bar { Location = new Point(0, _status.Bottom + S(16)), Width = _content.ClientSize.Width - S(4), Height = S(6) };
        _content.Controls.Add(_bar);
        _log = new FlowLayoutPanel { Location = new Point(0, _bar.Bottom + S(22)), Size = new Size(_content.ClientSize.Width, _content.ClientSize.Height - _bar.Bottom - S(30)), FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true, BackColor = Theme.Bg };
        _content.Controls.Add(_log);
    }

    private async Task InstallAsync()
    {
        _busy = true;
        string last = "";
        try
        {
            _results = await Installer.RunAsync(_opt, s =>
            {
                BeginInvoke(() =>
                {
                    if (_status is null || _log is null) return;
                    if (last.Length > 0 && last != s && !last.StartsWith("Windows fragt"))
                        _log.Controls.Add(new Label { Text = "✓  " + last.TrimEnd('…', ' ', '.'), ForeColor = Theme.Dim, Font = Theme.F(9.5f), AutoSize = true, BackColor = Theme.Bg, Margin = new Padding(0, 0, 0, S(6)) });
                    last = s; _status.Text = s;
                });
            }, v => BeginInvoke(() => { if (_bar is not null) _bar.Value = v; }));
        }
        catch (Exception ex)
        {
            _results = [new StepResult("Installation abgebrochen", false, ex.Message)];
        }
        _busy = false;
        _step = 3; ShowPage();
    }

    private void PageDone()
    {
        var failed = _results.FirstOrDefault()?.Ok == false;
        var t = Title(failed ? "Installation fehlgeschlagen" : _installed is null ? "RØK1N ist bereit" : "RØK1N ist aktuell", 0);
        var y = t.Bottom + S(16);
        var list = new FlowLayoutPanel { Location = new Point(0, y), Size = new Size(_content.ClientSize.Width, _content.ClientSize.Height - y - S(86)), FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true, BackColor = Theme.Bg };
        _content.Controls.Add(list);
        var w = list.ClientSize.Width - SystemInformation.VerticalScrollBarWidth - S(4);
        foreach (var r in _results)
        {
            list.Controls.Add(new Label { Text = (r.Ok ? "✓  " : "!  ") + r.Text, ForeColor = r.Ok ? Theme.Ink : Theme.Hot, Font = Theme.F(10f, FontStyle.Bold), AutoSize = true, BackColor = Theme.Bg, Margin = new Padding(0, S(4), 0, 0) });
            if (r.Hint is not null) list.Controls.Add(new Label { Text = r.Hint, ForeColor = Theme.Dim, Font = Theme.F(9f), AutoSize = true, MaximumSize = new Size(w - S(22), 0), BackColor = Theme.Bg, Margin = new Padding(S(22), 0, 0, S(4)) });
        }
        if (!failed)
        {
            var launch = new OptionRow { Title = "RØK1N jetzt starten", Detail = "Öffnet das Dashboard.", Checked = _launch, Width = _content.ClientSize.Width - S(4), Height = S(56), Location = new Point(0, _content.ClientSize.Height - S(64)), Anchor = AnchorStyles.Bottom | AnchorStyles.Left };
            launch.CheckedChanged += (_, _) => _launch = launch.Checked;
            _content.Controls.Add(launch);
        }
    }

    private void Finish()
    {
        var exe = Path.Combine(_opt.InstallDir, "ROK1N.exe");
        if (_launch && _results.FirstOrDefault()?.Ok == true && File.Exists(exe))
            try { Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true, WorkingDirectory = _opt.InstallDir }); } catch { }
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e) { if (_busy) e.Cancel = true; base.OnFormClosing(e); }
}
