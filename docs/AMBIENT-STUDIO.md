# AMBIENT STUDIO – Etappe A (1.6.0)

Herstellerübergreifende Lichtsteuerung in RØK1N. **Standardmäßig aus.** Ohne Einschalten berechnet RØK1N nur eine Vorschau.

## Einrichten (echte Geräte)
1. **OpenRGB** über das RØK1N-Setup installieren (Option „OpenRGB für Ambient Studio“, ab 1.6.1) – oder selbst von openrgb.org.
2. RØK1N startet das installierte OpenRGB bei Bedarf automatisch: minimiert, SDK-Server nur auf 127.0.0.1:6742
   (abschaltbar unter Ambient → Geräte). Für RAM und manche Mainboard-Beleuchtung braucht OpenRGB Adminrechte –
   startet RØK1N mit Adminrechten, erbt OpenRGB diese.
3. In OpenRGB prüfen, ob Tastatur, Mauspad und Mainboard/ARGB erkannt werden (OpenRGB braucht dafür ggf. Adminrechte).
4. Hersteller-Programme (iCUE, NGENUITY, MSI Center/Mystic Light, SignalRGB …) beenden oder deren Beleuchtung ausschalten –
   sonst überschreiben sie die Farben. RØK1N zeigt laufende Programme unter **Diagnose → Konflikte**.
5. RØK1N → **Ambient** → **Geräte**: OpenRGB muss „verbunden“ zeigen. Danach oben rechts **einschalten** und bestätigen.

## Was Etappe A kann
| Bereich | Inhalt |
|---|---|
| Schnittstellen | OpenRGB-SDK (Protokoll 3, nur lokal), Simulation (deutlich gekennzeichnet) |
| Sicherheit | Steuerung nur von Geräten mit Echtzeit-Modus „Direct“; nie SAVEMODE, nie Firmware; Lüfter-/Pumpendrehzahl unberührt; Wiederherstellung des vorherigen Modus beim Ausschalten/Beenden, nach Absturz beim nächsten Verbinden (`data\rgb-restore.json`) |
| Engine | gemeinsame Zeitbasis, 5–60 fps (Standard 30), langsame Controller max. 20 fps, nur geänderte Farben, optional 15 fps beim Spielen |
| Studio | Schreibtisch-Vorschau mit den tatsächlich berechneten Farben, Drag-and-drop, Gerätedetails, LED-Test (ganzes Gerät / einzelne LED) |
| Keyboard Studio | Tasten einzeln/Rechteck/Gruppen (WASD, Pfeile, F-Tasten, Nummernblock …), HEX/RGB/HSV, Pipette, Verlauf, Helligkeit je Auswahl, eigene Farben |
| Ebenen | beliebig viele Ebenen (max. 16), Deckkraft, Blend-Modi, Solo/Mute, Gerätemasken, Duplizieren, Rückgängig/Wiederholen |
| Effekte | Static, Breathing, Spectrum, Rainbow, Gradient, Wave, Color Pulse, Comet, Scanner, Twinkle, Reactor Core, Plasma Flow, Aurora, Deep Space, Matrix Rain, Cyber Grid, Arctic Frost, Golden Pulse, Warp Drive – ohne Stroboskop |
| Telemetry Sync | 21 Messwerte → Farbverlauf oder Balken, frei wählbare Stützpunkte, Glättung; fehlende/veraltete Werte → Ebene durchsichtig |
| Szenen | Gaming Reactor, Thermal Vision, Cyberpunk City, Deep Space, OLED Black, Founder Edition, Stealth, Aurora, Regenbogen; eigene Szenen, Import/Export (JSON) |
| Automation | Spiel erkannt → Szene (danach zurück), Nachtzeit → Szene, Warnungen als sanftes Pulsieren, Boot-Sequenz |
| Diagnose | Provider-Status, Konflikte, technische Gerätedaten, bereinigter Bericht (ohne Seriennummern/Gerätepfade) |

## Samsung Odyssey OLED G9 (G93SD)
Samsung beschreibt CoreSync/Core Lighting+ nur über das Monitormenü. Eine dokumentierte PC-Schnittstelle oder offengelegte DDC/CI-Befehle
wurden nicht gefunden. RØK1N sendet keine Befehle an den Monitor. Empfehlung: im Monitormenü „CoreSync“ einschalten.

**1.31.0 – Modell mit LED-Leisten:** Die Monitoransicht zeigt die Rückseite nach den Produktfotos (Säule mit dunkler Front und
Kabeldurchführung, flache Trapez-Bodenplatte, zwei Lüftungsschlitze, große dunkle Halterungsscheibe mit Core-Lighting-Ring,
trapezförmige Erhebung, Anschlussleisten, Webcam) und die zwei Kolink-Leisten oben und unten. Die Leisten leuchten in der Vorschau mit
den für JRAINBOW1 berechneten Farben (je Leiste drei Abschnitte). Bei paralleler Verkabelung bekommen beide Leisten dasselbe Signal –
die Vorschau zeigt dann oben und unten dieselben Farben. Der Core-Lighting-Ring bleibt „nicht steuerbar“ und leuchtet nur, wenn
„Rückleuchte zeigen (nur Darstellung)“ eingeschaltet ist. Nicht auf echter Hardware geprüft.

## Prüfstand
- **Automatisiert getestet:** OpenRGB-Protokoll gegen einen Test-Server (Auslesen, Direct-Modus, LED-Update, Wiederherstellung, nie SAVEMODE,
  Absturz-Wiederherstellung), Geometrie aus Tastaturmatrix, alle Effekte, Blend-Modi, Telemetrie, Automation; Bedienung im Browser (Simulation).
- **Nicht auf echter Hardware geprüft:** HyperX-Tastatur, Corsair-Mauspad, MSI-ARGB über OpenRGB. Alle echten Geräte erscheinen deshalb als
  „Noch nicht getestet“, bis du sie geprüft hast.
- **Grenzen:** Wird OpenRGB selbst beendet oder ein Gerät abgesteckt, ist die Wiederherstellung nicht garantiert. Ein Hub, der mehrere
  Lüfter spiegelt, lässt sich nicht einzeln steuern.

## Später
- **Etappe B:** Corsair iCUE SDK, Windows Dynamic Lighting, reaktive Tasteneffekte, Lüfter-Licht-Editor, Timeline
- **Etappe C:** Audio Reactor, Screen Sync (5120 × 1440), Handy-Steuerung

## 1.6.2 – erster Hardwaretest (Referenzsystem, 19.12.2026)
- OpenRGB 1.1 (SDK-Protokoll 6) verbunden, RØK1N spricht Protokoll 3 – funktioniert.
- **HyperX Alloy Origins (107 LEDs): auf Hardware bestätigt** – einzelne Tasten an den richtigen Positionen (QWERTZ).
- Corsair MM700: 3 LEDs (Zonen des Geräts). MSI B650 Gaming Plus WiFi: ARGB-Anschlüsse JRAINBOW1/2 müssen in OpenRGB
  eine LED-Anzahl bekommen („Zone Initialization“ / „Resize“).
- Neu: RØK1N liest die Geräte alle 15 s neu ein (OpenRGB meldet geänderte Zonengrößen nicht immer) und hat „Neu suchen“.

## 1.6.4
- **Auf Hardware bestätigt (19.12.2026, Referenzsystem):** HyperX Alloy Origins (107 LEDs, einzelne Tasten), Corsair MM700 (3 Zonen),
  MSI B650 Gaming Plus WiFi mit Gehäuse-ARGB an JRAINBOW (nach Eintragen der LED-Anzahl in OpenRGB).
- Neu: „Funktioniert – bestätigen“ je Gerät → Status „Auf deiner Hardware bestätigt“.
- Neu: Start mit Windows **mit Adminrechten** ohne UAC-Abfrage (Aufgabenplanung, „Mit höchsten Privilegien“, ohne Zeitlimit):
  im Setup („… und dabei mit Adminrechten“) oder unter Optionen → Windows → „Mit Windows starten“. Die Deinstallation entfernt die Aufgabe.
  *Nur kompiliert – auf Windows noch nicht ausprobiert.*

## 1.7.0 – Etappe B (Teil 1)
- **Reaktive Tasteneffekte** (Ebenen-Kategorie „Tasten-Reaktion“): Tastenleuchten mit Nachleuchten, Nachbartasten, Lichtwelle, Explosion,
  Querwelle, Heatmap. Wellen laufen räumlich über alle Geräte (Mauspad, Gehäuse).
  Datenschutz: standardmäßig aus; ausgewertet wird über Windows Raw Input nur die Tasten-**Position** (Scancode → „W“), kein Text,
  nur im Arbeitsspeicher (Treffer ≤ 6 s, Heatmap-Zähler mit 45 s Halbwertszeit), keine Speicherung, keine Übertragung, kein Hook.
- **Fan Lighting Studio**: pro ARGB-Anschluss Lüfteranzahl, LEDs je Lüfter, Position, Richtung, Startpunkt, umgekehrte Reihenfolge,
  gespiegelter Hub; Kalibrieren durch Anblinken einzelner Lüfter. Lüfter-Effekte: Rotierender Farbring, Doppelhelix, Radar, Turbine,
  Orbit, Gegenläufig, Kaskade, Reaktor – optional an die gemessene Lüfterdrehzahl gekoppelt (nur Beleuchtung, Drehzahl unverändert).
