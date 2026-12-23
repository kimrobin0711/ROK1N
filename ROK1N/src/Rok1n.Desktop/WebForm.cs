using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Rok1n.Desktop;

public enum WebFormKind { Main, Overlay, Stealth, Cinema, Panel }

/// <summary>Fenster mit eingebettetem WebView2, das eine RØK1N-Ansicht lädt.</summary>
public class WebForm : Form
{
    public WebView2 Web { get; } = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.Black };
    public WebFormKind Kind { get; }
    private readonly DesktopApp _app;
    private readonly string _path;
    public bool Ready { get; private set; }

    public WebForm(DesktopApp app, WebFormKind kind, string path)
    {
        _app = app; Kind = kind; _path = path;
        BackColor = Color.Black;
        Icon = app.AppIcon;
        Text = "RØK1N // SYSTEM CONTROL";
        Controls.Add(Web);
        Web.CoreWebView2InitializationCompleted += OnReady;
        Load += async (_, _) =>
        {
            // Nach „Mit Adminrechten neu starten“ räumt die alte Instanz ihre Browserprozesse evtl. noch ab → einige Male erneut versuchen
            for (int attempt = 1; ; attempt++)
            {
                try { await Web.EnsureCoreWebView2Async(app.WebEnvironment); break; }
                catch (System.Runtime.InteropServices.COMException ex) when (ex.HResult == unchecked((int)0x80004004) && attempt < 8) { await Task.Delay(750); }
                catch (Exception ex) { app.WebViewMissing(ex); break; }
            }
        };
        HandleCreated += (_, _) => Native.DarkTitleBar(Handle);
        Resize += (_, _) => UpdateVisibility();
        VisibleChanged += (_, _) => UpdateVisibility();
    }

    /// <summary>Minimiert/verborgen → WebView unsichtbar: Seite meldet "hidden", Animationen und schnelles Polling pausieren.</summary>
    private void UpdateVisibility()
    {
        if (!Ready) return;
        var visible = Visible && WindowState != FormWindowState.Minimized;
        try
        {
            Web.Visible = visible;
            if (!visible && Kind == WebFormKind.Main) _ = Web.CoreWebView2.TrySuspendAsync();
            else if (visible && Web.CoreWebView2.IsSuspended) Web.CoreWebView2.Resume();
        }
        catch { }
    }

    private void OnReady(object? sender, CoreWebView2InitializationCompletedEventArgs e)
    {
        if (!e.IsSuccess) { _app.WebViewMissing(e.InitializationException); return; }
        var wv = Web.CoreWebView2;
        wv.Settings.AreDevToolsEnabled = _app.DevTools;
        wv.Settings.IsStatusBarEnabled = false;
        wv.Settings.IsZoomControlEnabled = Kind == WebFormKind.Main;
        wv.Settings.AreBrowserAcceleratorKeysEnabled = _app.DevTools;
        wv.Settings.IsNonClientRegionSupportEnabled = true; // CSS app-region: drag (Overlay verschieben)
        wv.Settings.AreDefaultContextMenusEnabled = _app.DevTools;
        // Nur eigene Seiten im Fenster – externe Links öffnen im Standardbrowser.
        wv.NavigationStarting += (_, a) =>
        {
            if (!a.Uri.StartsWith(_app.Host.LocalUrl, StringComparison.OrdinalIgnoreCase)) { a.Cancel = true; _app.OpenExternal(a.Uri); return; }
            // API-Antworten (Exporte, Berichte) nie als Seite im App-Fenster öffnen
            if (Uri.TryCreate(a.Uri, UriKind.Absolute, out var u) && u.AbsolutePath.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)) a.Cancel = true;
        };
        wv.NewWindowRequested += (_, a) => { a.Handled = true; _app.OpenExternal(a.Uri); };
        // Exporte (CSV, JSON, Diagnose) landen im Download-Ordner; danach zeigt der Explorer die Datei an
        wv.DownloadStarting += (_, a) =>
        {
            var op = a.DownloadOperation;
            op.StateChanged += (_, _) =>
            {
                if (op.State != Microsoft.Web.WebView2.Core.CoreWebView2DownloadState.Completed) return;
                try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("explorer.exe", $"/select,\"{op.ResultFilePath}\"") { UseShellExecute = true }); } catch { }
            };
        };
        wv.WebMessageReceived += (_, a) =>
        {
            try { using var doc = JsonDocument.Parse(a.WebMessageAsJson); _app.HandleMessage(this, doc.RootElement); } catch { }
        };
        Ready = true;
        Navigate();
    }

    public void Navigate()
    {
        if (!Ready) return;
        Web.CoreWebView2.Navigate($"{_app.Host.LocalUrl}{_path}?token={Uri.EscapeDataString(_app.Host.Store.Settings.LocalToken)}");
    }

    public void Post(object message)
    {
        if (!Ready) return;
        try { Web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(message, DesktopApp.Json)); } catch { }
    }
}
