# RØK1N 1.1.0 – Phase 2, Etappe 1: Sensorik, Grenzwerte, FPS, Energie

Grundlage: Protokoll `rok1n.log` und Hardware-Lab-Export vom 11.12.2026
(Ryzen 7 7800X3D, RTX 4070 SUPER, MSI B650 GAMING PLUS WIFI, 2× Kingston KF560C30-16, Kingston SNV2S1000G).

## Behobene Fehler (mit Ursache)

| Fehler | Ursache | Korrektur |
|---|---|---|
| „CPU-Leistungsindikatoren: Failed to compare two elements“ | Windows liefert die Summeninstanz kleingeschrieben als `0,_total`; der Filter prüfte nur `_Total`, `int.Parse("_total")` warf in der Sortierung | `ProcessorTopology.OrderLogicalInstances`: nur exakt `Zahl,Zahl`, Groß-/Kleinschreibung egal, mehrere Prozessorgruppen, getestet |
| RAM zeigt 85 °C | Es wurde das Maximum **aller** Temperatur-„Sensoren“ des Moduls genommen – darunter der SPD-Grenzwert `Thermal Sensor Critical High Limit = 85 °C` | Grenzwert-Sensoren (`…Limit`, `…Resolution`, NVMe `Warning/Critical Temperature`) sind keine Messwerte mehr; sie dienen jetzt als Grenzwerte. Echte DIMM-Temperatur: 30 °C |
| Mainboard „PCIe x1“ 82–88 °C | Generische Eingangsbelegung des Nuvoton NCT6687D; alle anderen Board-Sensoren 30–36 °C | Wird angezeigt, aber als **unbestätigt** markiert (Ausreißer ≥ 30 °C über Median der übrigen Board-Sensoren) und nicht bewertet |
| CPU-Grafik mit 16 „Kernen“ | LHM benennt beim 7800X3D die 16 Threads `CPU Core #1…#16`; diese wurden als Kerne gezählt | Kernanzahl aus den Kerntakten (8), Threads je Kern (SMT-Paare) zugeordnet |
| Umlaute im Protokoll kaputt (`â€“`) | UTF-8 ohne BOM, Windows PowerShell 5.1 liest ANSI | Protokoll mit UTF-8-BOM, auch nachträglich für vorhandene Dateien |

## Neu

- **Sensorzuordnung plattformneutral** (`SensorMapping`) – getestet mit deinem echten Lab-Export.
- **Gemeldeter vs. effektiver Takt** je Kern und als Mittelwert, klar beschriftet.
- **Plausibilitätsprüfung** (`SensorValidator`): unbestätigt (Ausreißer), statisch (15 min unverändert bei bewegter CPU-Temperatur), unplausibel (Hotspot < Kern). Kennzeichnung im Hardware Lab (inkl. CSV-Spalte „hinweis“), Wärmebild neutral, kein Einfluss auf Health/Warnungen.
- **Hardwareabhängige Temperaturgrenzen mit Quelle** (`ThermalProfiles`), Rangfolge Benutzer > vom Bauteil gemeldet > Hersteller > Richtwert:
  - 7800X3D: kritisch 89 °C (AMD-Spezifikation TjMax), Warnung 82 °C – vorher pauschal 95/85
  - 7900X3D/7950X3D 89, 9800X3D/9850X3D/9900X3D/9950X3D 95, 5700X3D/5800X3D 90, Ryzen 7000/9000 ohne X3D 95 °C
  - Intel: TjMax aus „Distance to TjMax“ des Sensors
  - RTX 40: kritisch 90 °C (NVIDIA-Spezifikation)
  - RAM: vom SPD des Moduls (bei dir 55 / 85 °C), NVMe: vom Laufwerk (bei dir 76 / 78 °C), je Laufwerk einzeln
  - VRAM, Hotspot, VRM, Chipsatz: als „allgemeiner Richtwert“ gekennzeichnet
  - Einstellungen → Grenzwerte: Tabelle mit Herkunft, Quelle, eigener Wert je Bauteil, „Automatisch“ zum Zurücksetzen
  - Migration: alte Pauschalwerte (85/95, 80/88, 95/105, 65/75) werden durch die Automatik ersetzt; selbst geänderte Werte bleiben als eigener Wert erhalten
- **Neue Warnregeln:** Grafikspeicher, RAM-Module, Spannungswandler, Chipsatz.
- **Health-Score ehrlich:** neue Faktoren (VRAM, RAM-Module, VRM); fehlt ein wichtiger Sensor (CPU-Temperatur, CPU-Last, GPU-Temperatur, RAM, SMART) oder ist er auffällig, ist die Note höchstens „STABIL“ mit Begründung. Separater **Sensor-Abdeckungswert** mit Liste (misst / fehlt / auffällig).
- **FPS:**
  - Lows aus einem 30-s-Fenster statt 10 s, Anzeige von Frameanzahl und Fensterlänge
  - „vorläufig“ unter 500 Frames (1 % Low) bzw. 3000 Frames (0,1 % Low) oder < 10 s
  - Session-Werte aus der **vollständigen Frametime-Verteilung** (Histogramm, 0,05 ms Auflösung) statt aus gemittelten Sekundenwerten; Ø FPS = Frames ÷ Zeit; 0,1 % Low und Frameanzahl werden gespeichert
  - Zustände: Quelle fehlt, Berechtigung fehlt, kein Spiel, pausiert/keine Frames, Spiel im Hintergrund – nie fortgeschriebene Werte
  - Pausiertes Spiel im Vordergrund bleibt erkannt (Session reißt nicht ab)
