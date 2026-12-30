# RØK1N 1.36 – Thermal Vision UX, schnellerer 3D-Start, getrennte Lichtsteuerung

## Thermal Vision: eine Bedienleiste
- Vier Hauptmodi: **Hardware · Thermal · Hybrid · Holographic** (je Modus vorkonfiguriert, Einstellungen je Modus gespeichert).
- Rechts kompakt: **3D | Foto**, Menü **Modell** (Explosion mit Abstand, Glasscheiben öffnen), **Ebenen** (Beschriftung, Luftstrom, Werte Temperatur/Last, Skala, Deckkraft – nur wo relevant), **Ansicht** (Standard / Blueprint / 3D-Schema, Bildstil, Kamera innen/außen, Kurzinfo).
- **Diagnose-Scan** nur im Holographic-Modus. Rendering-Qualität weiter hinter dem Zahnrad der 3D-Ansicht.
- In der Echtzeit-3D steuert die Thermal-Leiste die 3D-Szene direkt; die doppelten Schalter in der 3D-Fläche entfallen.
- Dauerhafte Erklärtexte im Bild entfernt (Kurzinfo im Menü „Ansicht“).

## Ambient Studio (Echtzeit-3D)
- Keine Diagnose-Modi, Messwert-Etiketten, Luftstrom oder Scan mehr; Auswahlkarte ohne Sensorwerte. Erhalten: Perspektiven, Explosion, Demontage/Zusammenbau, Scheiben öffnen.

## Echtzeit-3D: schnellerer Start
- Ein Material (Shader) je Materialart statt je Bauteil; Bauteilwerte (Auswahl, Wärme, Abblenden) über Objekt-Uniforms.
- Shader/Pipelines werden vor dem ersten Bild asynchron vorbereitet; Ladeanzeige bis zum ersten fertigen Bild, Etiketten erst danach.
- Kollisionsstrukturen für das Anklicken erst beim ersten Klick.
- glTF 8,2 MB statt 12 MB (flache Beschriftungen, kleine Farbdetails auf vorhandene Materialien).
- Messung auf der RTX 4070 SUPER: **ausstehend**.

## Lüfter & LED-Streifen
- Effekt, Farben, Tempo und Helligkeit gelten nur für den gewählten Anschluss (z. B. nur JRAINBOW1-Streifen oder nur JRAINBOW2-Lüfter).
- Bearbeitete Schnellsteuerung liegt immer über den Szenen-Ebenen; vorher konnte eine spätere Szenen-Ebene die Änderung (z. B. Helligkeit) verdecken.
- Auf echter Hardware: **ausstehend**.
