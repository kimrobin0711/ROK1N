# RØK1N 1.32.0 – Interactive Hardware Disassembly

## Was neu ist
Die Explosionsansicht ist jetzt interaktiv und nutzt in Ambient Studio, Thermal Vision und Cinematic Showcase **dasselbe Modell**
(`ExplodedView`, Paket `photo/case-v1/explode/xmanifest.json` bzw. der selbst gerenderte Zwilling).

- **Explosionsgrad 0–100 %** stufenlos (Regler). Jede Bauteilgruppe bewegt sich entlang ihres echten 3D-Versatzes; die Montagekette
  wird berücksichtigt (Grafikkarte, RAM und Pumpe fahren mit dem Mainboard).
- **Einzelner Ausbau**: jedes Bauteil per Chip oder in der Bauteilkarte einzeln aus- und wieder einbauen.
- **Getrennte Glasscheiben**: Seitenscheibe und Frontscheibe sind eigene Ebenen.
- **Räumlich getrennt**: Gehäuse, Mainboard, RAM, Grafikkarte, AIO-Pumpe, Radiator, Radiatorlüfter, Ansauglüfter, Abluftlüfter, Netzteil.
- **Kabel und Schläuche** werden nicht in Ebenen gebacken, sondern als 3D-Kurven aus dem Modell zwischen ihren Anschlüssen gezeichnet.
  Beide Enden folgen ihrem Bauteil – es gibt keine abgerissenen Kabelstücke. Abschaltbar.
- **Bauteilfokus**: Überfahren hebt hervor, Klick fokussiert (Kamera fährt hin, der Rest tritt zurück) und öffnet eine Karte mit
  den Live-Werten. Doppelklick löst den Fokus.
- **Live-Telemetrie je Bauteil** aus denselben Daten wie Thermal Vision (inkl. eigener Sensorzuordnung). Ohne Sensor steht „kein Sensor“
  dabei; CPU-Werte werden nicht als Pumpen- oder Kühlmitteltemperatur gezeigt.
- **Beschriftungen** als ruhige Spalten links und rechts, **Montagelinien** von der Montageposition (Fadenkreuz) zum Bauteil.
- **Demontage/Zusammenbau abspielen**: Glas → Lüfter → Radiator → Grafikkarte → RAM → Pumpe → Mainboard → Netzteil, jeweils weich
  an- und auslaufend; die Kamera passt den Ausschnitt mit. Bei „Animationen reduzieren“ in Windows springt die Ansicht ohne Animation.

## Drei Darstellungen
- **Cinematic Explosion** – gerenderte Materialien mit den tatsächlichen Lüfterfarben der Szene (Segmentfarben am Ring,
  Lichtschein auf benachbarten Bauteilen), Filmkurve wie im Zwilling.
- **Holographic Explosion** – transparente Ebenen, Konturen aus Tiefe und Normalen, Einfärbung nur bei echtem Messwert.
- **Engineering Blueprint** – technische Zeichnung: sichtbare Kanten durchgezogen, verdeckte Kanten gestrichelt, Glas schraffiert,
  Montagepositionen und Hüllquader-Maße des Modells.

## Technik (2.5D, keine Bildüberblendung)
Blender rendert jede Bauteilgruppe einzeln:
- `x:<gruppe>` im Verbund (andere Bauteile für die Kamera unsichtbar, werfen aber Schatten und Licht) mit Pässen Studio-Licht,
  je Lüfter eine Lichtgruppe (entrauscht), Tiefe, Normale, Objekt-Index;
- `xi:<gruppe>` freigestellt (Licht ohne Nachbarn);
- `xinfo`: Kamera, Versatz, Montagepunkte, Nachbarn, Kabelkurven.

`pack_x.py` packt alles in Atlanten. Im Browser wird jede Ebene mit der Blender-Projektion verschoben und nach ihrer Tiefe skaliert,
pro Pixel nach Tiefe sortiert (korrekte Verdeckung in jeder Stellung) und gemischt: nah an den Nachbarn gilt das Verbund-Licht,
mit wachsendem Abstand das freigestellte Licht; Lüfterlicht auf fremden Bauteilen nimmt mit dem Abstand ab.
**Grenzen:** Die Kamera ist fest (keine Drehung). Die Perspektive jeder Ebene wird über ihren Schwerpunkt angenähert;
Schatten zwischen weit auseinandergezogenen Bauteilen werden nicht neu berechnet, sondern laufen zum freigestellten Licht aus.

## Prüfstand
- Automatisiert: Projektion gegen Blender (≤ 0,5 px), Montagekette, Kabelenden, Demontage-Reihenfolge (Vitest);
  Bedienung (Grad, Darstellungen, Einzelausbau, Ablauf) im Browser (Playwright).
- Nicht auf echter Hardware geprüft; die Lüfterfarben stammen aus der Simulation der Testumgebung.
