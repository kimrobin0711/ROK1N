using System.Drawing.Drawing2D;
using System.Drawing.Text;

namespace Rok1n.Setup;

/// <summary>Farben und Schriften des Setups – dieselbe Sprache wie RØK1N (OLED-Schwarz, Cyan, Violett, Titan).</summary>
internal static class Theme
{
    public static readonly Color Bg = Color.FromArgb(0, 0, 0);
    public static readonly Color Panel = Color.FromArgb(8, 11, 14);
    public static readonly Color Line = Color.FromArgb(30, 38, 45);
    public static readonly Color Ink = Color.FromArgb(241, 245, 248);
    public static readonly Color Dim = Color.FromArgb(150, 162, 172);
    public static readonly Color Cyan = Color.FromArgb(31, 226, 255);
    public static readonly Color Violet = Color.FromArgb(141, 99, 255);
    public static readonly Color Hot = Color.FromArgb(255, 79, 109);
    public static readonly Color Ok = Color.FromArgb(71, 240, 181);

    private static string Pick(params string[] names)
    {
        using var fonts = new InstalledFontCollection();
        foreach (var n in names) if (fonts.Families.Any(f => f.Name.Equals(n, StringComparison.OrdinalIgnoreCase))) return n;
        return "Segoe UI";
    }
    public static readonly string Display = Pick("Bahnschrift SemiBold", "Bahnschrift", "Segoe UI Semibold");
    public static readonly string Body = Pick("Segoe UI Variable Text", "Segoe UI");
    public static Font F(float size, FontStyle style = FontStyle.Regular) => new(Body, size, style, GraphicsUnit.Point);
    public static Font D(float size, FontStyle style = FontStyle.Regular) => new(Display, size, style, GraphicsUnit.Point);
}

/// <summary>Flache Schaltfläche: primär mit Cyan-Fläche, sekundär mit feiner Kante.</summary>
internal sealed class FlatButton : Button
{
    public bool Primary { get; set; }
    private bool _hover;
    public FlatButton()
    {
        FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0; Cursor = Cursors.Hand;
        Font = Theme.F(10f, FontStyle.Bold); Height = 40; Width = 150;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
    }
    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; g.Clear(Parent?.BackColor ?? Theme.Bg);
        var r = new Rectangle(0, 0, Width - 1, Height - 1);
        var on = Enabled;
        if (Primary)
        {
            using var b = new SolidBrush(!on ? Theme.Line : _hover ? Color.FromArgb(120, 238, 255) : Theme.Cyan);
            g.FillRectangle(b, r);
        }
        else
        {
            using var p = new Pen(_hover && on ? Theme.Cyan : Theme.Line);
            g.DrawRectangle(p, r);
        }
        if (Focused && ShowFocusCues) { using var fp = new Pen(Theme.Ink) { DashStyle = DashStyle.Dot }; g.DrawRectangle(fp, 3, 3, Width - 7, Height - 7); }
        TextRenderer.DrawText(g, Text, Font, r, Primary ? (on ? Color.Black : Theme.Dim) : (on ? Theme.Ink : Theme.Dim),
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
    }
}

/// <summary>Eine Option mit Kästchen, Titel und Erklärung. Ganze Zeile anklickbar, Leertaste schaltet um.</summary>
internal sealed class OptionRow : Control
{
    public bool Checked { get => _checked; set { _checked = value; Invalidate(); CheckedChanged?.Invoke(this, EventArgs.Empty); } }
    private bool _checked;
    public string Title { get; set; } = "";
    public string Detail { get; set; } = "";
    public bool NeedsAdmin { get; set; }
    public event EventHandler? CheckedChanged;
    private bool _hover;

    public OptionRow()
    {
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.Selectable, true);
        TabStop = true; Cursor = Cursors.Hand; Height = 62;
        AccessibleRole = AccessibleRole.CheckButton;
    }
    protected override void OnClick(EventArgs e) { if (Enabled) Checked = !Checked; Focus(); base.OnClick(e); }
    protected override void OnKeyDown(KeyEventArgs e) { if (e.KeyCode == Keys.Space && Enabled) { Checked = !Checked; e.Handled = true; } base.OnKeyDown(e); }
    protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
    protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnPaint(PaintEventArgs e)
    {
        AccessibleName = Title; AccessibleDescription = Detail;
        var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; g.Clear(Parent?.BackColor ?? Theme.Bg);
        var s = (int)(18 * DeviceDpi / 96f); var top = (int)(6 * DeviceDpi / 96f);
        var box = new Rectangle(2, top, s, s);
        using (var p = new Pen(_checked ? Theme.Cyan : _hover ? Theme.Dim : Theme.Line, 1.5f)) g.DrawRectangle(p, box);
        if (_checked)
        {
            using var b = new SolidBrush(Theme.Cyan); g.FillRectangle(b, Rectangle.Inflate(box, -4, -4));
        }
        if (Focused) { using var fp = new Pen(Theme.Ink) { DashStyle = DashStyle.Dot }; g.DrawRectangle(fp, Rectangle.Inflate(box, 3, 3)); }
        var x = box.Right + (int)(14 * DeviceDpi / 96f);
        using var tf = Theme.F(10.5f, FontStyle.Bold); using var df = Theme.F(9f);
        var title = Title + (NeedsAdmin ? "   ·  Administrator" : "");
        TextRenderer.DrawText(g, title, tf, new Point(x, top - 3), Enabled ? Theme.Ink : Theme.Dim);
        var th = TextRenderer.MeasureText(g, "Ag", tf).Height;
        TextRenderer.DrawText(g, Detail, df, new Rectangle(x, top - 3 + th, Width - x - 4, Height - th), Theme.Dim, TextFormatFlags.WordBreak);
    }
}

/// <summary>Schlanker Fortschrittsbalken (Cyan auf dunkler Bahn).</summary>
internal sealed class Bar : Control
{
    private double _value;
    public double Value { get => _value; set { _value = Math.Clamp(value, 0, 1); Invalidate(); } }
    public Bar() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true); Height = 6; }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        using var bg = new SolidBrush(Theme.Line); g.FillRectangle(bg, ClientRectangle);
        var w = (int)(Width * _value);
        if (w > 0) { using var lg = new LinearGradientBrush(new Rectangle(0, 0, Math.Max(1, w), Height), Theme.Cyan, Theme.Violet, 0f); g.FillRectangle(lg, 0, 0, w, Height); }
    }
}