- **Diagramme:** Lücken werden nicht verbunden, Achsen mit Werten/Einheit und Zeit, Hz-Markierungen im Frametime-Diagramm überlappen nicht mehr (inkl. ms-Angabe).
- **Energie:** Aufzeichnungsdauer je Zeitraum, unbekannte Zeiträume schraffiert statt 0 kWh, „gemessen“ nur bei vorhandenem Sensor, Ø pro Tag erst ab 3 Tagen, Jahreshochrechnung erst ab 7 Tagen **und** 24 h Aufzeichnung (mit Begründung), Mindestskala der Balken.
- **PCIe-Link:** Gen1 im Leerlauf wird als Stromsparmodus erklärt; unter Last unter Maximum → Hinweis.
- **CPU-Schema:** CCD mit L3/3D-V-Cache und I/O-Die (Ryzen-Chiplets), Threads je Kern, „8 Kerne · 16 Threads“, Kennzeichnung „schematisch“.

## Getestet vs. nur kompiliert

**Automatisch getestet (Linux-Build, Demo-Modus, echte Sensorliste als Testdaten):**
- 58 .NET-Tests (u. a. Zuordnung mit deinem Lab-Export, Sortierung `0,_total`, Grenzwertprofile, Migration, Health-Begrenzung, Frametime-Perzentile, Energie unbekannt ≠ 0)
- 15 Frontend-Unit-Tests, 25 Playwright-Tests (1920×1080, 5120×1440, iPhone hoch/quer)

**Nur kompiliert – auf deiner Hardware zu prüfen:**
- LHM-Zuordnung live (gleiche Logik wie im Test, aber echte LHM-Objekte)
- Windows-Leistungsindikatoren nach dem Sortier-Fix
- PresentMon-Zustände (pausiert, Hintergrund, Berechtigung) und Session-Lows im echten Spiel
- Protokoll-BOM unter Windows PowerShell 5.1

## Hardware-Abnahme (bitte abhaken)

1. Start: In `rok1n.log` steht **kein** „CPU-Leistungsindikatoren fehlgeschlagen“ mehr.
2. Command Center: CPU-Grafik zeigt **8 Kerne · 16 Threads**, CCD mit „L3 · 3D V-Cache“, je Kern zwei Thread-Balken.
3. CPU-Kachel: „Ø effektiver Takt“ im Leerlauf deutlich unter dem gemeldeten Takt (laut Export ≈ 600 vs. 4000 MHz).
4. RAM-Kachel „DIMM max.“: ≈ 30–45 °C, **nicht** 85 °C.
5. Hardware Lab: Oben Hinweisbox „PCIe x1 … unbestätigt“; die Limit-Zeilen der RAM-Module tragen „Grenzwert“.
6. Thermal Vision: „Mainboard: PCIe x1“ grau mit Kennzeichnung, nicht eingefärbt.
7. Optionen → Grenzwerte: CPU 82/89 „Herstellerangabe“, GPU 83/90, Arbeitsspeicher 55/85 „vom Modul gemeldet“, Laufwerke 76/78 „vom Laufwerk gemeldet“.
8. Health: Note und „Sensorabdeckung …%“ unter dem Score; Health-Details zeigen die Abdeckungsliste.
9. Spiel starten (randloses Fenster): FPS, 1 %/0,1 % Low anfangs „vorläufig“, nach ~30 s nicht mehr (bei > 100 FPS).
10. Esc/Pausenmenü: Hinweis „Spiel pausiert – keine neuen Frames“; Alt+Tab: „Spiel im Hintergrund“; FPS-Verlauf zeigt eine Lücke statt einer Linie.
11. Nach dem Spiel (≥ 2 min): Session mit Ø FPS, 1 % Low und 0,1 % Low.
12. Energy Center: „Aufgezeichnet im Zeitraum“ wächst; Hochrechnung zeigt „noch nicht belastbar“ bis 7 Tage/24 h.
13. GPU-Kachel im Leerlauf: „Gen1 x16“ mit „Stromsparmodus · max. Gen4 x16“; im Spiel Gen4.
14. `Get-Content …\rok1n.log -Tail 20` zeigt Umlaute korrekt.

## Nächste Etappe

Etappe 2 (Stabilisierung) und 3 (Design-System und alle Ansichten).
