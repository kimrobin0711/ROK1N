# RØK1N 1.47 – MX Master 3S und 3D-Ansicht ohne Neuladen

- **Maus:** Freiform aus Querschnitten (`tools/photo-render/mouse3s.py`) nach Foto und Herstellermaßen 124,9 × 84,3 × 51 mm: Daumenauflage, umlaufende Griffrippen, Metallrad mit Rändelung, Modustaste, Daumenrad, zwei Seitentasten, Gestentaste, Metallkante am Heck. Ohne Schriftzug, ohne RGB. Dasselbe Modell in Foto und Echtzeit-3D.
- **3D-Ansicht:** Einmal geladene Ansichten bleiben angehalten im Speicher (`web/src/rt/pool.ts`), höchstens zwei. Freigabe nach 15 Minuten ohne Nutzung, während eines Spiels nach einer Minute, oder bei verlorener Grafikverbindung. Verlässt man die Ansicht während des Ladens, lädt sie im Hintergrund fertig.
- **Live-Bild (1.46.1):** läuft mit jeder Lichtszene, Voraussetzung ist nur eingeschaltetes Screen Sync.
- **Einstellungen:** Änderungen direkt vor dem Schließen oder Neuladen gehen nicht mehr verloren (vorher konnte ein älterer Serverstand sie überschreiben).
- **3D-Innenansicht:** Studio-Lichtstimmung war seit 1.46 überbelichtet (mattschwarze Teile wirkten weiß) und farbiges Streulicht zu kräftig; neu abgestimmt. RAM-Kühler matt, Platine ohne spiegelnde Klarlackschicht (zwei helle Lichtpunkte über dem RAM).
- **1.47.1 – Kühlschläuche:** Winkelanschlüsse am Pumpenkopf nach Fotos, Schläuche laufen vor dem RAM (gut 10 mm Abstand) statt hindurch. Test: web/tests/twin.test.ts.
- **1.47.2:** Fotoansichten, Explosion, Schreibtisch und Showcase mit demselben Schlauchverlauf neu gerendert.
- **1.47.2 – Explosion:** Tiefenbereich enthielt den unendlich fernen Hintergrund, dadurch war die Verdeckung zufällig und die Schläuche verschwanden hinter dem Mainboard. Behoben in pack_x.py und ExplodedView.tsx.
- **1.48.0 – Namensschild:** Etikett 54 × 25 mm vorne rechts auf der Fußplatte des Monitors (`web/src/lib/nameplate.ts`), in Foto und 3D, Schalter „Namensschild“ neben „Monitor“ bzw. im Zahnradmenü; die Einstellung gilt für beide Ansichten und bleibt gespeichert. Nicht in die Bilder gerendert, nimmt das Licht der Fußplatte an.