- Sensoren: 0 °C von LibreHardwareMonitor gilt nicht mehr als Messwert (bedeutet „kein Zugriff“).
- *Raw Input und die Effekte auf echter Hardware noch nicht geprüft.* Etappe B Teil 2: iCUE SDK, Windows Dynamic Lighting, Timeline.

## 1.8.0 – Neue Oberfläche (Premium UI/UX)

Alle bisherigen Funktionen, Einstellungen, Szenen und Gerätezuordnungen bleiben erhalten. Neu ist die Bedienung:

- **Navigation:** Studio · Szenen · Effekt-Labor · Automationen. Geräte, Schnittstellen, Leistung und Diagnose liegen hinter dem Zahnrad. Einfacher und erweiterter Modus arbeiten auf derselben Konfiguration.
- **Studio:** Geräteliste mit Live-Miniaturen und Gruppen (Alle, Tisch, Im PC), große Arbeitsplatz-Vorschau (Zoom, Einpassen, Anordnen), Schnellsteuerung rechts (Farbrad, HSV/RGB/HEX, Schnellfarben, zuletzt verwendet, Favoriten, Farbverläufe, Effekt mit Miniatur, Tempo, Helligkeit). Ab 3000 px Breite kommt die Szenen-Galerie als vierte Spalte dazu.
- **Live-Anpassung:** Änderungen landen zuerst in einer ungespeicherten Kopie der aktiven Szene (Leiste „Ungespeicherte Änderungen“: speichern, in die eigene Szene übernehmen oder verwerfen).
- **Vorschau:** Monitor (Seitenverhältnis des echten Bildschirms) ist Kulisse und als „nicht steuerbar“ gekennzeichnet. Mauspad mit Randbeleuchtung nach den echten LED-Positionen, Tastatur mit QWERTZ-Beschriftung, Gehäuse mit neutralem Innenleben. Lüfter erscheinen nur, wo sie im Lüfter-Editor zugeordnet sind; ARGB-Anschlüsse ohne Zuordnung bleiben als Leiste mit Hinweis.
- **Miniaturen:** Szenen- und Effektkarten zeigen echte Effekte, berechnet von derselben Engine auf einem kleinen Modell (Tastatur, Mauspad-Rand, drei Lüfter) – `POST /api/ambient/preview`.
- **Tastatur-Editor:** große beschriftete Tastatur, Mehrfach-, Rechteck- und Reihenauswahl, Gruppen, eigene Zonen (gespeichert), Farbe/Verlauf, reaktive Effekte und Telemetrie auf die Auswahl (LED-Maske), Rückgängig/Wiederholen. LED-Nummern nur im erweiterten Modus.
- **Lüfter-Editor:** Assistent zum Zuordnen der ARGB-Anschlüsse (Testlicht je Anschluss, Lüfter, oberste LED), Darstellung als RGB-Lüfter, Lichteffekte, CPU-/GPU-Temperatur auf die Lüfter. Drehzahlen bleiben unberührt.
- **Effekt-Labor:** Bibliothek mit Miniaturen (Audio und Bildschirm als „geplant“ gekennzeichnet, ohne Effekte), Live-Vorschau, Eigenschaften, Ebenenstapel mit Drag-and-drop und Symbolen mit Tooltips. Telemetry Sync in drei Schritten mit fünf fertigen Profilen.
- **Automationen:** Regeln als Sätze, Regeln für einzelne Spiele (Teil des Spielnamens), Vorrang-Anzeige mit „wirkt gerade“ und Konflikterkennung.

Getestet: 119 xUnit-Tests, 65 Web-Tests, 36 E2E-Tests (darunter die drei Abläufe „alles einfarbig“, „Geräte einzeln“, „eigene Szene mit Telemetrie“) – in der Simulation. Auf echter Hardware noch nicht geprüft: neue Oberfläche mit OpenRGB, reaktive Tasten, Lüfter-Lichteffekte.

## 1.9.0 – Animation auf der Tastatur und Etappe C

- **Tastatur-Editor › Animation:** Lauflicht, Scanner, Welle, Verlauf, Atmen oder Regenbogen nur über die markierten Tasten (von links nach rechts über die Auswahl). Dazu „Lauflicht in eigener Reihenfolge“: Aufnahme starten, Tasten nacheinander anklicken, Tempo und Schweif einstellen – die Tasten leuchten genau in dieser Reihenfolge als Schleife (Effekt `sequence`).
- **Audio Reactor:** Effekte Equalizer, Beat-Puls und Bass-Welle, Szene „Music Reactor“. Quelle ist der Windows-Ausgang (WASAPI-Loopback, NAudio); das Mikrofon nur mit eigener Bestätigung. Die Samples werden sofort zu 16 Frequenzbändern verdichtet – keine Aufnahme, keine Speicherung, keine Übertragung. Beats höchstens etwa dreimal pro Sekunde, Lichtwechsel klingen weich aus (kein Stroboskop).
- **Screen Sync:** Effekte Bildschirmränder und Bildschirm-Stimmung, Szene „Screen Sync“. GDI-StretchBlt verkleinert den gewählten Bildschirm beim Lesen auf 48 × 27 Pixel, geglättet; nur im Arbeitsspeicher. Geschützte Inhalte liefert Windows schwarz – das wird nicht umgangen. Exklusives Vollbild und manche HDR-Spiele können schwarz bleiben.
- Beide Quellen laufen nur, wenn sie eingeschaltet sind UND die gezeigte Szene sie nutzt; veraltete Daten (älter als 1 s) lassen die Ebene durchsichtig. Im Demo-Modus gibt es gekennzeichnete Simulationen.
- **Licht vom Handy:** Am Handy „Mehr › Licht“: Szene, Helligkeit, An/Aus. Nur wenn am PC unter Einstellungen › Schnittstellen „Gekoppelte Handys dürfen das Licht steuern“ eingeschaltet ist; nutzt die bestehende Kopplung, keine weiteren Rechte.

Getestet: 124 xUnit-, 65 Web- und 37 E2E-Tests in der Simulation (darunter Lauflicht Q→W→E, Start/Stopp der Quellen, Handy-Steuerung). Nur kompiliert, nicht auf Windows-Hardware geprüft: WASAPI-Loopback/Mikrofon, GDI-Bildschirmerfassung, Handy-Seite auf echtem Gerät.

## 1.9.1 – Korrekturen nach dem ersten Test

- **Lauflicht:** „Lauflicht anlegen“ ändert jetzt ein vorhandenes Lauflicht des Geräts, statt eine weitere Ebene darüberzulegen (doppelte Lauflichter werden dabei aufgeräumt). Tempo und Schweif wirken sofort, neue Reihenfolge und Farben mit „Änderungen übernehmen“; dazu „Lauflicht entfernen“.
- **Effekt „Aus“** für jedes Gerät und Knopf **„Leer beginnen“** in der Leiste unter der Vorschau: alle Geräte dunkel als Startpunkt.
- **Echtes Tastaturlayout:** OpenRGB liefert nur ein Raster mit leeren Spalten. RØK1N setzt bekannte Tasten jetzt anhand ihres Namens auf ein ISO-Layout in voller Größe mit echten Breiten; unbekannte oder doppelte Tasten stehen in einer eigenen Reihe darunter. Räumliche Effekte rechnen mit den echten Positionen.
- Doppelter Namenszusatz „(eigene) (eigene)“ beim Speichern behoben.

## 1.9.2 – Farbschemas

- Fertige Szenen lassen sich mit einem Klick umfärben (Szenen › aktive Karte und Studio › Leiste „Farben“, auch auf dem Handy unter Mehr › Licht). Gleiche Farben bleiben gleich, dunkle Grundtöne bleiben dunkel, Temperatur-, Mal- und Bildschirmebenen bleiben unverändert. „Original“ stellt die Szene wieder her.
- Feste Ebenen-IDs für mitgelieferte Szenen (Vergleich mit dem Original ist dadurch stabil).
- Lüfter-Editor: Lüfterbilder überlagern die Effektliste nicht mehr, rechte Spalte wird nicht mehr abgeschnitten.
- Overlay-Einstellungen: Auswahlchips überdecken die Beschriftung nicht mehr.
- Getestet: automatisiert (xUnit 129, Vitest 65, Playwright 37). Nicht auf Hardware verifiziert.

## 1.9.3
- Szenenkarte zeigt nach einem Farbschema die angepasste Szene (vorher blieb die Vorschau im Original).
- Farbschema: Fehler werden direkt unter den Farbpunkten angezeigt und protokolliert; Farben werden serverseitig geprüft; kein Hängenbleiben hinter offenen Live-Änderungen.

## 1.9.4
- Behoben: Farbpunkte (Farbschema), Farbfelder im Farbwähler, Szenenauswahl in Automationen und Szenen auf dem Handy reagierten bei laufender Beleuchtung oft nicht auf Klicks. Ursache: Die Knöpfe wurden bei jedem Live-Update neu aufgebaut, ein normaler Klick (Maus ~0,3 s gedrückt) ging dabei verloren. Neuer Playwright-Test mit langsamem Klick.
- Szenennamen passen zum Farbschema: „Deep Space in Feuer“, Beschreibung ohne Farbwörter; gespeicherte Szene übernimmt diesen Namen.
- Tastatur (HyperX Alloy Origins, ISO-DE): rechte Umschalttaste nicht mehr in einer 7. Reihe, ISO-Enter über zwei Reihen, die LEDs ohne Taste (ANSI-\ und ABNT-/) werden nicht als Taste gezeigt. Test mit den echten 107 OpenRGB-LED-Namen.
- Szenen ohne eigene Farben (Screen Sync, reine Temperaturanzeige, Regenbogen) zeigen statt der Farbpunkte, warum kein Farbschema greift.
- Exporte (Diagnose, CSV, JSON) werden als Datei gespeichert, das App-Fenster bleibt; nach dem Download zeigt der Explorer die Datei.

