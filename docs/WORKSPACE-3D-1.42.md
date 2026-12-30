# RØK1N 1.42 – Arbeitsplatz in Echtzeit-3D, Konfigurator, Asset-Versionierung, QA

## Arbeitsplatz in Echtzeit-3D (Ambient → Gesamtansicht → „3D“)
- Schreibtisch 180 × 72 cm (schwarz, weiße Beine, Rollcontainer), Odyssey G9 mit 1000R-Krümmung (Bild 119 × 33,5 cm), weiße Rückseite, Standfuß, Webcam.
- Tastatur: Tastenkappen an den echten LED-Positionen des Geräts, Farbe je Taste aus den LED-Daten (ohne bekanntes Layout keine Tastenbeleuchtung).
- MM700: Rand in den Zonen links/rechts, Logo am Hub – Farben über dieselbe Zonenzuordnung wie die Fotoansicht.
- MX Master 3S ohne RGB.
- LED-Streifen hinter dem Monitor: jede LED an der Stelle aus der Streifen-Einrichtung, Lichtschein auf der Wand je Abschnitt aus dem Mittel der LEDs; parallele Streifen zeigen dieselben Farben (keine vorgetäuschten unabhängigen Farben).
- Bildschirm: Command Center (live) oder OLED-Schwarz (Einstellung „Monitor-Dashboard“). Keine Bildschirmaufnahme.
- Wand ausblendbar; Perspektiven Arbeitsplatz, Draufsicht, Seitlich, PC, Gehäuse; Explosion/Demontage des PCs funktionieren weiter.
- Gehäuse = dasselbe glTF wie in Thermal (gleicher Modellstand).

## Arbeitsplatz-Konfigurator (3D → Zahnrad)
- Monitor-Mitte, Mauspad-Mitte (cm von links), PC-Abstand zur Wand, PC links/rechts; „Wie auf den Fotos“ setzt die Werte aus den Fotos zurück. Gespeichert im Browser.

## Asset-Versionierung
- `web/public/photo/assets.json` (Generator `tools/assets.py`): Modellstand und Prüfsumme je Paket (3D, Foto Cinematic/Innen, Explosion, Arbeitsplatz, Showcase, Varianten). Anzeige im erweiterten 3D-Bereich, ältere Pakete werden benannt.
- Showcase-Nahaufnahmen mit aktuellem Modell neu gerendert.

## Aufgeräumt
- Erklärtexte in Thermal (Lüftergruppen, Diagnose) und Zwilling-Konfigurator als Info-Symbol mit Tooltip.

## Prüfstatus
- Automatisch getestet: Unit-, Backend- und Oberflächentests (Demo, Software-Rendering).
- Auf deiner Hardware verifiziert: noch nichts aus 1.36–1.42. Ausstehend: WebGPU/RTX 4070 SUPER (Leistung), Arbeitsplatz-Abstände, LED-Farben der echten Geräte.
- QA-Vergleich Modell ↔ Fotos: docs/qa/QA-1.42.jpg
