# RØK1N 1.4.0 – Phase 3 „Immersion Update“, Etappe 1

Immersive Mode, Cockpit, System-Core 3.0, Dynamic Cockpit Engine und OLED Black Edition.

## Immersive Mode
- Randloses Vollbild ohne Titelleiste und Taskleiste. In der Desktop-App ist es ein eigenes Fenster auf dem gewählten
  Bildschirm (Optionen → Windows), im Browser das Browser-Vollbild.
- Öffnen: Schaltfläche **Immersive** oben rechts, **F11** im Dashboard oder global **Strg+Alt+C** (Desktop-App).
- Die Navigation erscheint bei Mausbewegung und blendet sich nach 2,5 s wieder aus. Der Mauszeiger verschwindet ebenfalls.
  Die Dauer ist einstellbar, mit **N** lässt sich die Navigation anheften.
- Tasten: **1–6** Ansicht (Cockpit, Command, Gaming, Thermal, Energie, Lab) · **M** Cockpit-Zustand automatisch/fest ·
  **T** Theme · **F** Browser-Vollbild · **?** Hilfe · **Esc** beenden.
- Weiche Übergänge über View Transitions, sonst eine CSS-Überblendung. Bei „Bewegung reduzieren“ entfallen sie.
- Optional: **beim Start direkt im Immersive Mode öffnen** (Optionen → Cockpit & Immersive). Esc öffnet danach das
  normale Dashboard.
- Startansicht wählbar: Cockpit oder das bisherige Widget-Layout (Command). Die Widget-Positionen bleiben dort frei
  konfigurierbar.

## Cockpit (neue Ansicht, auch im normalen Dashboard unter „Cockpit“)
- Komposition für 32:9: System-Core in der Mitte, CPU links, GPU rechts, zwei konfigurierbare Flügel außen,
  darunter ein Telemetrie-Band über die volle Breite (Auslastung, Temperaturen, Leistung, CPU/GPU/System-Watt).
- **Datenleitungen** CPU → Core ← GPU mit je drei Bahnen: Auslastung (Tempo der Impulse), Leistung (Dichte),
  Temperatur (Farbe relativ zur Warnschwelle). Ohne Messwert bleibt die Bahn ruhig.
- Anpassung an die Auflösung: ab 2,6:1 fünf Spalten, bei 16:9 drei Spalten mit den Flügeln als untere Reihe,
  schmal untereinander.
- Flügel je Zustand (Leerlauf, Gaming, Workload) in den Optionen wählbar. Alle Widgets aus der Registry sind möglich.
- Antippen bzw. Klicken öffnet die Detailansicht (CPU, GPU, Health, Module).

## System-Core 3.0
- Neue Ebenen im Cockpit: räumliche Orbitalbahnen je Komponente (vordere und hintere Hälfte getrennt gezeichnet;
  Datenpakete mit Tempo und Anzahl aus der gemessenen Last), Temperatur-Halbringe (links CPU, rechts GPU) mit Skala,
  Warn- und kritischer Marke aus den hardwareabhängigen Grenzwerten, ein Punktring für die Sensorabdeckung.
- Im Zentrum der Health-Score, beim Spielen FPS mit 1 % Low und Frametime.
- Die bestehenden Theme-Identitäten (Reactor, Hex, Iris, Glyph, Monolith) bleiben erhalten.
- Alles nur aus Messwerten: Fehlt ein Wert, gibt es keine Bewegung und keinen Ring.

## Dynamic Cockpit Engine (`web/src/lib/cockpit.ts`)
| Zustand | Eintritt | Austritt |
|---|---|---|
| Gaming | erkannte Session (sofort) | Session-Ende |
| Workload | CPU oder GPU ≥ 45 % für 8 s | < 30 % für 15 s |
| Thermal Alert | Messwert ≥ Warnschwelle für 3 s (sofort, ohne Mindestdauer) | 3 °C unter der Schwelle für 20 s |
| Leerlauf | sonst | – |

- Jeder Zustand bleibt mindestens 12 s (einstellbar). Ausnahmen sind Thermal Alert und Spielstart.
- Thermal Alert hebt die betroffene Bay hervor, nennt die Ursache verständlich mit Grenzwertquelle
  (z. B. „GPU-Kern: 86 °C – über der Warnschwelle von 83 °C (Herstellerangabe)“) und bietet direkten Zugriff auf die
  Sensorwerte. Sensoren mit dem Status „unbestätigt“ lösen keinen Alarm aus.
- **Nachtmodus** aus, an oder nach Zeitplan (auch über Mitternacht): stark gedimmt, weniger Farbe, 24 fps.
- **Leerlauf: 30 fps** statt 60 → weniger Last durch die App selbst.
- Alle automatischen Wechsel lassen sich abschalten, einzeln oder insgesamt. Ein fester Zustand ist wählbar.