## 1.10.0 – Premium Etappe 1 (siehe docs/PREMIUM-STATUS.md)
- Ambient Studio übernimmt die Akzentfarben des gewählten App-Themes (NVIDIA, Cyberpunk, Gold …).
- Neue 2.5D-Bühne: realistischer Monitor mit Dashboard-Miniatur, Tastatur mit Kappen und beleuchteten Beschriftungen, Mauspad mit Webstruktur und weichen Zonenübergängen, Gehäuse mit Innenleben. Statische Ebenen werden nur bei Änderungen neu gezeichnet.
- Schreibtisch: Drehen und Größe je Gerät (Effekte berücksichtigen die Drehung), Rückgängig/Wiederholen, gespeicherte Layouts, Tischplatten, Draufsicht, Vollbild, Gerätenamen.
- Tastatur-Editor: Malen/Radieren, Kopieren/Einfügen, Profil-Import/Export, Statusleiste, LED-Kalibrierung.
- Getestet: automatisiert (xUnit 132, Vitest 65, Playwright 38). Nicht auf Hardware verifiziert.

## 1.11.0 – Foto-Ansicht
- Neue Standard-Darstellung „Foto“: der Arbeitsplatz des Nutzers (G9, Alloy Origins mit Handballenauflage, MM700, Gehäuse mit Glas, Wand, Tisch) als vorab gerenderte Cycles-Szene. Grafikkarte mischt live: Grundbild + Leuchtteile × echte LED-Farbe (über ID-Karte) + Lichtschein je Gruppe (Tastatur ×3, Mauspad, Lüfter ×6, Desk-Streifen) + Bloom. Monitor zeigt die Dashboard-Miniatur mit echten Messwerten. Klick auf Leuchtteile wählt das Gerät.
- „Anordnen“ bleibt die bearbeitbare 2.5D-Ansicht (Verschieben, Drehen, Layouts).
- Grundlicht je Effekt (z. B. Equalizer mit ruhigem Grundlicht), Breathing mit bis zu sechs Farben, Effektliste nach Gruppen (Musik oben bei aktiver Audio-Reaktion), Vorschau für Musik-/Bildschirm-Effekte, „Leer beginnen“ heißt „Eigene Szene“, Reaktiv ohne Auswahl auf alle Tasten.
- Render-Werkzeug: tools/photo-render. Getestet: xUnit 133, Vitest 65, Playwright 38. Nicht auf Hardware verifiziert.

## 1.12.0 – Produktansicht HyperX Alloy Origins (Prototyp)
- Detailliertes Modell (OEM-Profil je Reihe, gemuldete PBT-Kappen, durchscheinende Beschriftung oben links, klare Schalter mit roter Achse, Aluminium mit Fase, geflochtenes Kabel), gerendert mit Cycles in zwei Perspektiven: Cinematic (Tiefenschärfe) und Draufsicht.
- Live: Grundbild + Tastenlicht (alle LEDs weiß) × echte Farbe je Taste (ID-Karte, auf die Umgebung ausgedehnt) + Blenders AgX „Punchy“ als 3D-LUT. Abweichung zum direkt gerenderten Bild im Mittel 1,3/255 (Cinematic) bzw. 1,5/255 (Draufsicht), geprüft mit tools/photo-render/verify_kb.py.
- Studio › Foto › Tastatur anklicken; Tastatur-Editor › Darstellung „Foto“ (Draufsicht, Tasten per Klick wählen, Auswahl mit Kontur in Akzentfarbe). Zeichnet nur neu, wenn sich Farben oder Auswahl ändern.
- Einmalige Umstellung auf die Foto-Ansicht nach dem Update.

