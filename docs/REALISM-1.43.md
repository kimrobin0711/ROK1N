# RØK1N 1.43 – Realismus, intelligente Messwerte, Arbeitsplatz als Digital Twin

## Lüfter (Echtzeit-3D)
- Blätter gleichmäßig transluzent in der echten Lüfterfarbe (zur Nabe hin etwas heller); kein weißes Grundlicht bei Beleuchtung, ohne RGB milchig grau.
- Infinity-Naben: fast schwarzer Spiegel, elf Spiegelringe in wachsender Tiefe (Mehrfachreflexion) statt glänzender Kugel.
- Seitliche Infinity-Fenster (Radiator rechteckig, Seitenlüfter spitz) mit kräftigeren Lichtkonturen.
- Hinterer Lüfter: hat die Lüfterkette mehr Lüfter als Plätze ihrer Position, bekommen weitere Lüfter den nächsten freien Platz (z. B. hinten) statt unbeleuchtet zu bleiben.
- Lüftergruppen: alle fünf drehen mit ihrem (gemeinsamen) Sensorwert.
## Hardware
- Kondensatoren mit Sollbruchkerbe, Schlauchanschlüsse mit Sechskant und Klemmring, Radiator-Anschlüsse mit Sechskant, GPU-Abdeckung mit gerundeten Kanten.
- Schlauchgewebe sichtbar in Farbe und Relief; Lichthöfe der Lüfter (dezente Lichtstreuung); Glas-Spiegelungen der Lüfter.
## Messwerte
- Nur an sichtbaren Bauteilen (Strahlen gegen das Modell, Glas zählt nicht als Verdeckung), weiches Ein-/Ausblenden, Überlappungen ausgeblendet, Nahaufnahme höchstens drei Werte nahe der Bildmitte. Holographic/Blueprint zeigen verdeckte Bauteile.
- Pumpenblock: „CPU-Temperatur“ (Prozessorsensor) getrennt von „Pumpe … U/min“ (gemessen).
- Detailpanel: große Hauptwerte, Live-Verlauf der letzten Minute, Zusatzzeilen, „Komponente lösen“/„Komponente einsetzen“.
## Arbeitsplatz (Ambient → Gesamtansicht → 3D)
- Dieselben Gerätemodelle wie die Fotoansichten (desk.glb aus derselben Szene: G9, MM700, Tastatur, Tisch, Wand) plus dasselbe Gehäuse wie Thermal.
- Tasten einzeln in ihren echten Farben (Zuordnung über die Tastenlage), Mauspad-Zonen, LED-Streifen auf der G9-Rückwand mit Wandschein.
- Klick auf Gerät: weiche Kamerafahrt dorthin, Beleuchtung des Geräts zum Bearbeiten ausgewählt; am PC einzelne Bauteile.
- Perspektiven inkl. Rückseite; Kamerafahrt (Gesamt → Tastatur → Rückseite → Monitorbeleuchtung → PC-Innenleben → Lüfter-Makro → Gesamt).
- „Anordnen“: Monitor, Mauspad, PC-Seite, Wandabstand.
- Monitor: Aus, Hintergrund (Standard), Command Center, Live (nur auf ausdrückliche Wahl, kleines Screen-Sync-Farbraster 48 × 27 nur lokal, nicht gespeichert).
- Ambient: Perspektiven und Modellfunktionen als kompakte Menüs, keine Messwerte.
## Prüfstatus
- Automatisch getestet (Demo, Software-Rendering). Auf deiner Hardware: ausstehend. QA: docs/qa/QA-1.43.jpg (Farben im Vergleich nachgestellt).
- Foto-Ansichten noch Modellstand 1.42.1 (kleine Geometriedetails wie Kondensatorkerben fehlen dort).
