# RØK1N 1.1.1 – Phase 2, Etappe 2: Stabilisierung

## Bestätigt auf deiner Hardware (Protokoll 1.1.0, 11.12.2026 17:02)

- Der Fehler „CPU-Leistungsindikatoren: Failed to compare two elements“ tritt nicht mehr auf.
- Umlaute im Protokoll werden korrekt dargestellt.

## Änderungen

| Bereich | Vorher | Jetzt |
|---|---|---|
| Laufwerks- und WMI-Abfragen | liefen im Messtakt (alle 30 s bzw. 10 min) und konnten ihn blockieren – wahrscheinliche Ursache der einen 13,7-s-Messung | laufen im Hintergrund; der Messtakt verwendet bis dahin die letzten Werte |
| Langsame Teilbereiche | nur „Messung dauerte 13,7 s“ | jeder Teilbereich wird gemessen; über 1,5 s steht er mit Namen im Protokoll; Optionen → Diagnose zeigt eine Tabelle „Messdauer je Teilbereich“ |
| Startzeit | Leistungsindikatoren (4,6 s) nach LibreHardwareMonitor (3,1 s) | beide parallel – erwartete Initialisierung ≈ 5 s statt 8 s |
| Standby/Ruhezustand | Lücke wurde nicht erkannt | Messpause > 60 s: laufende Session wird zum letzten Messzeitpunkt beendet, Spitzen- und Plausibilitätserkennung neu begonnen, nichts über die Lücke fortgeschrieben; nach dem Aufwachen wird sofort gemessen |
| PresentMon | beendete sich (z. B. nach Ruhezustand) → FPS bis zum Neustart der App weg | automatischer Neustart, höchstens alle 30 s |
| Update der portablen Version | Daten und PresentMon von Hand kopieren | beim ersten Start einer neuen Version werden Einstellungen, Historie, gekoppelte Geräte und PresentMon aus dem neuesten Vorgängerordner **kopiert** (Original bleibt) |
| Alte Version läuft noch | neue Version holte nur das alte Fenster nach vorn | Abfrage „Andere Version beenden und diese starten?“ |
| Autostart nach Update | zeigte auf die alte EXE | wird automatisch auf die neue Version umgestellt |
| Beschädigte Verlaufsdatenbank | App startete nicht | Datei wird als `history.db.beschaedigt-…` gesichert, neue Datenbank angelegt, Hinweis im Protokoll |

## Messungen

- **Dienst-Dauerlauf** (6000 Messungen ≈ 1 h 40 min im Sekundentakt, Demo-Quelle, mit Health, Warnungen und Historie): Speicherzuwachs 0,36 MB, 0,4 ms je Messung (ohne Sensorabfrage).
- **Oberfläche** (4 min, 2560×1440, alle 10 s Ansichtswechsel): JS-Speicher stabil 3,3–4,4 MB ohne Trend, 230 DOM-Knoten, keine Fehler.
- Tests: 63 .NET, 15 Frontend-Unit, 25 Playwright – alle bestanden.

## Getestet vs. nur kompiliert

Automatisch getestet: Standby-Lücke, Dauerlauf, beschädigte Datenbank, Datenübernahme aus der Vorversion, Protokoll-BOM.
Nur kompiliert, auf deinem PC zu prüfen: Windows-Standby-Ereignis, PresentMon-Neustart, Versionswechsel-Abfrage, Autostart-Umstellung, Zeitmessung der echten Sensorbereiche.

## Abnahme

1. Neue Version in einen **neuen** Ordner entpacken und starten, ohne etwas zu kopieren → Einstellungen, Verlauf und FPS (PresentMon) sind da. Im Protokoll: „Daten der Vorversion übernommen aus …“.
2. Läuft 1.1.0 noch → Abfrage zum Versionswechsel erscheint.
3. Protokoll: „Initialisierung abgeschlossen in …“ deutlich unter 8 s.
4. Optionen → Diagnose → „Messdauer je Teilbereich“ aufklappen und mir die Tabelle schicken (zeigt, welcher Bereich auf deinem PC langsam ist).
5. PC in den Standby, nach ein paar Minuten aufwachen → Protokoll: „Fortsetzen nach Standby“ und „Messpause von … s erkannt“; die Live-Werte laufen sofort weiter.
