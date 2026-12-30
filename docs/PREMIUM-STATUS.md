# RØK1N // AMBIENT STUDIO – Premium Experience: Bestandsaufnahme und Plan

Stand: 1.10.0 (Etappe 1). „Automatisch getestet“ heißt xUnit/Vitest/Playwright mit simulierten Geräten.
„Hardware“ heißt vom Nutzer an der eigenen Hardware bestätigt.

| Abschnitt | Stand | Etappe |
|---|---|---|
| 1 Hardware-Visualisierung | **neu in 1.10.0:** 2.5D-Bühne mit zwei statischen Ebenen (Tisch/Gehäuse/Körper bzw. Tastenkappen) und Lichtebenen pro Bild. Gekrümmter 32:9-Monitor mit schmalem Rahmen, Fuß, Dashboard-Miniatur mit echten Messwerten, Hinweis „nicht steuerbar“. Tastatur mit Aluminiumgehäuse, Kappen, beleuchteten Beschriftungen, Licht zwischen den Kappen, Reflexion auf dem Mauspad. Mauspad mit Webstruktur und weichen Übergängen zwischen den echten Zonen. Gehäuse mit Glas, Mainboard, Kühlkörpern, Tower-Kühler, RAM, Grafikkarte, Kabeln, Netzteilabdeckung, Lüftern mit Ringen und Lichtschein. Bei ausgeschaltetem Licht erkennbar. | 1 ✔ |
| 2 Interactive Desk Studio | **neu:** maßstäbliche Größen (cm), automatisches Einpassen, Zoomstufen mit Anzeige, Verschieben, Drehen, Größe, Auswahl per Klick mit Kontur, Hover, Gerätenamen (abschaltbar), Rückgängig/Wiederholen (Strg+Z/Y), gespeicherte Layouts, fünf Tischplatten, Schräg- und Draufsicht, Vollbild ohne Bedienelemente. Effekte berücksichtigen die Drehung (Engine). | 1 ✔ |
| 3 Fan Studio | vorhanden: Anschluss anblinken, Lüfteranzahl, LEDs je Lüfter, Hub gespiegelt, Position (Front/Oben/Hinten/Unten/Seitlich/CPU-Kühler/Radiator), Startpunkt, Richtung, Reihenfolge. Fehlt: geführter 7-Schritte-Assistent, eigene Namen, Gruppen, Normal-/Technikansicht der Kanalnamen | 2 |
| 4 Keyboard Studio 2.0 | ISO-DE-Layout aus den echten OpenRGB-Namen (1.9.4), ISO-Enter, Umschalttasten korrekt; Auswahlrechteck, Mehrfachauswahl, Reihen, Gruppen, eigene Zonen, Verlauf, Pipette, Rückgängig/Wiederholen (vorher). **Neu:** Malen und Radieren durch Überstreichen, Kopieren/Einfügen (Strg+C/V), Import/Export von Tastaturprofilen (über Tastennamen), Statusleiste (Auswahl, Werkzeug, Farbe, Ebene), Kontur unabhängig von der LED-Farbe, LED-Kalibrierung (Taste anklicken → echte LED leuchtet 3 s) | 1 ✔ |
| 5 Effekt-Labor | vorhanden: Bibliothek mit Kategorien, Suche, Ebenen mit Drag-and-drop, Sichtbarkeit, Solo, Duplizieren, Deckkraft, Masken. Fehlt: Favoriten/Zuletzt für Effekte, Geräte-/Typfilter, Listen-/Galerieansicht, kompakter Farbpicker als Popover, einklappbare „Erweitert“-Gruppe, Gruppieren | 3 |
| 6 Timeline | fehlt (Lauflicht in Klickreihenfolge vorhanden) | 4 |
| 7 Music Reactor Studio | vorhanden: WASAPI-Loopback, 16 Bänder, Beat, drei Audio-Effekte. Fehlt: eigener Arbeitsbereich, Band→Gerät-Zuordnung, Hüllkurve, weitere Effekte | 5 |
| 8 Screen Sync Studio | vorhanden: GDI-Abtastung 48×27, zwei Effekte, Sättigung/FPS. Fehlt: Zonen-Editor, Schwarzwert, Verzögerung, HDR-Umrechnung | 6 |
| 9 Konfliktmanager | vorhanden: Erkennung laufender RGB-Programme. Fehlt: anklickbare Detailansicht, Zuständigkeit je Gerät, Unterscheidung laufend/nachgewiesen | 7 |
| 10 Szenen-Galerie | vorhanden: Kategorien, Suche, Favoriten, Zuletzt, Kontextmenü, Live-Vorschau, Farbschemas (1.9.x). Fehlt: animierte Hover-Vorschau, eigene Bildsprache je Szene ausbauen | 9 |
| 11 Ambient Remote | vorhanden: Handy-Seite „Licht“ (Szenen, Helligkeit, Farbschemas) mit Freigabe. Fehlt: Einhand-Ansicht, Geräte einzeln, Farbe, Tempo, Nachtmodus | 8 |
| 12 Showcase-Szenen | fehlt | 9 |
| 13 Responsive | laufend je Etappe; geprüft 5120×1440, 2560×1440, 1920×1080, 1366×768 | jede |
| 14 Performance | vorhanden: Effekt-FPS, Frame-Zeit, Schreibzeit je Provider. **Neu:** Bühne zeichnet statische Ebenen nur bei Änderungen. Fehlt: Qualitätsstufen Eco/Balanced/Ultra/Showcase, Pausieren unsichtbarer Vorschauen | 9 |
| 15 Tests | xUnit 132, Vitest 65, Playwright 38 | jede |

