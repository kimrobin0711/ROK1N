# Architektur

```
┌──────────────────────────── ROK1N.exe (WinForms + WebView2) ────────────────────────────┐
│ Tray · globale Hotkeys · Autostart (HKCU) · Toasts · Fenster: Main / Overlay / Stealth / │
│ Cinema – jedes Fenster ist ein WebView2 auf http://127.0.0.1:<port>/<ansicht>            │
│                                                                                           │
│  ┌──────────────── Rok1n.Server (ASP.NET Core, in-process) ───────────────┐               │
│  │ Token-Auth · Origin-Prüfung · Brute-Force-Sperre · REST /api · WebSocket /ws │          │
│  │ RemoteSystemsService (Multi-PC: verbindet sich als Client zu anderen RØK1N)  │          │
│  └──────────────▲────────────────────────────────────────────────────────┘               │
│                 │ SnapshotReady                                                           │
│  ┌──────────────┴──── Rok1n.Core ─────────────────────────────────────────┐               │
│  │ MonitorEngine (adaptives Intervall) → HealthScore · AlertEngine ·       │               │
│  │ PowerEstimator · SessionTracker · HistoryStore (SQLite, 3 Stufen)       │               │
│  └──────────────▲─────────────────────────────────────────────────────────┘               │
│                 │ ISensorSource                                                           │
│  ┌──────────────┴──── Rok1n.Sensors.Windows ──────────────────────────────┐               │
│  │ NVML (nvml.dll) · LibreHardwareMonitor · PerfCounter · WMI · DisplayConfig│             │
│  │ NetworkInterface + Ping · Prozess-/GPU-Engine-Zähler · PresentMon (ETW)   │             │
│  └──────────────────────────────────────────────────────────────────────────┘             │
└───────────────────────────────────────────────────────────────────────────────────────────┘
ROK1N.Agent.exe = derselbe Server ohne Fenster (Heimserver, Multi-PC, Demo/Tests auf jedem OS)
web/ = React + TypeScript (Vite) – eine Oberfläche für Desktop, Browser, Overlay und iPhone-PWA
```

## Projekte

| Projekt | Ziel | Aufgabe |
|---|---|---|
| `Rok1n.Core` | net10.0 | Modelle, Health-Score, Warnregeln, Energie-Schätzung, Sessions, Historie, Demo-Quelle. Plattformunabhängig und vollständig getestet. |
| `Rok1n.Sensors.Windows` | net10.0-windows | Echte Sensordaten. Liest nur, nutzt keine `ISensor.Control`- und keine NVML-Set-Funktionen. |
| `Rok1n.Server` | net10.0 | Lokaler Webserver, Sicherheit, Multi-PC. |
| `Rok1n.Desktop` | net10.0-windows | Windows-Shell (`ROK1N.exe`). |
| `Rok1n.Headless` | net10.0 / -windows | Kopfloser Agent (`ROK1N.Agent.exe`). |
| `web` | React 19, TS, Vite 8 | Oberfläche. |

## Datenfluss

1. `MonitorEngine` fragt die Sensorquelle im adaptiven Intervall ab: 1 s bei sichtbarem Dashboard, 5 s im Hintergrund, mindestens 2 s im Low-Performance-Modus. Teure Abfragen (Prozesse, Sensorliste, statische Infos) laufen seltener oder nur auf Anforderung.
2. Daraus entsteht ein `SystemSnapshot` mit allen Werten. `null` bedeutet „Sensor nicht verfügbar“.
3. Der `WebSocketHub` verteilt den Snapshot an alle Clients. Jeder Client hat eine Warteschlange der Länge 2, die ältere Snapshots verwirft, sodass ein langsames Smartphone niemanden bremst.
4. `HistoryStore` aggregiert gleichzeitig in drei Stufen: 5 s (48 h), 1 min (35 Tage) und 1 h (~2 Jahre). Gespeichert werden Summe, Anzahl, Min und Max, sodass Teil-Buckets nach Neustarts verlustfrei verschmelzen. Energie wird stündlich als Wh integriert; Lücken über 15 s (PC aus) werden nicht interpoliert.

## Sensorquellen und Rechte