## OLED Black Edition (Theme „OLED BLACK“)
- Absolutes Schwarz (#000000) für Flächen, Rail und Top-Bar. Keine leuchtenden Kartenhintergründe.
- Instrumente schweben: keine Rahmen, nur eine präzise Cyan-Lichtkante oben und links, dazu Titan-Ecken.
- Sehr zurückhaltendes Punktraster (35 % Deckkraft, zur Mitte maskiert), hoher Kontrast der Messwerte,
  violette Energieimpulse.

## Weitere Änderungen
- Live-Diagramme: Die Historie wird beim Laden auch dann eingefügt, wenn schon Live-Werte angekommen sind.
  Vorher blieben Diagramme nach einem Neuladen manchmal leer.
- „Cinema“ heißt jetzt „Immersive“. Die alte Adresse `/cinema` funktioniert weiter.

## Tests
- vitest: `tests/cockpit.test.ts` (8 Fälle: Hysterese, Mindestdauer, Thermal-Austritt, Nachtplan über Mitternacht,
  Abschalten, fester Zustand) – insgesamt 27/27.
- Playwright (5120×1440): Cockpit-Komposition, Immersive (keine Rail/Top-Bar, Ausblenden und Einblenden der Navigation,
  Tasten 1/4/M/Esc), OLED-Hintergrund. Insgesamt 32 bestanden.

## Status
- **Getestet:** im Browser mit Demo-Daten bei 5120×1440, 2560×1440 und 1920×1080. Thermal Alert wurde mit einem
  abgesenkten GPU-Grenzwert ausgelöst.
- **Nur kompiliert, auf Windows noch zu prüfen:** randloses Immersive-Fenster über der Taskleiste, Start im
  Immersive Mode, Esc schließt das Fenster, Bildschirmwahl.

# RØK1N 1.4.1 – Overlay „Tabelle“

- Neuer Overlay-Stil **Tabelle** (jetzt Standard für neue Installationen): Gruppen mit eigenen Farben
  (Uhrzeit/FPS orange, GPU grün, CPU rot, RAM blau – wahlweise in den Theme-Farben), Werte rechtsbündig mit
  hochgestellter Einheit.
- Neue Werte für alle Overlay-Stile: Uhrzeit (sekundengenau), GPU-Takt, GPU-Watt, VRAM in MB, VRAM-Takt,
  GPU-Lüfter (Prozent laut Treiber, sonst Drehzahl), CPU-Takt, CPU-Watt, RAM in MB, Frametime-Verlauf
  (Spitzen in Warnfarbe).
- Optionen → Overlay → **Vorlage „Komplett-Tabelle“** übernimmt die Auswahl mit einem Klick.
- Wie bisher: eigenes durchsichtiges, klick-durchlässiges Fenster über dem Spiel (randloses Fenster/Fenstermodus),
  **keine** Injektion in den Spielprozess.

# RØK1N 1.4.2 – Sensor-Panel

- Neues **Sensor-Panel**: die Overlay-Tabelle als eigenes randloses Fenster, bildschirmfüllend auf einem zweiten
  Monitor, z. B. einem hochkant gedrehten. Die Schrift skaliert automatisch auf Höhe und Breite. Schwarzer Grund,
  kein Topmost, kein Klick-Durchlass.
- Optionen → Sensor-Panel: ein/aus, Bildschirm (Automatisch = erster hochkant gedrehter Monitor, sonst der letzte).
  Tray-Menü: „Sensor-Panel ein/aus“. War es beim Beenden offen, öffnet es sich beim nächsten Start wieder.
- Im Browser unter `/panel`.
- Korrektur: Die Uhrzeit im Overlay war nach einer gleichnamigen CSS-Klasse fest 18 px groß.

# RØK1N 1.4.3 – Setup

- Neu: **ROK1N-Setup.exe** – Einrichtungsassistent im RØK1N-Stil (Willkommen → Optionen → Installation → Fertig),
  eine einzige Datei mit dem kompletten Programm. Keine PowerShell nötig.
  - Installiert ins Benutzerprofil (`%LOCALAPPDATA%\Programs\ROK1N`, änderbar) ohne Adminrechte; erkennt eine vorhandene
    Installation und aktualisiert sie. Einstellungen, Historie und gekoppelte Geräte (Ordner `data`) bleiben unberührt.
  - Optionen: Startmenü, Desktop, Start mit Windows, **PawnIO-Treiber** (lädt das offizielle Installationsprogramm von
    GitHub und installiert es still), **FPS-Freischaltung** (Gruppe „Leistungsprotokollbenutzer“), **Sensor-Panel**
    (nur wenn ein hochkant gedrehter Monitor erkannt wird), **Firewall-Regel** für das Heimnetz (aus; der LAN-Zugriff bleibt
    trotzdem aus, bis er in RØK1N eingeschaltet wird).
  - Alle Schritte mit Administratorrechten laufen gesammelt nach **einer** UAC-Abfrage. Wird sie abgelehnt, ist der Rest
    trotzdem installiert.
  - Eintrag in „Apps & Features“ mit Deinstallation (`ROK1N.exe --uninstall`): entfernt Verknüpfungen, Autostart,
    Firewall-Regel und den Programmordner; Einstellungen und Historie nur auf Nachfrage.
- **PresentMon 2.6.1** (MIT) liegt jetzt im Paket (`tools`), die FPS-Messung braucht keinen eigenen Download mehr.
- Plattformneutraler Teil (`Rok1n.Core/Setup/InstallPayload`): Entpacken mit Zip-Slip-Schutz und atomarem Ersetzen,
  Ordner `data` geschützt, `desktop.json` wird ergänzt statt ersetzt. Tests: `InstallPayloadTests` (3).

**Status:** kompiliert; die Installationslogik ist getestet. Der Assistent selbst (Fenster, UAC, Verknüpfungen,
PawnIO-Installation, Deinstallation) ist unter Windows noch nicht geprüft.
