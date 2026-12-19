# Expertenmodus „Lüfter“ (1.5.0)

Einzige Funktion in RØK1N, die Hardware verändert. Ausdrücklich vereinbarte Ausnahme von der Nur-lesen-Regel.
Spannungen, Taktraten, Power Limits, BIOS-Einstellungen und Grafikkarten-Lüfter bleiben unberührt.

## Freischalten
1. RØK1N mit Administratorrechten starten (Optionen → Windows → „Mit Adminrechten neu starten“).
2. Optionen → Über RØK1N → **7× auf die Versionsnummer tippen**. Der Bereich „Expertenmodus: Lüfter“ erscheint.
3. Warnhinweis lesen, Häkchen setzen, „Expertenmodus einschalten“.

Nur am PC selbst bedienbar. Handy, LAN und der reine Agent (ohne Desktop-App) haben keinen Zugriff.

## Bedienen
- Anschluss anhaken → Vorschlagskurve erscheint. Punkte ziehen (oder mit Pfeiltasten verschieben).
- Temperaturquelle: CPU, GPU oder der höhere von beiden.
- „Kurven 60 s testen“ → RØK1N steuert 60 Sekunden. **Übernehmen** speichert, sonst geht alles automatisch zurück.
- „Alle Lüfter an das BIOS zurückgeben“ jederzeit, auch über das Beenden von RØK1N.

## Sicherungen (im Dienst, nicht nur in der Oberfläche)
| Sicherung | Verhalten |
|---|---|
| Untergrenzen | Pumpe ≥ 50 %, CPU-Lüfter ≥ 20 %, Gehäuselüfter ≥ 20 %. Kurven darunter werden abgelehnt. |
| Kurvenregeln | 2–8 Punkte, steigend, spätestens bei der Warnschwelle 100 %. |
| Notfall | CPU, GPU oder GPU-Hotspot ≥ Warnschwelle → alle gesteuerten Lüfter 100 %, Ende erst 5 °C darunter. |
| Sensor fehlt | Der betroffene Anschluss geht sofort zurück an das BIOS. |
| Schreibfehler | Alle Anschlüsse zurück an das BIOS, Steuerung aus. |
| Testlauf | 60 s, ohne Bestätigung automatisch verworfen. |
| Standby | Sofort an das BIOS, nach dem Aufwachen 10 s Pause. |
| Beenden / Setup / Deinstallation | Sauberes Beenden gibt alles an das BIOS zurück (Setup und Deinstallation bitten RØK1N zuerst darum). |
| Absturz / Task-Manager | Wächterprozess (`ROK1N.exe --fan-watchdog`) bemerkt das Ende und gibt alles an das BIOS zurück. Protokoll: `data\fan-watchdog.log`. |
| Restspur | Bleibt `fan-control.active` liegen, gibt der nächste Start sofort alles frei. |
| Messtakt | Solange gesteuert wird, mindestens jede Sekunde – auch ohne offenes Fenster. |

Jede Änderung steht im Diagnoseprotokoll.

## Stand der Prüfung
- **Getestet:** Kurvenregeln, Zustandsautomat (Testlauf, Notfall, Sensorausfall, Schreibfehler, Standby, Restspur) mit xUnit; Bedienung im Demo-Modus mit Playwright.
- **Nur kompiliert, auf echter Hardware ungeprüft:** Ansteuerung des NCT6687D über LibreHardwareMonitor, Wächterprozess, Rückgabe an das BIOS.
- **Erster Test auf dem Referenzsystem:** Gehäuse offen, nur einen Gehäuselüfter wählen, 60-s-Test, Drehzahl beobachten, „Verwerfen“, prüfen, dass das BIOS wieder übernimmt. Danach RØK1N im Test per Task-Manager beenden und prüfen, dass der Lüfter zur BIOS-Kurve zurückkehrt. Erst dann CPU-Lüfter/Pumpe.

## Vorschläge nach Einsatz (1.5.1)
Vier Vorlagen über den Kurven. Ein Klick setzt sie für die angehakten Anschlüsse (ohne Haken: für alle, die sich drehen); danach wie immer 60 s testen.

| Vorschlag | Wann | Wirkung |
|---|---|---|
| Leise | Office, Surfen, Filme, abends | Bis ~55 °C nahe der Untergrenze, 100 % 3 °C unter der Warnschwelle |
| Ausgewogen | Alltag | Gleichmäßiger Anstieg ab 35 °C (auch der Startwert beim Anhaken) |
| Gaming | Spiele, GPU liefert die Hauptwärme | Gehäuselüfter folgen der GPU, CPU-Lüfter der CPU |
| Dauerlast | Rendern, Kompilieren, Benchmarks | Früh hohe Drehzahl, 100 % 8 °C unter der Warnschwelle |

„passt gerade“ markiert den Vorschlag zur aktuellen Nutzung (Spiel erkannt → Gaming, CPU ≥ 60 % → Dauerlast, fast Leerlauf → Leise).
Die Vorschläge sind Ausgangspunkte, keine für das jeweilige System gemessenen Bestwerte. Alle halten die Untergrenzen ein und werden für verschiedene Warnschwellen automatisch geprüft (Vitest).

## 1.5.2 – erster Hardwaretest (Referenzsystem, 18.12.2026)
- **Bestätigt:** CPU Fan steuerbar (33,6 % → ~925 U/min statt ~1060), Rückgabe an das BIOS nach Verwerfen/Ablauf.
- **System Fan #3** reagierte nicht (1648 U/min trotz 35,8 %) – vermutlich 3-Pin-Lüfter mit Anschluss im PWM-Modus; im BIOS auf DC stellen.
- **Fehler gefunden und behoben:** „Task beenden“ im Task-Manager beendete die ganze Prozessgruppe samt Wächter. Der Wächter startet jetzt über einen
  kurzlebigen Zwischenprozess (kein lebender Elternprozess, nicht mehr Teil der Gruppe), hält einen Mutex und wird während der Steuerung
  alle 5 s geprüft; fehlt er und lässt sich nicht neu starten, gehen alle Lüfter an das BIOS.
- Wird RØK1N danach **ohne** Adminrechte gestartet und liegt noch eine Steuerungsmarkierung, zeigt die Kopfleiste „Lüfter prüfen: Adminrechte nötig“.
- Erneuter Absturztest auf Hardware steht aus.
- WebView2: eigener Datenordner beim Admin-Start, Wiederholung bei E_ABORT (Fehler „WebView2-Laufzeit fehlt … E_ABORT“ nach „Mit Adminrechten neu starten“).

## 1.5.3 – Setup
- „Access to the path is denied“ beim Update: Eine Datei im Programmordner war noch von einem Prozess mit Adminrechten belegt
  (vermutlich PresentMon, das nach einem harten Beenden von RØK1N weiterlief). Das Setup beendet jetzt auch PresentMon aus dem eigenen Ordner,
  beendet RØK1N mit Adminrechten über eine Windows-Abfrage, überspringt unveränderte Dateien und nennt bei einer belegten Datei deren Namen.
