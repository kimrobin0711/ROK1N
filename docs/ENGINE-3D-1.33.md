# RØK1N 1.33.0 – Echtzeit-3D-Engine (Prototyp: Gehäuse)

## Bedienung
Ambient Studio › Gehäuse › **3D**. Ziehen dreht, Mausrad zoomt weich (zum Mauszeiger), rechte Maustaste verschiebt.
Unten die Perspektiven aus den Blender-Renderings (Cinematic, Innen, Lüfter, Grafikkarte, Mainboard, Pumpe, Radiator, Untersicht).
Klick auf ein Bauteil zeigt dieselben Live-Werte wie Fotoansicht und Thermal Vision (gleiche Sensorzuordnung).
Das Zahnrad öffnet den erweiterten Bereich: Qualität, Bildrate, Lüfterdrehung, sparsamer Modus beim Spielen, Leistungsanzeige.
Die Fotoansicht (Cinematic/Innenansicht/Explosion) bleibt unverändert als hochwertige Alternative; startet 3D nicht, wird sie angeboten.

## Technik
- **Engine:** three.js r188, `WebGPURenderer` (WebGPU, sonst automatisch WebGL 2), Node-Materialien (TSL).
- **Modell:** `case.py gltf` exportiert dieselbe Geometrie wie für Cycles (Modifikatoren angewendet), zusammengefasst je Bauteilgruppe und
  Material (91 Teile, 142 000 Vertices, 7,7 MB GLB). Lüfterringe tragen Segment-Index und Helligkeit als Vertex-Attribute, Rotoren sind getrennt.
- **Materialien:** Werte des Principled BSDF (Farbe, Rauheit, Metall, Klarlack, IOR, Glanz) plus dieselben prozeduralen Strukturen in
  Objektkoordinaten (gebürstetes Metall, Pulverbeschichtung, Lochblech, Platine, Geflecht) mit Relief; Strukturen unter Pixelgröße werden ausgeblendet.
- **Licht:** Hauptlicht mit weichen Schatten (VSM), übrige Studio-Leuchtflächen als HDRI (`case.py hdri`, dieselben Flächen und Energien),
  Innenlicht als in Cycles vorberechnetes diffuses Licht je Vertex (mit Schatten und indirektem Licht) – in Cycles wirken diese Lichter
  ebenfalls nur diffus. Umgebungsverdeckung GTAO, dunkler spiegelnder Boden mit Kontaktschatten.
- **Glas:** dünne Scheibe physikalisch: Spiegelung nach Fresnel, Hintergrund mit der Glasfarbe aus Cycles getönt (je Fläche).
- **Infinity-Lüfter:** gestaffelte Lichtringe hinter halbdurchlässigem Spiegel wie im Blender-Modell, Farbe je Segment live.
- **Bild:** Bloom nur aus LED-Licht, zeitliche Kantenglättung (TRAA, Hoch/Ultra) bzw. SMAA (Mittel), Filmkurve wie die Fotoansicht
  (Blender AgX „Punchy“ als 3D-LUT) mit Farbtreue der LEDs.
- **Leistung:** gezeichnet wird nur bei Änderung (Kamera, LED-Farben, drehende Lüfter); danach noch 24 Bilder zum Beruhigen der
  Kantenglättung. Pause, wenn die Ansicht nicht sichtbar ist. Beim Spielen (erkanntes Spiel) 10 fps und niedrige Qualität.
  Qualitätsstufen: Niedrig (0,75× Auflösung, ohne AO), Mittel (AO halbe Auflösung, SMAA), Hoch (1,5×, AO, TRAA), Ultra (2×, Schatten 4096).

## Prüfstand
- Getestet in der Entwicklungsumgebung nur mit Software-Rendering (SwiftShader, WebGL 2): Laden, Perspektiven, Auswahl, Einstellungen,
  Pausieren (Playwright); visueller Vergleich mit Cycles (Bilder im Auslieferungsordner).
- **Nicht gemessen:** GPU-Auslastung und Bildrate auf der RTX 4070 SUPER sowie der WebGPU-Pfad – in der Entwicklungsumgebung gibt es keine
  Grafikkarte. Zum Messen: Zahnrad › „Leistung anzeigen“ (GPU-Zeit je Bild über Zeitmessung der Grafikkarte, Bildrate, GPU-Last laut Treiber).
- Eigene, lokal gerenderte Zwillinge haben noch kein 3D-Modell; die 3D-Ansicht zeigt das mitgelieferte Gehäuse.

## Nächste Schritte
Explosion, Thermal/Holographic/Blueprint als Shader in 3D, danach Tastatur, Mauspad, Monitor mit Leisten, Arbeitsplatz;
3D-Export auch für selbst gerenderte Zwillinge.
