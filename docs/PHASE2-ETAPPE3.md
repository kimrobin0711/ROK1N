# RØK1N 1.2.0 – Phase 2, Etappe 3: Design-System und Command Center 2.0

## Design-System (wirkt in allen Ansichten)

- **Lesbarkeit:** Sekundärtexte in allen 8 Themes auf mindestens 5,2 : 1 Kontrast angehoben (vorher teils 2,6 : 1). Tabellen, Beschriftungen und Kennungen größer; ab 2400 px Breite größere Grundschrift.
- **Tiefe:** Instrumente und Seitenflächen haben eine leicht angehobene Fläche mit Lichtkante oben – auf OLED weiterhin praktisch schwarz.
- **Seitenlayouts:** Warnungen und Systeme zweispaltig (keine halbleeren Bildschirme mehr), Energie und Verlauf mit Flächen, Seitenbreite bis 2400 px.
- **Leerzustände:** FPS-Instrument zeigt ohne Spiel die letzten Sessions; FPS-Verlauf sagt, dass keine Frames gemessen wurden, statt leer zu bleiben.
- **Leere Flächen in Instrumenten:** Laufwerke (Lese-/Schreibrate) und Leistung (System/GPU/CPU) füllen freien Platz mit dem echten Verlauf der letzten 5 Minuten; bei wenig Platz blendet er sich aus.
- **Hohe Instrumente** (z. B. CPU auf 2560×1440): Grafik oben groß, Kennzahlen darunter.

## Command Center 2.0

- **Reaktor:** Skala auf den Lastringen (alle 2,5 %, beschriftet 25/50/75), Ringbeschriftung CPU/GPU/RAM, äußerer Leistungsring (geschätzter Verbrauch relativ zur Warnschwelle).
- **Energieimpulse:** laufen auf jedem Lastring; Tempo = gemessene Auslastung (bei 0 % steht der Impuls).
- **Zustände:** Leerlauf, Last, Gaming (GPU-Akzent, schnellere Rotation), Warnung (Teilring in Warnfarbe), kritisch (Warnring).
- **Energieleitungen** vom Core zu CPU, GPU, RAM und Leistung, Impulse fließen zum Core, Tempo und Helligkeit = Auslastung; Leitungen überdecken keine anderen Instrumente.
- **Klickbare Instrumente:** CPU, GPU, RAM, Laufwerke, Netzwerk, Leistung, Kühlung und Core öffnen eine Detailansicht mit 10-Minuten-Verlauf (je Einheit ein eigenes Diagramm) und allen Messwerten – z. B. je Kern Last, Threads, gemeldeter und effektiver Takt, VID; Grenzwerte mit Quelle; SMART; Netzwerkadapter; Health-Faktoren und Mainboard-Sensoren mit Kennzeichnung. Esc oder Klick daneben schließt.

## Diagramme

- Werteachse nur, wenn alle Reihen dieselbe Einheit haben (nie Temperatur auf einer %-Achse).
- Lücken erst ab 12 s bzw. 3 × Messintervall (nachgeladener 5-s-Verlauf wird nicht mehr als Punkte gezeichnet).

## Tests

64 .NET-, 15 Frontend- und 26 Playwright-Tests bestanden (neu: Detailansicht mit getrennten Einheiten). Screenshots geprüft bei 1920×1080, 2560×1440, 5120×1440 und iPhone hoch/quer.

## Abnahme auf deinem PC

1. Command Center: Energieimpulse auf den Ringen werden unter Last schneller, im Leerlauf langsam.
2. Klick auf CPU → Detailansicht rechts; 8 Kerne mit gemeldetem/effektivem Takt; Esc schließt.
3. Spiel starten → Core wechselt in den Gaming-Zustand (Violett-Akzent), Warnung → Teilring in Warnfarbe.
4. Seiten Warnungen, Systeme, Energie: keine halbleeren Bildschirme mehr auf dem 49-Zöller.
5. Lesbarkeit der grauen Beschriftungen aus normalem Sitzabstand.

Nächste Etappe 4: Thermal Vision X-RAY und realistischere Hardware-Grafiken (GPU mit Kühler/Backplate, DDR5 mit Chips, NVMe).
