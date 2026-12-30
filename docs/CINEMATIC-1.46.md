# RØK1N 1.46 – Cinematic Visual Polish

## Drei Inszenierungen statt drei Helligkeiten
Natural, Cinematic und Immersive haben je ein eigenes, vollständig gerendertes Lichtset bei identischer Kamera und identischen LED-Pässen:
- **Natural** – warme Deckenleuchte und Raumlicht, ruhige cremefarbene Wand.
- **Cinematic** – seitliches Führungslicht, schmale Lichtbänder an den Kanten, kleiner Verlauf auf der Wand, Boden und Tischbeine dunkel, leichter Randabfall.
- **Immersive** – dunkler Raum mit kühlen Lichtkanten; LED-Leisten, Lüfter und Tastatur beleuchten Wand, Tisch und Hardware.

Dateien: `base.webp` (Natural), `base_cinematic.webp`, `base_immersive.webp` (für den PC zusätzlich `open_*`), Skalierung unter `looks` im Manifest. Fehlen sie (eigene ältere Renderings), gelten wie bisher Helligkeitsfaktoren. Das Echtzeit-3D nutzt dieselben drei Lichtsets: eigene Umgebung (`studio*.hdr`), eigenes Hauptlicht, eigenes vorberechnetes Raumlicht am Tisch.

## Kamera
Schreibtisch: Augenhöhe 44 cm über der Platte, 31 mm. PC: 33,5 cm, 42 mm. Foto und 3D verwenden dieselbe Einstellung.

## Hardware
- Bose Companion 3 Series II (zwei Satelliten, Regler) nach Handbuchmaßen und zwei Fotos, ohne Schriftzug. Der Bass ist auf den Fotos nicht zu sehen und fehlt.
- Radiator mit doppelt so dichten Lamellen und Wasserkanälen, Pressrillen an den Schlauchhülsen, Kammerteilung am Grafikkartenstecker, zusätzliche Tiefenkontur im Naben-Spiegel.
- Wandputz feiner und dunkler.

## Prüfstatus
- Automatisiert: 178 C#-Tests, 101 Oberflächen-Unit-Tests, 51 Browser-Tests.
- WebGPU-Pfad mit Software-Adapter gezeichnet, keine Shaderfehler. Auf der RTX 4070 SUPER: ausstehend.
- Vergleich: docs/qa/QA-1.46.jpg (je Zeile gleiche Kamera, überall dasselbe eingefrorene RGB-Bild der Szene Nebula, Demo-Modus).