## Hardware-Status (vom Nutzer bestätigt)
- Bestätigt: HyperX Alloy Origins (Licht nach Beenden von NGENUITY), Corsair MM700, MSI B650 (Direct-Modus).
- Nicht verifiziert: neues ISO-Layout auf der echten HyperX, LED-Kalibrierung, Drehung auf echter Hardware, Audio-/Bildschirm-Erfassung, Handy-Seite.

## Complete Hardware Visual Overhaul / Digital Twin Engine (ab 1.13.0)
| Bereich | Stand 1.13.0 | Etappe |
|---|---|---|
| Twin-Registry (zentrale Definition: ID, Hersteller/Modell, Asset-Paket, Ebenen, Beleuchtung, Sensoren) | **neu:** web/public/twin/registry.json + lib/twin.ts, von der Tastaturansicht genutzt; Ersatzmodelle sichtbar gekennzeichnet | 1 ✔ (Grundlage) |
| HyperX Alloy Origins | **neu gerendert:** durchleuchtete Legenden als eigene Ebene, Lichtaustritt unter den Kappen, farbige Reflexe auf der Platte, Gauß-Glow, Farbtreue, ISO-Enter in L-Form, DE-Doppelbeschriftung, kurzes Kabel, Einpassen in die Fläche | 1 ✔ |
| Vorschau-Helligkeit (§9) | **neu** (Tastaturansichten) | 1 ✔ |
| Corsair MM700, Samsung G9 | **1.14.0:** Produktmodelle mit Zonenlicht je Pass, Zonen-Editor (MM700), Bildschirminhalte mit echten Messwerten, Rückleuchte als nicht steuerbar (G9) | 2 ✔ |
| Gehäuse mit Innenleben, Lüfter, Cinematic Desk 2.0 | **1.15.0:** Gehäuse (Cinematic/Innenansicht), 6 Lüfter mit 24 Segmenten je Ring, Gesamtansicht als gemeinsame Komposition; graue Kulisse entfernt | 3 ✔ |
| Thermal/Load/Airflow Vision, Exploded View, Konfigurator | **1.16.0:** Thermal/Load/Airflow auf dem Gehäusezwilling, Sensorzuordnung zentral; Explosion weiter im 3D-Schema; Gehäuse-/Lüfterpositionen über die Lüfter-Einrichtung | 4 ✔ · **1.20.0:** zentrale Engine (aktiver Satz für alle Ansichten), Konfigurator mit Schemavorschau, Varianten, optionales lokales Blender-Rendern mit Cache, gerenderte Explosion mit Ebenen-Übergang, Hybrid-Instrumente, Airflow-Partikel, Cinematic Showcase, Command-Center-Kachel, Leistungsanzeige · **1.19.0:** Premium-Zwilling (Lüfter, RTX 4070 SUPER, Mainboard, AIO, RAM, Materialien) · **1.18.0:** Gehäuse AirForce GT1 nach Fotos, Plattform, Inspector, Kamerafokus, Seitenwand, Hybrid, Verläufe · **1.17.0:** Studiolicht, halbtransparentes Thermal-Overlay, Absolut/Zustand, anheftbare Beschriftungen |