| Wert | Quelle | Adminrechte |
|---|---|---|
| GPU-Temperatur, Last, VRAM, Takte, Leistung, Power Limit, Lüfter %, Encoder/Decoder, PCIe, Treiber, Drosselgründe | NVML | nein |
| GPU-Hotspot, VRAM-Temperatur, Lüfter-RPM | LibreHardwareMonitor (NvAPI) | nein |
| CPU-Auslastung je Thread, effektiver Takt | Windows-Leistungsindikatoren („Processor Information“) | nein |
| CPU-Temperaturen, CPU-Leistung, Spannungen, Mainboard-Lüfter, Pumpen, VRM, DIMM-Temperaturen | LibreHardwareMonitor + PawnIO | ja |
| SMART (Temperatur, Restlebensdauer, Betriebsstunden, geschriebene Daten) | LibreHardwareMonitor | meist ja |
| Laufwerks-Gesundheitsstatus, Laufwerksbuchstaben | WMI `MSFT_PhysicalDisk` | nein |
| Lese-/Schreibrate, Aktivität | Leistungsindikator „PhysicalDisk“ | nein |
| Netzwerkdurchsatz, Adapter, Latenz, Paketverlust | `NetworkInterface`, ICMP-Ping | nein |
| Top-Prozesse CPU/RAM/GPU | `Process`, Leistungsindikator „GPU Engine“ | nein |
| Monitore, Auflösung, Hz | `QueryDisplayConfig` | nein |
| FPS, Frametimes | PresentMon (ETW) | Admin oder „Leistungsprotokollbenutzer“ |

## Spielerkennung

Nacheinander geprüft wird:

1. Eigene Liste in den Optionen.
2. PresentMon meldet Frames des Vordergrundprozesses (Vollbild oder Spielbibliothek).
3. Die Exe liegt in einer Spielbibliothek (Steam, Epic, GOG, Xbox, Riot, Battle.net, EA, Ubisoft, Rockstar …).
4. Das Vordergrundfenster deckt den Monitor ab und erzeugt mindestens 25 % GPU-Last.

Eine Session startet nach 8 s Stabilität, endet 15 s nach dem letzten Treffer und wird ab der Mindestdauer gespeichert.

## Sicherheit

* Standardmäßig nur `127.0.0.1`. LAN-Bindung nur nach ausdrücklicher Aktivierung; der Server startet dafür neu.
* Jeder API- und WebSocket-Zugriff braucht ein Token, auch lokal. Das verhindert, dass fremde Webseiten im Browser `ws://127.0.0.1` auslesen. Dazu kommt eine Origin-Prüfung.
* Desktop und lokaler Browser nutzen das lokale Token, das nur über Loopback akzeptiert und als HttpOnly-/SameSite=Strict-Cookie gesetzt wird; danach verschwindet es aus der URL.
* Geräte (iPhone, andere PCs) koppeln sich über einen 128-Bit-Pairing-Code, der 10 Minuten gilt. Sie erhalten eigene Tokens, gespeichert wird nur der SHA-256-Hash. Tokens sind einzeln widerrufbar.
* Geräte dürfen weder Netzwerkfreigabe, Geräte und Multi-PC verwalten noch ausführbare Pfade (PresentMon) ändern.
* Nach 10 Fehlversuchen pro IP und Minute folgt eine Sperre von 5 Minuten.
* Tokens entfernter Systeme werden per DPAPI (Benutzerkonto) verschlüsselt.
* Sicherheits-Header: `nosniff`, `X-Frame-Options: DENY`, `no-referrer`. Request-Body maximal 2 MB.
* Es gibt keine Kernel-Treiber im Paket. WinRing0 wird nicht verwendet; PawnIO ist optional und wird separat installiert.

## Performance

* Eine einzige `requestAnimationFrame`-Schleife mit Bildratenbegrenzung (Standard 60 fps). Sie pausiert, wenn das Fenster minimiert oder verborgen ist (zusätzlich `TrySuspendAsync` in WebView2). Während einer Gaming-Session drosselt sie auf 20 fps.
* Diagramme zeichnen nur bei neuen Daten oder Mausbewegung neu. Leuchteffekte entstehen durch zusätzliche Striche statt CSS-Filter oder `shadowBlur`. Lüfter-Rotoren drehen als eigene Compositor-Ebenen.
* Gemessen in der Entwicklungsumgebung (Demo-Modus, Software-Rendering ohne GPU):
  * Dienst: ~0,1–0,6 % CPU, ~100–130 MB RAM, 1–2 ms pro Messung.
  * Oberfläche: 1–3 ms JavaScript pro Frame bei 5120×1440.
  * Die tatsächliche Bildrate auf einer echten GPU war dort nicht messbar.
  * Die eigenen Werte zeigt *Optionen → Diagnose*.
