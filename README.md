# RØK1N // SYSTEM CONTROL

Echtzeit-Hardwaremonitor für Windows-Gaming-PCs: ein futuristisches Command Center für 32:9-Ultrawide-OLEDs, das auch auf normalen Monitoren, Notebooks und als PWA auf dem iPhone läuft.

**Monitoring zuerst.** RØK1N ändert keine Spannungen, Taktraten, BIOS-Einstellungen oder Power Limits. Einzige Ausnahme: Mainboard-Lüfter im versteckten, ausdrücklich einzuschaltenden Expertenmodus (siehe `docs/EXPERTENMODUS-LUEFTER.md`). Alle Daten bleiben lokal, es gibt keine Cloud, kein Konto und kein Abo.

---

## Schnellstart (Windows 11)

1. `ROK1N-win-x64.zip` entpacken (oder den Installer ausführen) und `ROK1N.exe` starten.
2. RØK1N startet **ohne Adminrechte**. Damit laufen GPU (NVML), CPU-Auslastung und -Takt, RAM, Laufwerke, Netzwerk, Prozesse und Monitore.
3. Für **CPU-Temperaturen, Mainboard-Lüfter, Pumpen, Spannungen und VRM-Werte**:
   * den PawnIO-Treiber installieren (https://pawnio.eu, ersetzt den unsicheren WinRing0-Treiber),
   * in RØK1N unter *Optionen → Windows → Erweiterte Sensoren* auf „Mit Adminrechten neu starten“ klicken.
4. Für **FPS, 1 % Low und Frametimes**: `PresentMon.exe` liegt nach `build.ps1` im Ordner `tools`. Benötigt werden Adminrechte *oder* die Mitgliedschaft in der Windows-Gruppe „Leistungsprotokollbenutzer“:
   ```powershell
   Add-LocalGroupMember -Group "Leistungsprotokollbenutzer" -Member $env:USERNAME   # als Admin, danach ab- und anmelden
   ```

Voraussetzung ist die Microsoft Edge WebView2-Laufzeit; unter Windows 11 ist sie vorinstalliert.

### Tastenkombinationen (global)

| Aktion | Standard |
|---|---|
| Gaming-Overlay ein/aus | `Strg+Alt+O` |
| Hauptfenster zeigen/verbergen | `Strg+Alt+N` |
| Stealth-Leiste | `Strg+Alt+S` |
| Cinema-Modus | `Strg+Alt+C` (`Esc` schließt) |

Die Tastenkombinationen lassen sich in `desktop.json` im Datenordner ändern.

### iPhone als Companion

1. *Optionen → Mobile & Netzwerk → LAN-Zugriff* einschalten. Die Windows-Firewall fragt dann einmal nach (privates Netzwerk erlauben).
2. „Gerät koppeln“ wählen und den QR-Code mit der iPhone-Kamera scannen. Der Code gilt 10 Minuten.
3. In Safari über *Teilen → Zum Home-Bildschirm* als App installieren.

Jedes Gerät erhält einen eigenen Schlüssel, den du jederzeit widerrufen kannst. Ohne aktivierten LAN-Zugriff lauscht RØK1N ausschließlich auf `127.0.0.1`.

### Mehrere PCs

Auf dem zweiten PC (Notebook, Heimserver) RØK1N oder den kopflosen Agenten starten:

```powershell
.\ROK1N.Agent.exe --lan            # gibt Adresse und Pairing-Code aus
```

Danach im Haupt-PC unter *Systeme → System hinzufügen* Adresse und Code eintragen. Jedes System misst selbst und behält seine eigene Historie.

---

## Ansichten

| Ansicht | Inhalt |
|---|---|
| **Command Center** | Frei anpassbares Cockpit mit System-Core, CPU-Die, GPU-Karte, Instrumenten, RAM, Laufwerken, Netzwerk, FPS, Kühlung und Leistung. Standardlayouts für 32:9, 16:9, Notebook und Diagnose. |
| **Gaming** | FPS, 1 % / 0,1 % Low, Frametime-Graph, Lasten, Temperaturen, VRAM/RAM, Leistung, letzte Sessions. |
| **Hardware Lab** | Alle Sensoren mit Suche, Filtern, Min/Max/Mittel und CSV-Export. |
| **Thermal Vision** | Schematische Wärmekarte. Nur gemessene Bauteile werden eingefärbt, nicht gemessene bleiben schraffiert. |
| **Energy Center** | Gemessene CPU-/GPU-Leistung, geschätzter Gesamtverbrauch (klar gekennzeichnet), Tag/Woche/Monat/Jahr, Kosten, Energie je Spiel. |
| **Verlauf** | 1 h, 24 h, 7 Tage, 30 Tage oder frei wählbar; Min/Ø/Max, Temperaturspitzen, Session-Vergleich, CSV/JSON-Export. |
| **Systeme** | Übersicht aller gekoppelten PCs. |
| **Warnungen** | Aktive Warnungen, Regeln mit Grenzwerten, Verlauf. Heuristiken sind als „Hinweis“ gekennzeichnet. |
| **Cinema** | Vollbild ohne Navigation, auf einem wählbaren Monitor. |
| **Stealth** | Schmale Monitoring-Leiste am Bildschirmrand. |
| **Overlay** | Transparentes, klick-durchlässiges Fenster über dem Spiel. |

**Themes:** RØK1N, CYBERPUNK, REACTOR, NVIDIA, ARCTIC, MATRIX, MIDNIGHT GOLD, STEALTH. Jedes Theme bringt eigene Instrumente (Bogen, Segmente, Haarlinie, Uhr), eine eigene Kernform, eigene Partikel und Raster.

**OLED-Schutz:** Pixel Shift, automatisches Dimmen, Ausblenden statischer Elemente, Screensaver, regelbare Leuchtstärke. Das *verringert* das Einbrenn-Risiko, ein vollständiger Schutz ist nicht möglich.

---

## Ehrliche Angaben: Datenquellen und Grenzen

* **Keine erfundenen Werte.** Fehlt ein Sensor, zeigt RØK1N „—“ und wertet ihn im Health-Score nicht.
* **Gesamtverbrauch = Schätzung:** (CPU-Package + GPU-Board-Power + einstellbare Pauschale) ÷ Netzteil-Wirkungsgrad. Exakte Werte liefert nur ein Messgerät an der Steckdose. Bei Notebooks im Akkubetrieb ist die Entladerate ein echter Messwert.
* **Health-Score:** 100 − Summe nachvollziehbarer Abzüge (Temperaturen relativ zu deinen Grenzwerten, Throttling, RAM, freier Speicher, SMART). Die Aufschlüsselung steht im Widget *Health-Details*.
* **Overlay:** Funktioniert über Spielen im Fenster- bzw. **randlosen Vollbildmodus**. Bei *exklusivem* Vollbild zeichnet Windows keine fremden Fenster darüber. Alternativen: randloses Fenster im Spiel wählen, Stealth-Leiste auf einem zweiten Monitor oder das iPhone. RØK1N injiziert nichts in Spiele und berührt keine Anti-Cheat-Systeme.
* **Overlay-Transparenz:** Sie nutzt WebView2 mit transparentem Hintergrund. Falls dein System das Overlay schwarz statt transparent darstellt, `"OverlayOpaqueFallback": true` in `desktop.json` setzen. Das Overlay wird dann als kompakter, deckender Block angezeigt.
* **Mobile über LAN:** Die Verbindung läuft per HTTP im lokalen Netz (kein Zertifikat). Deshalb gibt es auf dem iPhone keinen Service Worker bzw. Offline-Cache; die Homescreen-Installation funktioniert trotzdem. Nur in vertrauenswürdigen Netzen aktivieren.
* **CPU-Throttling:** erkennbar bei Intel (Abstand zu TjMax). Bei AMD meldet LibreHardwareMonitor keinen Throttling-Sensor, dort bleibt der Wert „—“.
* **Hardwarevalidierung:** RØK1N wurde in einer Linux-Umgebung entwickelt und gegen Windows cross-kompiliert. Echte Sensorwerte mit RTX 4070 SUPER, 5120×1440-OLED und PresentMon konnten dort **nicht** geprüft werden. Getestet sind Logik, API, Sicherheit, Oberfläche (Screenshots in 5120×1440, 2560×1440, 1920×1080, iPhone hoch/quer) und der Demo-Modus.

---

## Entwicklung

```powershell
# Voraussetzungen: .NET 10 SDK, Node.js 22+
cd web; npm ci; npm run build; cd ..
dotnet run --project src\Rok1n.Headless -- --demo          # Demo-Modus, Link mit Token wird ausgegeben
cd web; $env:ROK1N_URL="http://127.0.0.1:47800"; npm run dev   # Frontend mit Hot Reload
```

Tests:

```powershell
dotnet test tests\Rok1n.Tests          # 34 Unit- & Integrationstests (Health, Alerts, Historie, Energie, Sessions, API, Auth, WebSocket)
cd web; npx vitest run                  # Frontend-Logik (Layout, Formatierung, Farben)
npx playwright install chrome; npx playwright test   # 23 E2E-Tests gegen den echten Agenten im Demo-Modus
```

Release: `.\build.ps1` erzeugt `artifacts\ROK1N-win-x64.zip` und, falls Inno Setup 6 installiert ist, den Installer.

**Portabler Modus:** Liegt eine Datei `portable.flag` neben `ROK1N.exe` (oder wird `--portable` übergeben), speichert RØK1N alles in `.\data` statt in `%LOCALAPPDATA%\ROK1N`.

Architektur: siehe [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md).
