# RØK1N 1.34.0 – Echtzeit-3D: Feinschliff und Phase 2

## Feinschliff
- **Bloom** nur noch aus dem LED-Licht, deutlich schwächer und enger; Lüfterblätter und Spiegelstrukturen bleiben auch bei hellem RGB sichtbar
  (Blätter fast deckend, Farbtreue der LEDs etwas zurückgenommen).
- **Infinity-Spiegel:** Hinter dem halbdurchlässigen Deckglas wiederholt sich der innere Lichtring – je Spiegelung tiefer, kleiner und schwächer,
  mit echter Parallaxe aus Blickrichtung und Lage der Nabe (Farbe = Mittel des Lüfters). Der Spiegel selbst bleibt dunkel.
- **Glas:** dünne Scheibe mit Fresnel-Spiegelung, Tönung je Glasfläche wie die Glasfarbe in Cycles; Kanten spiegeln bei streifendem Blick stärker.
- **Dunkle Metalle:** eloxiertes Aluminium mit mindestens ~3,5 % Reflexion und etwas klarerem Glanz (vorher wirkten sie wie mattes Kunststoff).
- **Boden:** Spiegelung stark reduziert, Kontaktschatten unter dem Gehäuse.
- **RGB-Lichtschein:** je Lüfter ein farbiges Punktlicht (Farbe = Mittel der Segmente, Stärke aus der Leuchtfläche der Ringe ≈ π·L·A).
- **Keine Doppelbelichtung:** Das vorberechnete Licht (_IRR) enthält ausschließlich die drei Innenlichter (in Cycles nur diffus);
  beim Backen leuchtet nichts anderes (Lüfterringe ohne Emission, Hauptlicht und Studio aus). Hauptlicht (Echtzeit mit Schatten),
  Studio-HDRI (ohne Hauptlicht und Innenlichter) und RGB-Punktlichter überschneiden sich nicht.

## Vergleich Cycles ↔ Echtzeit
`3D-Vergleich-identisch.png`: gleiche Kamera (Lage, Brennweite, Seitenverhältnis, 2200 × 1210), gleiche Modellgeometrie, alle Lüfter
in derselben Farbe (RGB 170, 60, 255), gleiche Filmkurve und Belichtung. Cycles: Grundbild + Lüfterlicht-Pässe (wie die Fotoansicht),
Echtzeit: Qualität „Hoch“, Software-Rendering. Unterschied: Cycles mit leichter Schärfentiefe (Blende 14).

## Phase 2
Eine Szene für alle Darstellungen (Ambient Studio › Gehäuse › 3D und Thermal Vision › Echtzeit-3D):
- **Real · Thermal · Holographic · Blueprint** – weich überblendet, dieselben Materialien, Bauteil- und Sensorzuordnungen.
  Thermal: Wärmefarbe der Thermal-Vision-Skala nur bei echtem Messwert, ohne Sensor fein schraffiert.
  Holographic: Fresnel-Konturen (Messfarbe, wenn gemessen) plus räumliche Kanten aus Normalen und Tiefe.
  Blueprint: flache Flächen, weiße Kanten, Raster im Hintergrund.
- **Explosion** stufenlos, Montagekette wie in der 2.5D-Explosion; Kabel und Schläuche sind Rohre entlang der Blender-Kurven und bleiben an beiden Anschlüssen.
- **Scheiben öffnen** (Seiten- und Frontscheibe), **Bauteil einzeln ausbauen** in der Bauteilkarte.
- **Auswahl:** Klick fokussiert, Kamera fährt sanft hin; in Thermal/Holographic/Blueprint treten die anderen Teile zurück.
- **Scan:** echte Ebene wandert durch das Gehäuse, Leuchtsaum, wo sie die Geometrie schneidet.
- **Luftstrom:** schematische Partikel von den Ansaug- zu den Abluftlüftern (Richtung aus der Konfiguration, Tempo aus den Drehzahlen).
- **Werte:** räumlich verankerte Live-Werte an den Bauteilen (folgen Kamera und Explosion).
- **Demontage/Zusammenbau** als gestaffelte Animation, Kamera passt den Ausschnitt mit.
- **Eigene Konfigurationen:** Das lokale Rendern exportiert das 3D-Modell automatisch mit (`rt/case.glb`, `rt/studio.hdr`).
  Die 3D-Ansicht nimmt das Modell des aktiven Zwillings, sonst das mitgelieferte Gehäuse.
- **Leistungstest** (Zahnrad): jede Qualitätsstufe ~8 s, Bildrate, GPU-Zeit je Bild und GPU-Last laut Treiber; auch während eines Spiels ausführbar.

## Hardwaretest – AUSSTEHEND
| Prüfung | Stand |
|---|---|
| WebGPU auf RTX 4070 SUPER (WebView2) | **ausstehend** |
| Bildrate/GPU-Zeit Niedrig · Mittel · Hoch · Ultra | **ausstehend** (Leistungstest im Zahnrad-Menü) |
| GPU-Last parallel zu einem laufenden Spiel (sparsamer Modus 10 fps) | **ausstehend** |
| Software-Rendering (SwiftShader, WebGL 2) in der Entwicklungsumgebung | geprüft (Funktion, nicht Leistung) |