## 1.13.0 – Tastatur mit kräftigem RGB, Auswahl-Fix, Grundlage des digitalen Zwillings
- Behoben: In der Foto-Ansicht öffnete jeder Klick die Tastatur. Ursache: Blender hatte die Auswahlmaske (ID-Pass) mit Dithering gespeichert; fast jeder leere Pixel trug dadurch die Kennung „Tastatur“. ID-Pässe werden jetzt ohne Dithering gerendert; zusätzlich wählt ein Klick die kleinste Geräte-Box, die ihn enthält (Tastatur liegt auf dem Mauspad). Neuer Playwright-Test.
- Tastatur neu gerendert: durchleuchtete Beschriftungen als eigene Lichtebene (in der Tastenfarbe), stärkere und größere LEDs, glattere Aluminiumplatte mit farbigen Reflexen, kontrastreiche Studiobeleuchtung, physischer ISO-Enter (L-Form), deutsche Doppel-/AltGr-Beschriftung (! 1, " 2 ², § 3 ³, < > |, @, €, µ …), kurzes Kabel.
- Darstellung: Glow als Gauß-Filter (weich, lokal begrenzt), Farbtreue für kräftige Farben (Cyan, Magenta, Rot, Grün werden nicht mehr ausgebleicht), die Tastatur wird so groß wie möglich in die freie Fläche eingepasst.
- Neu: Regler „Vorschau-Helligkeit“ – hellt nur Studiolicht und dunkle Materialien der Darstellung auf, nie die echten LEDs.
- Farbkreis und Helligkeitsleiste ragen nicht mehr über den rechten Rand; Eingabefelder schrumpfen mit.
- Digitaler Zwilling: zentrale Hardware-Definitionen in web/public/twin/registry.json (Modell, Asset-Paket, Ebenen, Beleuchtungsart, Sensoren). Die Tastaturansicht holt ihr Modell von dort; ohne eigenes Modell ist das Ersatzmodell sichtbar gekennzeichnet.
- Getestet: automatisiert (siehe docs/PREMIUM-STATUS.md). Nicht auf Hardware verifiziert.

## 1.14.0 – Digital Twin Etappe 2: Corsair MM700 und Samsung G9
- Gemeinsame Bausteine der Produktansichten (photoGL.ts: Filmkurve, Farbtreue, Gauß-Glow, Einpassen) und neue Zonen-Ansicht (DevicePhoto) für Geräte mit Beleuchtungszonen.
- Corsair MM700 (930 × 400 mm): Stoff mit Struktur, gummierte Unterseite, umlaufender Lichtleiter in zwei Zonen (Links/Rechts), Hub mit zwei USB-A-Buchsen und Leuchtemblem (Zone Logo, abstrakt – kein Herstellerlogo). Jede Zone ist ein eigener Cycles-Pass inklusive Lichtschein auf dem Tisch; keine vorgetäuschten Einzel-LEDs. Perspektiven Cinematic und Draufsicht.
- LED-Editor des Mauspads: Zone im Modell anklicken oder wählen, Farbe auf die echten LEDs der Zone legen.
- Samsung Odyssey OLED G9 (49″, 32:9, 1800R): schmaler Rahmen, silberne Rückseite mit Mittelgehäuse und Lüftungsschlitzen, V-Fuß, Rückleuchte. Vorder- und Rückansicht. Bildschirminhalt über die gerenderte Bildschirm-UV: Command Center, Gaming-Telemetrie, System-Core, Thermal Vision, Dunkel, Aus – nur echte Messwerte („–“ ohne Wert). Rückleuchte nur als Darstellung, klar als nicht steuerbar gekennzeichnet.
- Foto-Ansicht: Klick auf den Monitor öffnet die Monitor-Ansicht.
- Behoben: Glow konnte nach Farbwechseln stehen bleiben (Glow-Puffer wurde im selben Durchgang gelesen und beschrieben).
- Getestet: xUnit 133, Vitest 69, Playwright 40 (neu: Mauspad-/Monitoransicht, Zone einfärben). Nicht auf Hardware verifiziert.

## 1.15.0 – Digital Twin Etappe 3: Gehäuse, Lüfter, Cinematic Desk 2.0
- Neue Gesamtansicht „Cinematic Desk 2.0“: G9, MM700, Alloy Origins und Gehäuse als gemeinsame Cycles-Komposition auf schwarzer Bühne mit Studiolicht, Reflexionen und Tiefenschärfe. Die graue Schreibtischkulisse (desk-v1) ist entfernt. Gerät anklicken öffnet dessen Detailansicht; beim Überfahren erscheint der Gerätename.
- Licht in der Gesamtansicht: jede Taste einzeln (Licht-ID), drei Mauspad-Zonen, sechs Gehäuselüfter je eigener Pass. Tastaturlicht fällt farbig auf das Mauspad, Lüfterlicht in das Gehäuse und durch das Glas. Der Monitor zeigt das Command Center mit echten Messwerten.
- Gehäuse-Detailansicht (Cinematic und Innenansicht): Panoramaglas, Rahmen, Lüftungsschlitze, Netzteilabdeckung mit Lochblech, Mainboard im ATX-Format mit VRM-/Chipsatz-Kühlern, M.2-Abdeckungen, PCIe- und DIMM-Slots, zwei RAM-Module, AIO-Pumpe mit rundem Display und Schläuchen, 240er-Radiator oben, Grafikkarte, Kabel. Sechs 120-mm-Lüfter mit Rahmen, gebogenen Blättern, Nabe, innerem und äußerem Leuchtring (24 Segmente).
- Lüfterringe zeigen je Segment die echte LED-Farbe (nach der Lüfter-Einrichtung: vorne 3, hinten 1, oben 2; ohne Einrichtung der Reihe nach), der Lichtschein im Gehäuse den Mittelwert des Lüfters.
- Grafikkarten-Leiste und Pumpendisplay sind nicht als RGB-Geräte erkannt und bleiben dunkel (Hinweis in der Ansicht). Das Gehäusemodell ist eine Darstellung; das echte Gehäuse lässt sich nicht automatisch erkennen.
- Ein gemeinsamer Mehrkanal-Renderer (TwinPhoto) für Gehäuse und Gesamtansicht; Lichtpässe verlustfrei zu je drei Kanälen gepackt.
- Getestet: xUnit 133, Vitest 72 (neu: Lüfter-Zuordnung, Segmentfarben, Mauspad-Zonen), Playwright 40 (Auswahl in der Gesamtansicht angepasst). Nicht auf Hardware verifiziert.

## 1.16.0 – Digital Twin Etappe 4: Thermal, Load und Airflow Vision auf dem Zwilling
- Thermal Vision nutzt jetzt denselben gerenderten Gehäusezwilling wie das Ambient Studio (Umschalter „Zwilling | 3D-Schema“, Perspektiven Innen und Cinematic). Neuer Bauteil-Pass (Platine, Spannungswandler, CPU/Pumpe, Radiator, RAM, Grafikkarte, M.2, Chipsatz, Netzteil, Pumpendisplay/Schläuche).
- Thermisch: Bauteile in der Wärmeskala nur mit echtem Messwert; ohne Sensor schraffiert. Last: CPU/GPU/RAM/Laufwerke in der Lastskala. Hardware: echte RGB-Farben. In Thermal/Last treten die RGB-Farben zurück.
- Luftstrom (schematisch, keine Strömungssimulation): vorne ansaugen, hinten/oben ausblasen, nur für erkannte Lüfter; Tempo nach gemessener Drehzahl, Drehzahl als Beschriftung.
- Beschriftungen am Bauteil ohne Überlappung; Bauteil anklicken → Details mit Min/Ø/Max seit Öffnen.
- Hardware-Konfigurator (erster Teil): Sensor je Bauteil zuordnen (z. B. Wassertemperatur → Radiator). Zentral gespeichert (Ambient-Einstellungen, /api/ambient/twin), gilt in allen Ansichten.
- Explosionsansicht weiterhin im 3D-Schema (frei drehbar); für eine gerenderte Explosion wären zusätzliche 3D-Assets nötig.
- Gesamtansicht neu belichtet: Stoff des Mauspads dunkler und matter, Lichtstreifen auf dem Boden beseitigt.
- Grafik: GL-Objekte werden beim Wechsel der Ansicht freigegeben (kein Speicherleck); Bauteil-Einfärbung ohne verzweigte Shader-Sprünge, weil ein Software-Renderer sonst den Grafikkontext verlor.
- Getestet: xUnit 139 (neu: Sensorzuordnung), Vitest 72, Playwright 41 (neu: Bauteil wählen, Sensor zuordnen/entfernen). Nicht auf Hardware verifiziert.

## 1.16.1 – Modelle blieben bei „Modell wird geladen …“
- Ursache: Der Server lieferte alle Dateien außer HTML mit „Cache-Control: immutable“ (ein Jahr). Die Zwillings-Registry und die Modell-Manifeste behalten ihren Namen über Versionen hinweg; die WebView2 nutzte deshalb die alte Registry aus 1.13 (MM700/G9 noch ohne Modell) weiter.
- Behoben: „immutable“ nur noch für /assets (Dateinamen mit Inhalts-Hash); Modelle, Manifeste und Registry mit „no-cache“ + ETag. Die Oberfläche fragt Registry, Manifeste und Modellbilder zusätzlich immer beim Server nach – das umgeht auch bereits zwischengespeicherte alte Dateien.
- Fehlt ein Modell oder schlägt das Laden fehl, steht das jetzt in der Ansicht statt endlos „wird geladen“.

## 1.17.0 – Visuelle Qualität: Studiolicht, Bildausschnitt, Thermal-Overlay

Keine neuen Funktionen – nur Darstellung.

- **Studiobeleuchtung neu gerendert** (Gehäuse Cinematic + Innenansicht, Gesamtansicht, G9 Vorder-/Rückseite): Key-, Fill- und Rim-Licht, Kicker für Kanten, schwache Innenraumleuchten, die selbst nicht sichtbar sind; Glas mit realistischer Reflexion statt Spiegel. Mainboard und Grafikkarte mit zusätzlichen Details (Spulen, Kondensatoren, Slot-Verriegelungen, Header, Slotblende, Lüftungsschlitze). Schwarze Hardware ist auch bei ausgeschalteten LEDs vollständig erkennbar – ohne pauschale Bildaufhellung.
- **Gesamtansicht:** Geräte enger und größer angeordnet, Kamera näher, weniger schwarze Fläche; automatisches Einpassen auf die Hardware; Zoom (Mausrad, +/−, Einpassen, Doppelklick) und Verschieben, je Ansicht gespeichert.
- **Thermal Vision:** halbtransparente Materialüberlagerung statt deckender Flächen (Details bleiben sichtbar), Deckkraft einstellbar, dezente Konturen je Temperatur, Umschalter **Absolut °C / Zustand** (Anteil an der Bauteilgrenze; Grenzen mit Quelle bzw. als Richtwert gekennzeichnet). Unbestätigte Sensorzuordnungen gestrichelt orange, Bauteile ohne Sensor schraffiert. Keine erfundenen Temperaturverteilungen – jedes Bauteil erhält genau einen gemessenen Wert.
- **Beschriftungen:** außerhalb der Hardware in Spalten, kollisionsfrei gestapelt, mit Knick-Verbindungslinien; per Stecknadel anheftbar (bleiben auch bei ausgeblendeter Beschriftung sichtbar).
- **Airflow Vision:** weich animierte Strömungslinien mit Tiefenstaffelung je Lüfter, ausdrücklich schematisch.
- Ambient und Thermal nutzen dieselben Modelle.

Getestet: automatisiert (Vitest, xUnit, Playwright) und per Screenshot im Demo-Modus. Auf echter Hardware nicht verifiziert.

## 1.18.0 – Feinschliff: Komposition, Interaktion, Gehäuse AirForce GT1

- **Gehäuse nachgebildet: Systemtreff AirForce GT1 (schwarz)** nach Händlerangaben (44,8 × 21,5 × 48,8 cm) und Fotos des echten PCs: Glas an Seite und Front (Front nur oberhalb der Netzteilkammer, darunter Lochblech), zwei Ansauglüfter seitlich an der rechten Wand vor dem Mainboard mit Leuchtleisten und Lichtlinien an den Rahmenecken, ein Lüfter hinten, 240er-Radiator oben mit zwei Lüftern, Netzteilabdeckung mit Lochblech, I/O-Leiste oben. Die Leuchtleisten werden in der Farbe ihres Lüfters gezeigt (wie auf den Fotos); ob sie am selben LED-Strang hängen, ist nicht geprüft. Lüfter-Einrichtung: „Front“/„Seitlich“/„Unten“ → seitliche Lüfter, „Hinten“ → hinten, „Oben“/„Radiator“ → Radiatorlüfter.
- **Komposition:** dunkle Plattform unter Gehäuse und Arbeitsplatz mit Vorderkante, Seitenfläche, weichem Kontaktschatten (aus der gerenderten Grundfläche) und gespiegeltem RGB-Licht der aktuellen Farben. Einpassen berücksichtigt die Plattform; die Hardware nutzt die Vorschaufläche besser aus.
- **Interaktion:** Lüfter und Bauteile im Gehäuse sind anklickbar. Inspector mit LED-Gerät, LED-Anzahl und Live-Segmentfarben (Lüfter) bzw. Rundinstrument, Grenze und Temperaturverlauf (Bauteile). Die Kamera fährt weich auf die Auswahl und beim Schließen zurück.
- **Seitenwand öffnen:** animiertes Abnehmen der Glas-Seitenwand („Seitenwand offen“) auf Basis eines zusätzlich gerenderten Grundbilds ohne Glas – nur Darstellung.
- **Thermal Vision:** Rundinstrumente für CPU und GPU, Instrument + kompakter Temperaturverlauf im Bauteil-Inspector (nur aufgezeichnete Messwerte, Lücken werden nicht überbrückt, Grenze als Linie). Lüfter-Inspector mit Rolle und Drehzahl.
- **Hybridmodus:** echte LED-Farben der aktuellen Szene zusammen mit Live-Temperaturen an den Bauteilen.
- **Luftstrom:** Ansaugströme laufen schematisch durch das Gehäuse zur Abluft; Lüfterschilder (Lage, Rolle, Drehzahl) im kollisionsfreien Beschriftungssystem. Drehzahlen sind nach Reihenfolge der Mainboard-Lüfteranschlüsse zugeordnet und so gekennzeichnet.
- **Performance:** Darstellung pausiert, wenn sie nicht sichtbar ist; neu gezeichnet wird weiterhin nur bei Änderungen.

Getestet: automatisiert (Vitest, xUnit, Playwright) und per Screenshot im Demo-Modus. Auf echter Hardware nicht verifiziert.

## 1.19.0 – Premium-Zwilling: Gehäuse und Innenleben neu modelliert

Ein Modell für alle Ansichten (Ambient Studio, Thermal, Hybrid, Airflow, Last, Gesamtansicht) – gleiche Assets, Masken, Lüfter- und Sensorzuordnungen.

- **Lüfter:** achteckige schwarze Rahmen mit feinen Lichtlinien an den Schrägen (Rahmenbeleuchtung), geschwungene, verdrehte, rauchgraue Blätter, Stator-Streben, Infinity-Nabe (Spiegelboden, halbdurchlässige Deckscheibe, gestaffelte Leuchtringe). Alle Leuchtringe folgen den konfigurierten LED-Segmenten.
- **Grafikkarte (generisch, passend zur RTX 4070 SUPER):** Kühlfinnen, vier vernickelte Heatpipes mit sichtbaren U-Bögen, Backplate mit Lüftungsschlitzen und Schrauben, Leiterplatte, zwei Lüfter mit 11 Blättern, nach Foto überarbeitet: dunkle, zweistufige Blende mit Fase, Lüftungsfenster vorne mit schrägen Lamellen (dahinter Finnen und Heatpipe-Bögen), Slotblende, 12V-2×6 mit geflochtenem Kabel, angewinkeltes Leuchtelement am Slotende mit fester weißer Beleuchtung wie am echten PC – nicht steuerbar und so gekennzeichnet; es erscheint nur im Grundbild, nicht in den RGB-Lichtpässen.
- **Mainboard:** Leiterplatte mit Leiterbahnen, gerippte VRM-Kühlkörper, kantige I/O-Abdeckung, M.2- und Chipsatz-Kühler mit Fräsungen, Spulen, Kondensatoren, PCIe-Slot mit Stahlverstärkung, Standoffs.
- **AIO:** achteckiger Pumpenkopf mit Chromring und dunklem Display (kein virtueller Inhalt – keine Schnittstelle), Drehanschlüsse, geflochtene Schläuche, Radiator mit Finnen und Endkammern.
- **RAM:** schwarze Kühlkörper mit kantiger Oberkante, abgesetzten Flächen, Akzentlinie (ohne RGB, da nicht konfiguriert).
- **Gehäuse:** gebürstetes Aluminium, getöntes Glas mit Siebdruckrand, Lochblech, Aluminiumfüße mit Gummi, Rückseite mit Slotblenden, Schrauben und I/O, geflochtene Kabel.
- **Licht:** zusätzliche Innenlichter (Kabel ausgenommen), Softbox für Reflexe. Korrektur: abgerundete Kanten ohne Linseneffekt auf großen Flächen (Glas war verzerrt).

Noch offen: weitere Lüftertypen (Classic ARGB, Dual Ring, Blade Glow, Minimal Black, LCD) – je Typ ein eigener Satz vorgerenderter Bilder.

## 1.20.0 – Final Premium Polish: zentrale Digital-Twin-Engine, Konfigurator, Explosion, Showcase

Ein Modell, ein Satz vorgerenderter Ebenen und Masken für alle Ansichten. Welcher Satz gilt, entscheidet die Seite **Twin** (neu in der Navigation); Ambient Studio (Gehäuse, Gesamtansicht), Thermal (Hardware, Hybrid, Thermisch, Last, Airflow, Explosion), Command-Center-Kachel und Showcase übernehmen ihn automatisch.

- **Konfigurator (Twin):** Gehäuseform (Panorama-Glas, klassischer Tower, kompakt), Farbe, Glastönung, GPU horizontal/vertikal, AIO (240/280/360, oben oder vorne) oder Luftkühler, Lüftertyp (Infinity Mirror, Classic ARGB, Dual Ring, Blade Glow, Minimal Black, LCD Style) global und je Lüfter, Lüfter nach Position, Größe und Richtung, 2 oder 4 RAM-Module, Leuchtleisten. Schnelle schematische Vorschau (Seitenansicht mit Luftrichtung). Getrennt davon die **automatisch erkannte** Hardware (CPU, GPU, Mainboard, RAM-Module, Lüfter mit Drehzahl, eingerichtete RGB-Lüfter, Sensorzuordnungen) – der Konfigurator ändert daran nichts und erzeugt keine Sensoren oder RGB-Steuerung.
- **Vorgerenderte Varianten:** dein AirForce GT1 (Standard, mit Explosion), klassischer weißer Tower, kompaktes Gehäuse mit Luftkühler – sofort nutzbar.
- **Lokales Rendern mit Blender (optional):** automatische Suche (Programme, Steam, Microsoft Store, Dateizuordnung, PATH, eigener Pfad), ab Blender 4.2. Rendern nur nach Bestätigung, mit Fortschritt, Restzeit und Abbruch, mit niedriger Priorität; Gerät OptiX → CUDA → HIP → CPU. Kein Rendern während eines Spiels (startet ein Spiel, wird abgebrochen). Fertige Sätze liegen im lokalen Cache (`%LOCALAPPDATA%\ROK1N\twin-cache`) und werden sofort aktiv; RGB-Farben und Sensorzuordnungen sind nicht Teil des Schlüssels und lösen kein neues Rendern aus. Bei Fehler oder Abbruch bleibt das bisherige Modell.
- **Explosionsansicht:** aus demselben Premium-Modell; Bauteile räumlich auseinandergezogen, einheitliches Licht. Übergang: separat gerenderte Komponentenebenen fahren aus der geschlossenen Lage auseinander (2D-Ebenen, keine vorgetäuschte 3D-Drehung), danach anklickbar mit Live-Temperaturen, RGB sowie Hardware-, Thermal- und Hybrid-Modus. Das 3D-Schema bleibt als ressourcenschonende Alternative.
- **Hybrid:** Instrumentenleiste über dem Zwilling (CPU und GPU: Temperatur und Last, Leistung, Lüfterdrehzahlen, Systemzustand) und aktive Warnungen darunter – die Hardware bleibt frei.
- **Airflow:** Richtung je Lüfter aus der Konfiguration, feine Partikel entlang der Stromlinien, Legende Ansaugen/Abluft; weiterhin ausdrücklich schematisch.
- **Cinematic Showcase** (Twin → „Cinematic Showcase starten“): Plattform → Beleuchtung blendet ein → Ansauglüfter → GPU mit Live-Telemetrie → CPU/Kühlung → Thermal → Luftstrom → Arbeitsplatz. Überblendungen zwischen vorgerenderten Perspektiven, Kamerafahrten im Bild; Pause (Leertaste), Pfeiltasten, Esc.
- **Lüfter:** bis zu 7 Plätze (3 Ansaugen, 1 hinten, 3 oben bzw. Kühlerlüfter); Namen und Richtung aus dem aktiven Modell; im Inspector die übrigen Lüfter derselben LED-Gruppe.
- **Leistung:** gezeichnet wird nur bei Änderung, unsichtbare Ansichten pausieren, beim Spielen höchstens 10 Bilder pro Sekunde. Optionen → Diagnose zeigt Neuzeichnungen, Zeichendauer und geschätzten Grafikspeicher des Zwillings. Lichtsteuerung und Sensorerfassung laufen unabhängig von der Oberfläche; an Kühlung und Lüftern wird nichts verändert.

**Getestet:** Blender-Pipeline auf Linux/CPU (bpy 4.2), einschließlich Ende-zu-Ende über die RØK1N-API (Erkennen, Rendern, Fortschritt, Abbruch, Cache, Aktivierung, Gesamtansicht) mit stark verkleinerter Testauflösung. **Nicht getestet:** Blender unter Windows und OptiX auf der RTX 4070 SUPER – dort ist ein Korrekturdurchgang einzuplanen.

## 1.21.0 – Cinematic Showcase 2

Nur der Showcase wurde verfeinert; Gehäusemodell und Digital-Twin-Architektur bleiben unverändert.

- **Präsentationsmodus:** Vollbildfläche ohne Navigation (Taste F oder „Vollbild“ für echten Vollbildmodus); Bedienleiste und Mauszeiger blenden sich aus, solange nichts bewegt wird.
- **Neue Perspektiven aus demselben Modell (32:9 gerendert, 3200 × 900):** dramatische Untersicht, Makro eines Infinity-Lüfters, Grafikkarte (Lichtkante, Lüftungsfenster), Wasserkühlung (Pumpenkopf, Anschlüsse, Schläuche), Ansauglüfter mit Leuchtleisten, Mainboard mit Arbeitsspeicher und Spannungswandlern, Radiatorlüfter von unten. Alle mit echten LED-Farben (gleiche Licht- und Lüftermasken wie der Zwilling).
- **Kamera und Licht:** langsame, weich auslaufende Kamerafahrten im gerenderten Bild, Überblendungen zwischen den Szenen, Lichtstimmungen (Studiolicht und LED-Helligkeit blenden je Szene), Vignette, dezenter Lichtstreif, schmale Kinobalken. Keine vorgetäuschte 3D-Drehung.
- **Typografie und Instrumente:** großer Titel, eine Zeile, eine Hauptkennzahl; je Szene passende animierte Live-Instrumente (GPU: Temperaturbogen mit Grenze, Last, Leistung, Speicher; Wasserkühlung: CPU-Bogen, Last je Kern, Pumpendrehzahl; Lüfter: Drehzahlringe – Drehung proportional, stark verlangsamt; Mainboard: Arbeitsspeicher, Spannungswandler, Chipsatz). Ohne Sensor steht „kein Sensor“ bzw. ein Strich.
- **Schluss:** lange Rückfahrt vom Gehäuse auf den ganzen Arbeitsplatz mit Lichtaufbau und den wichtigsten Live-Werten (FPS, wenn ein Spiel läuft).
- **Einstellungen:** Szenendauer 5–20 s, Endlosmodus, Sounddesign (leise, synthetisch per WebAudio, keine Dateien; standardmäßig aus).
- **Geräte:** Der Showcase liest nur. Er verändert keine Beleuchtung deiner Geräte.
- Bei einer anderen Gehäusevariante entfallen die Nahaufnahmen (sie zeigen dein Standardmodell); Einstieg und Schluss nutzen dann die Variante.

## 1.21.1 – Showcase: Wasserkühlung richtig beschriftet

Die Szene „Wasserkühlung“ zeigt als großen Wert die Pumpendrehzahl. Die CPU-Temperatur steht im Instrument und ist ausdrücklich als „CPU-Temperatur“ beschriftet. Eine Wassertemperatur erscheint nur, wenn ein Sensor mit eindeutigem Namen gemeldet wird (Coolant/Liquid/Water/Kühlmittel), sonst „kein Sensor“.

## 1.22.0 – LED-Streifen hinter dem Monitor, Klangband, einzelne LEDs je Szene

**Streifen hinter dem Monitor.** Im Editor „Lüfter & Streifen“ (Mainboard auswählen) lässt sich ein ARGB-Anschluss als „LED-Streifen hinter dem Monitor“ einrichten: Abschnitte je Kante (links, oben, rechts, unten), LED-Anzahl, Laufrichtung, Anblinken je Abschnitt, Monitorbreite. Ohne eigene Angabe läuft die Kette im Uhrzeigersinn ab links unten. Ein Anschluss ist entweder Lüfter- oder Streifenanschluss – das Einrichten des einen entfernt die Zuordnung des anderen.
Jede Streifen-LED bekommt eine eigene Lage am Monitor. Dadurch laufen alle Szenen (Welle, Regenbogen, Aurora …) LED für LED über die Streifen, Screen Sync tastet den passenden Bildschirmrand ab, und die Bühne zeigt den Schein an der Wand rund um den Monitor. Die Gesamtansicht (Foto) hat eigene gerenderte Lichtpässe für sechs Abschnitte (links, oben ×3, rechts, unten).

**Zonengröße.** Meldet OpenRGB für einen Anschluss eine veränderbare Größe, kann sie direkt im Editor gesetzt werden (offizielle SDK-Anfrage „Zone verkleinern/vergrößern“). Das ändert nur die Einstellung in OpenRGB, nichts im Gerät.

**Einzelne LEDs je Szene.** „LEDs einzeln einfärben“ malt mit Pinsel (1–23 LEDs) und Radiergummi direkt auf den Streifen; die Farben gehören zur aktiven Szene (Ebene „Einzelne LEDs“). Im Effekt-Labor (erweiterter Modus) wirkt jede Ebene wahlweise nur auf einen Bereich: Streifen links/oben/rechts/unten, einzelne Lüfter oder freie ARGB-Anschlüsse. Telemetry Sync kennt den Streifen als Ziel.

**Musik.** Neue Effekte „Klangband“ (jede LED ihr eigenes Frequenzband – Bässe unten, Höhen oben in der Mitte; Lüfterringe von unten nach oben) und „Pegelanzeige“ (Lautstärke füllt von unten nach oben, ohne Stroboskop). Neue Szenen „Klangband“ und „Pegelanzeige“. Beide brauchen den Audio Reactor; ohne Audiosignal bleiben die Ebenen durchsichtig.

Geprüft: Unit-Tests (Streifenreihenfolge, Umkehr, Prüfung der LED-Summe, Audio-Lage, Klangband), Browser-Tests, Demo-Modus mit simuliertem Mainboard-Anschluss (160 LEDs) und simuliertem Audio. Nicht auf echter Hardware geprüft: Zonengröße über OpenRGB und die Farbausgabe an den Kolink-Streifen am MSI-Board.

## 1.22.1 – Streifen: Startpunkt und Lauflicht

Beim Einrichten wird gewählt, wo die Kette beginnt (links unten oder rechts unten) und ob auch die Unterkante belegt ist; „So aufteilen“ legt Reihenfolge und Laufrichtung passend an. Standard ist jetzt ohne Unterkante (2 m Streifen reichen beim G9 nicht für alle vier Kanten).
„Lauflicht“ statt „Anblinken“: Ein Lichtpunkt wandert durch den Abschnitt – an der Hardware und gleichzeitig in der Vorschau. So ist sichtbar, ob Kante und Richtung stimmen; der Haken ⇄ dreht die Richtung eines Abschnitts um (er ändert nicht, welche LEDs dazugehören).

## 1.22.2 – Zwei gespiegelte Streifen (Y-Kabel)

Hängen zwei Streifen am selben Datensignal (Y-Kabel/Splitter), zeigen beide dasselbe und der Anschluss hat nur die LEDs eines Streifens. Mit „Zwei Streifen zeigen dasselbe (Y-Kabel)“ beschreiben die Abschnitte die rechte Hälfte (oben/unten nur bis zur Mitte); der zweite Streifen erscheint spiegelbildlich links – in Editor, Bühne, Gesamtansicht und bei den Bereichen im Effekt-Labor. Screen Sync mittelt für jede LED den rechten und den gespiegelten linken Bildrand. Hinweis im Editor, die Zonengröße auf die LEDs eines Streifens zu setzen.

## 1.22.3 – Streifen oben und unten

Neue Anbringung „Oben + unten, gleiche Richtung“ und „Oben + unten, gegenläufig“: zwei Streifen am selben Signal, einer an der oberen, einer an der unteren Kante der Monitorrückseite. Der Abschnitt beschreibt den oberen Streifen über die volle Breite, der untere zeigt dasselbe an derselben (bzw. gespiegelten) Stelle. Screen Sync mittelt oberen und unteren Bildrand. Die Anbringung wird im Editor als erste Frage gewählt.

## 1.22.4 – Weiche Übergänge für die Streifen

Die Streifen leuchten großflächig an die Wand; harte Farb- und Helligkeitssprünge (Szenenwechsel, Lauflichter, Beat-Effekte) wirken dort unruhig. Neue Einstellung „Weiche Übergänge“ je Streifen (0–2 s, Standard 0,45 s): Jede Streifen-LED gleitet mit dieser Zeitkonstante zur neuen Farbe. Gilt für alle Szenen, ohne sie zu verändern; andere Geräte bleiben unverändert, Lauflicht und Anblinken bleiben exakt. Geprüft im Demo-Modus (Szenenwechsel: Übergang über ~1 s statt Sprung).

## 1.23.0 – Premium-Ausbau, Phase 1: Arbeitsplatz nach Referenzfotos

Die Gesamtansicht ist nach den Fotos des echten Arbeitsplatzes neu aufgebaut (Blender-Szene `tools/photo-render/desk2.py`):

- **Schreibtisch** statt runder Plattform: rechteckig, 180 × 80 cm, mattschwarz mit feiner Struktur, 25 mm Platte, helle Tischbeine wie im Foto. Alle Geräte liegen vollständig auf der Platte; das Mauspad (MM700, 93 × 40 cm) liegt mit Abstand zur Vorderkante.
- **Wand** dahinter: dezente Raufaser, im Grundbild nur schwach sichtbar; Monitorrückseite (Mitte) etwa 15 cm davor.
- **Odyssey G9**: flache, leicht trapezförmige Aluminium-Bodenplatte statt des V-Fußes, Webcam mittig auf der Oberkante. Bildschirm zeigt weiter das Live-Dashboard.
- **Neu**: Handballenauflage (schwarz) vor der Tastatur und Maus Logitech MX Master 3S (graphit, ohne RGB) rechts.
- **Wandlicht der LED-Leisten**: zwei getrennte Lichtquellen auf der Monitorrückseite (oben, unten), je drei Abschnitte. Licht fällt natürlich auf Wand, Tisch, Bodenplatte und Monitor, mit weichem Abfall und Abschattung durch den Monitor – keine rechteckige Farbfläche mehr. Farben kommen aus den tatsächlich ausgegebenen LED-Daten der Streifen (auch gespiegelt oben/unten).
- **Kamera**: leicht erhöhte Dreiviertelperspektive, die Szene füllt die Vorschau (keine schwarzen Leerflächen; Hardware wird nie abgeschnitten).
- **Vorschauprofile** Natural / Cinematic / Immersive: verändern nur Studiolicht, Bloom und Wandlicht der Darstellung, nie die Hardwarehelligkeit.

Nicht in dieser Phase: Gehäuse-, Tastatur- und Mauspadmodelle wurden nicht neu modelliert (Phase-Plan: Gehäuse/Infinity-Mirror später); die Isometric-/Blueprint-Ansicht der Gesamtansicht fehlt noch; Maus und Handballenauflage sind nach Fotos angenähert, nicht vermessen.

## 1.24.0 – Phase 2: Ambient Engine

- **Logisches Gerät „Odyssey G9 – Ambient Backlight“** in der Geräteliste: nutzt die Ausgabe des Mainboard-Anschlusses (keine eigene, konkurrierende Ansteuerung), zeigt Anschluss, LED-Zahl, Verkabelung und geschätzten Strom; Klick öffnet den Mapping-Editor.
- **Verkabelung** im Editor: Seriell (fortlaufende Adressen), Parallel (Y-Kabel, gleiche Daten – Anordnung oben + unten gleich/gegenläufig oder links + rechts), Getrennt (eigener Anschluss je Leiste). Bei paralleler Verkabelung gibt es bewusst nur eine gemeinsame Helligkeit.
- **Einzel-LED-Test**: Schieberegler wählt eine LED, sie blinkt am Monitor und in der Vorschau.
- **Helligkeit** je Leisten-Gerät und **je Gerät** (Inspector, „Helligkeit dieses Geräts“) – wirkt auf die Ausgabe, Szenen bleiben unverändert.
- **Screen Sync für die Leisten**: Abtastfenster an der jeweiligen Bildkante mit einstellbarer Tiefe und Breite (räumliche Glättung), Schwarzfilter (Balken werden übersprungen, es wird weiter innen abgetastet), Kantenwahl bei oben/unten parallelen Leisten (kombiniert, nur oben, nur unten), eigene Sättigung; zeitliche Glättung über „Weiche Übergänge“. Die Bildschirmabtastung passt sich dem Seitenverhältnis an (32:9 → 96 × 27 statt 48 × 27).
- **Stromgrenze**: Schätzung aus den gesendeten Farben × Strom je LED × physische Leisten; über der Grenze werden alle LEDs der Leisten gleichmäßig gedimmt (gilt auch für Testlicht). Standard 2,5 A, 16,3 mA je LED (Kolink: 1,3 A/80 LEDs).
- **Räumlicher Effekt „Raumwelle“** und gleichnamige Szene: eine Welle zieht über den ganzen Tisch – hinter dem Monitor links, über Tastatur und Mauspad, ins Gehäuse – auf derselben Koordinatenbasis und Effektzeit für alle Geräte. Bereits vorhanden und weiter genutzt: Boot-Sequenz über alle Geräte, Bass-Welle aus dem Gehäuse, Farbverläufe über den ganzen Tisch, reaktive Tasten.

Geprüft mit Unit-Tests (Stromgrenze inkl. paralleler Leisten, Schwarzfilter/Kantenwahl) und im Demo-Modus. Nicht auf echter Hardware geprüft: Strommessung (es ist eine Schätzung, keine Messung), Bildschirmabtastung 96 × 27 unter Windows.

## 1.25.0 – Phase 3: RØK1N Signature Collection und Szenengalerie

- **18 Signature-Szenen** (Kategorie „Signature“): RØK1N Signature, Founder Gold, Midnight OLED, Arctic Glass, Aurora Borealis, Obsidian, Cyber Tokyo, Solaris, Deep Ocean, Nebula, Emerald, Liquid Chrome, Crimson Reactor, Thermal Pulse, Gaming Immersion, Cinema Sync, Focus Mode, Blackout. Jede Szene hat eine eigene Lichtkomposition je Geräteart (Wand-Leisten, Gehäuse, Tastatur, Mauspad), keine ist eine Regenbogenvariante (per Test geprüft). Thermal Pulse und Gaming Immersion nutzen nur echte Messwerte (CPU-/GPU-Temperatur); Gaming Immersion und Cinema Sync brauchen Screen Sync.
- **Galerie**: Die Szenenkarten zeigen Vorschaubilder aus dem digitalen Zwilling (Gesamtansicht) statt der kleinen RGB-Modelle. Die Farben rechnet der Server mit denselben Effekten und der echten Geräteanordnung – ohne die Hardware zu berühren (`POST /api/ambient/sceneframe`). Ein einziger unsichtbarer Renderer erzeugt die Bilder nacheinander, nur während die Galerie offen ist; danach bleiben sie im Speicher (keine Last für die Live-Engine).
- **Animierte Vorschau** (▶ auf der Karte): großer Zwilling mit laufender Szene, Intensität und Geschwindigkeit einstellbar, „Übernehmen“ aktiviert die Szene mit diesen Werten. Bis dahin bleibt die echte Beleuchtung unverändert.
- **Weiche Szenenwechsel**: Beim Wechsel blendet die Ausgabe aller Geräte in 0,9 s von der alten in die neue Szene über (zusätzlich zu den weichen Übergängen der Leisten).
- Weiter vorhanden: Favoriten, Duplizieren, Import/Export, gerätebezogene Anpassungen im Studio.

## 1.25.1 – Signature-Galerie mit Cover-Artworks und Szenenpräsentation

- **Cover-Artworks**: Jede Signature-Szene hat ein eigenes, prozedural gestaltetes 16:9-Motiv (`tools/covers.c`, 1600 × 900): Licht-Bänder (Signature), Goldseide (Founder Gold), Bokeh im Schwarz (Midnight OLED), Glassplitter (Arctic Glass), Polarlicht über Bergen (Aurora), Kristallsplitter mit Glut (Obsidian), Neon-Skyline (Cyber Tokyo), Sonnenuntergang über Wasser (Solaris), Lichtströmungen unter Wasser (Deep Ocean), Gasnebel (Nebula), Smaragd-Draperie mit Goldlinie (Emerald), Chrombänder (Liquid Chrome), Reaktorkern (Crimson Reactor), Wärmeinseln (Thermal Pulse), Fluchtpunkt-Streifen (Gaming Immersion), Leinwand mit Lichtsaum (Cinema Sync), ruhige Lichtlinie (Focus Mode), Statuspunkt im Schwarz (Blackout). Übrige und eigene Szenen bekommen eine aus ihrer Palette erzeugte Komposition.
- **Galerie**: große 16:9-Karten, dezente Bezeichnung, kleine echte Farbpalette, Favorit, elegante Hervorhebung der aktiven Szene, langsamer Zoom und Lichtschimmer beim Überfahren; „Anwenden“ und „Vorschau“ direkt auf der Karte. Unter „Alle“: Signature Collection zuerst, darunter „Weitere Szenen“.
- **Szenenpräsentation** (Klick auf eine Karte): Das Cover blendet weich in den fotorealistischen Zwilling mit laufender Szene über; Farbpalette, Helligkeit, Effektgeschwindigkeit, Gerät einzeln ansehen (Wand, Gehäuse, Tastatur, Mauspad), Natural/Cinematic/Immersive, Vollbild, „Szene anwenden“. Bis dahin rein virtuell.
- Die Schreibtisch-Vorschaubilder auf den Karten aus 1.25.0 sind entfernt.

## 1.25.2 – Art Direction Pass der Signature-Cover

- Alle 18 Cover neu gerendert (tools/covers.c): Farbkorrektur pro Szene, Bloom in drei Stufen, dezente Lichtstrahlen zur Lichtquelle, ACES-Tonemapping, Split-Toning, leichte Farbsäume und Filmkorn.
- Neu gestaltet: Arctic Glass (Glasprismen mit Volumen und Tiefenschärfe), Obsidian (massive Kristallformation, Glut aus der Tiefe), Cyber Tokyo (Bokeh, einzelne Neonröhren, Regen, nasse Spiegelungen), Crimson Reactor (Kern im Rauch statt Ring), Thermal Pulse (aufsteigende Wärmeschlieren), Gaming Immersion (Lichtspuren), Deep Ocean (ruhigere Kaustik).
- Hover-Animation je Cover nach Bewegungscharakter der Szene (fließen, atmen, pulsieren, funkeln, Lauflicht, Bildschirm, Wärme) – reine CSS-Darstellung, steuert keine Hardware. Bei „Bewegung reduzieren" aus.
- Layout, Paletten und Live-Vorschau im digitalen Zwilling unverändert.

## 1.26.0 – Phase 4: Thermal Evolution

- **Darstellungsprofile** der Thermal Vision (Zwilling, Modi Thermisch/Last): *Präzise* (Material sichtbar, klare Konturen), *Cinematic* (dunklere Szene, Vignette, gemessene Bauteile leuchten leicht nach), *Holografisch* (Linienbild des Modells, Messfarbe als Füllung, Scanlinien), *Blueprint* (technische Zeichnung auf Raster, Status-Konturen). Jedes Bauteil bleibt einfarbig nach seinem Messwert – keine erfundene Wärmeverteilung. Das Nachleuchten in Cinematic ist Gestaltung.
- **Bauteilfokus**: In Cinematic, Holografisch und Blueprint tritt beim Auswählen alles außer dem Bauteil zurück; Kamera fährt heran, Instrument und Verlauf in der Seitenleiste.
- **Diagnose-Scan**: Scanlinie läuft einmal über das Modell; Ergebnis je Bauteil und Lüfter (im Rahmen / Hinweis / kritisch nah / nicht bewertet) aus Temperatur relativ zur Bauteilgrenze, Verlauf der letzten Minute und Drehzahl. Ohne Sensor: nicht bewertet. Kein Belastungstest, keine Hardwareprüfung.
- **Drehzahlsensor je Lüfterplatz** frei zuordnenbar (Lüfter anklicken → Auswahl); gilt für Luftstrom, Schilder und Diagnose. Ohne Zuordnung wie bisher nach Anschlussreihenfolge (als unbestätigt gekennzeichnet).
- **Beschriftung nach Zoom**: kompakt (ein Wert) bei kleiner Darstellung oder vielen Schildern, ausführlich mit Grenzwertanteil beim Heranzoomen.
- Weichere Bauteilkanten (12 Proben auf zwei Ringen). Perspektive „Cinematic“ heißt in der Thermal Vision jetzt „Außen“, um Verwechslung mit dem Profil zu vermeiden.
- Nicht auf echter Hardware geprüft; die Explosionsansicht nutzt die Profile nicht.

## 1.27.0 – Phase 5 Showcase 2.0 und Holographic Diagnostics

**Cinematic Showcase 2.0**
- 17 Szenen in fünf Akten (Enthüllung, Hardware, Luft & Wärme, Arbeitsplatz, Finale) mit Akt- und Szenenanzeige.
- Holographic Reveal im Intro: das Foto setzt sich von unten aus den Linien des gerenderten Modells zusammen (bei „Bewegung reduzieren“ aus).
- Neue Szenen: Luftstrom, Thermal (Cinematic), CPU-Fokus (Holografisch), Bauplan, Tastatur, Mauspad, Monitor, Ambient Backlight, Gehäuse – alles Kamerafahrten in vorhandenen Zwillingen, keine neue Geometrie.
- Bildformat wählbar: Bildschirm füllen, 16:9, 21:9, 32:9 (Typografie und Instrumente skalieren mit dem Format).
- Der Showcase verändert weiterhin keine Gerätebeleuchtung.

**Holographic Diagnostics (Thermal Vision)**
- Holografisch neu: echte Materialien bleiben, kühles Grundlicht hebt das Gehäuse aus dem Schwarz, feine Konturen in Cyan bzw. in der Messfarbe mit leichtem Lichtsaum, dezente Scanlines, keine Farbflächen.
- Dynamisches Diagnose-HUD (Holografisch, Blueprint): zuerst nur CPU, GPU und Bauteile ab 85 % ihrer Grenze; weitere bei Hover oder Auswahl. Instrumente mit Temperatur, Grenzwertanteil, Verlauf, Auslastung, Leistung und Drehzahl – nur, was gemessen wird. Messpunkte als Fadenkreuze, Lüfterdrehzahl als Marke ohne Linie. 32:9: zweite Instrumentenspalte, wenn nötig.
- Component Focus 2.0: Kamera fährt heran, Rest tritt zurück, räumlicher Fokusrahmen und großes Live-Instrument.
- Ein CPU-Sensor wird nie als Pumpen- oder Kühlmitteltemperatur übernommen (auch nicht per manueller Zuordnung).
- Diagnose-Scan 2.0: geneigte Scan-Ebene wandert durch das Gehäuse, Konturen und Messwerte erscheinen nacheinander.
- Blueprint: tiefschwarzer Hintergrund, perspektivisches Bodenraster, transparente Cyan-Strukturen; keine Hintergrundfläche mehr.
- Bedienung gruppiert: Darstellung, Kamera, Daten, Overlays, Erweitert.
- Nicht auf echter Hardware geprüft.

## 1.28.0 – RØK1N Cinematic Director

- **Drei Präsentationsstile** plus Kombiniert (Auswahl in der Bedienleiste, gemerkt; auch per `?style=hardware|holo|ambient|combined`):
  *Hardware Experience* (Gesamtansicht ↔ Makros, hellere Ausleuchtung), *Holographic Intelligence* (Reveal, HUD, Fokus CPU/GPU, Luftstrom, Thermal, Bauplan, zurück zur realen Hardware), *Ambient Experience* (ganzer Arbeitsplatz, fünf Signature-Szenen, Backlight, Tastatur, Mauspad, Monitor), *Kombiniert* (16 Szenen).
- **Holographic Reveal im Gehäuse**: realistisch beleuchtetes Gehäuse → langsam wandernde Scan-Ebene verwandelt es Schritt für Schritt in die holografische Diagnoseansicht, Live-Telemetrie erscheint am jeweiligen Bauteil → Halten → Ebene läuft zurück zur realen Hardware.
- **Signature-Szenen am Arbeitsplatz**: Farben berechnet der Dienst nur als Vorschau (`/api/ambient/sceneframe`), sie gehen nie an die Geräte; Wand, Tastatur, Mauspad und Lüfter leuchten im Modell entsprechend, Überblendung zwischen den Szenen.
- **Kamera & Komposition**: Gesamtansichten auf die Mitte des Arbeitsplatzes (nicht des Bildes) – der Arbeitsplatz ist in 16:9 und 32:9 vollständig zu sehen; ruhigere Fahrten; Texte je Szene oben oder unten, links oder rechts; kleinere, ruhigere Typografie.
- **Präsentationsmodus** (Einstellungen): endlos im Vollbild, Bildschirm bleibt an (Wake Lock, wenn der Browser es erlaubt), OLED-Schonung lässt Texte und Instrumente je Szene um wenige Pixel wandern.
- **Monitor-Leisten korrekt gezählt**: bei paralleler Verkabelung „160 LEDs physisch · 80 adressierbare Positionen (2 Leisten parallel)“ – im Studio, im Leisten-Editor, im Lüfter-&-Streifen-Editor und im Showcase.
- Nicht auf echter Hardware geprüft (auch Wake Lock und Vollbild im WebView2 nicht).

## 1.29.0 – Phase 6: Qualitätsprüfung
- **Leistungsmessung** (Optionen → Leistungsmessung): misst auf dem eigenen PC je Ansicht Bildrate, Zeichendauer des Zwillings, CPU-Anteil des Dienstes sowie CPU- und GPU-Auslastung; Protokolle lokal speichern und vergleichen. Während der Messung zeigt eine kleine Anzeige unten rechts die Laufzeit.
- **Showcase-Bildrate**: „Flüssig (bis 60)“ oder „Sparsam (30 Bilder/s)“ für den Dauerbetrieb.
- **LED-Leisten in Serie**: Vorlage „Oben + unten (Serie)“ im Leisten-Editor (oben rechts → links, unten links → rechts).
- Vergleich und Messwerte: docs/QA-1.29.md.

## 1.30.0 – RØK1N Motion Collection & Spatial Choreography Engine

**Engine (Motion.cs, Reactions.cs)** – alles je LED live berechnet, keine Videos:
- Mehrphasige Abläufe mit automatischen Ruhephasen, räumliche Ausbreitung in Zentimetern auf dem Schreibtisch, Nachleuchten, Echos, Beschleunigung/Abbremsen,
  bewegte Lichtpartikel, kontrollierter Zufall (je Zyklus neu, aber reproduzierbar), gemeinsame globale Effektzeit, Verzögerung je Gerätegruppe (Monitor, Tastatur, Mauspad, Gehäuse).
- Dynamik-Regler je Szene: **Calm** (ruhig, lange Pausen), **Balanced**, **Intense** (schneller, mehr Partikel und Echos); einstellbare Komplexität.
- **Reduzierte Bewegung** (Einstellung): Motion-Effekte nur als langsame, ortsfeste Übergänge.
- Sicherheit: automatischer Test prüft alle 12 Effekte in allen Dynamikstufen über 90 s – höchstens 3 Helligkeitswechsel-Paare (≥ 10 %) pro Sekunde, Glitch-Zustände halten ≥ 200 ms, Unterbrechungen dimmen auf ≥ 30 %.
- Zonen: Effekte werden an den echten LED-Positionen berechnet – das MM700 mit drei Zonen bekommt drei Farben, keine vorgetäuschten Pixel. Die Monitor-Leisten bekommen so viele unabhängige Werte, wie adressierbare Positionen existieren (parallel 80, in Serie 160).

**12 Motion-Szenen:** Shockwave, Thunderstorm, Hyperspace, Molten Core, Sentience, Collision, Eclipse, System Glitch, Bioluminescence, Midas Touch, System Scanner, Gravity Well – mit eigenen Cover-Artworks (Standbild + animierte Schleife beim Überfahren; tools/motion-covers.c).

**Reaktive Ereignisse** (Automationen → Reaktionen, standardmäßig aus): Spielstart/-ende (3 s entprellt), Tastendruck, CPU-/GPU-Auslastung, Temperaturanstieg, FPS-Ziel, Systemwarnung, Musikimpuls (Audio Reactor), Inaktivität (dimmt), Rückkehr nach Pause. Je Regel Schwelle, Hysterese, Glättung und Abklingzeit; Lichtakzent als Welle vom passenden Ursprung (Monitor, Gehäuse, Taste).

**Motion Director** (Effekt-Labor): Zeitachse mit bis zu 12 Phasen (Effekt, Dauer, Überblendung, Farben, Dynamik, Geschwindigkeit, Intensität, Partikeldichte, Größe, Richtung), Wiederholung (endlos, hin und zurück, einmal), kontrollierte Zufallsvariation der Dauern, Auslöser (Reaktion), Start- und Endzustand, Geräteverzögerungen, virtuelle Vorschau aus derselben Engine.

**Vorschau:** Szenenvorschau und Director rechnen virtuell (die Geräte bleiben unverändert). Bei Midas Touch und Sentience werden Tastendrücke in der Vorschau simuliert – das steht dort dabei.

Nicht auf echter Hardware geprüft (OpenRGB-Zonen, echte Tastendrücke, Audio, Energiesparmodus).
