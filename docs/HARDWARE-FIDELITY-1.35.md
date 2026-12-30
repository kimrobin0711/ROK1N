# RØK1N 1.35 – Hardware-Fidelity-Pass und Live-Pumpendisplay

Ein zentrales Blender-Modell (`tools/photo-render/case.py`) für Fotoansicht, Echtzeit-3D, Thermal, Explosion und Konfigurator.
Grundlage: Rechnung (Komponentenliste), Herstellerdaten und rund 30 Fotos sowie drei Videos des Benutzers.

## Belegte Änderungen (nach Foto bzw. Herstellerdaten)

| Bereich | Änderung | Quelle |
|---|---|---|
| Gehäuse Systemtreff AirForce GT1 | 44,8 × 21,5 × 48,8 cm, Glas ab Unterteil, gelochte Unterzone vorne/seitlich, vier trapezförmige Füße | Herstellerbild, Fotos |
| Oberseite | Mesh-Deckel; von vorne: Power, LED-Taste + 2 Status-LEDs, USB 3.0, Mikro, Kopfhörer, USB 3.0, USB-C; Tasten schwarz | Fotos |
| Rechte Seitenwand | Lochblech vor den zwei Seitenlüftern (113 × 345 mm) | Fotos |
| Rückseite | I/O-Blende (Flash-BIOS-Taste, HDMI, DP, USB schwarz/rot/blau, USB-C, 2,5G-LAN, 2 Antennen, 6 Klinken), 7 + 2 Slotblenden, Netzteil mit Wabengitter, Buchse und Schalter | Fotos |
| Netzteilabdeckung | gelocht, Kabeldurchlass vorne | Fotos |
| Mainboard MSI B650 GAMING PLUS WIFI | 2 × 8-Pin-CPU belegt, Kondensatorreihen „560 / 6,3 V“, Lüfter-/RGB-Header mit Aufdruck, EZ Debug LED, Core/Memory Boost, Modellaufdruck, CMOS-Batterie, Punktraster/Streifen auf den Kühlkörpern, RAM in Slot 2 und 4 | Fotos |
| Grafikkarte Gainward RTX 4070 SUPER Ghost | 269 × 132 × 40 mm, 2 Slots; Leuchtrahmen „GEFORCE RTX“ (fest weiß, nicht steuerbar) bei 52–92 % der Länge; 16-Pin direkt links davon in Backplate-Aussparung, 12 Adern, Gewebeschlauch in den Durchlass; Backplate mit Aufdruck, Etikett, Schrägstegen; 4 Heatpipes längs; HDMI + 3 × DP im oberen Slot | Herstellerdaten, Fotos |
| Wasserkühlung ITS-240C Phaser LCD | Radiator oben vorne bündig, Anschlüsse senkrecht nach unten; Schläuche waagerecht über den RAM und vor dem oberen Seitenlüfter hoch (Biegeradius ≥ 30 mm, keine Durchdringung); Pumpe mit zwei Haltebügeln, Rändelschrauben, schwarzem Anschlussblock | Fotos |
| Explosion | Schläuche und Kabel bleiben an beiden Enden verbunden | – |

Komponenten-IDs, RGB-Zuordnungen und Sensorverknüpfungen sind unverändert.

## Pumpendisplay (Echtzeit-3D und Fotoansicht)

Nachgebaut nach Fotos und Videos des Geräts: Temperatur in der Mitte, außen FANRPM (200–1600, Segmente nur bis zum aktuellen Wert),
innen PUMP SPEED (500–2500), unten zwei feste Bögen.

| Anzeige | Sensor | Verifiziert |
|---|---|---|
| Temperatur | CPU-Temperatur (`cpu.packageTemp`) | Foto 13:37: App 60,9 °C, Gerät 62 °C (Messzeitpunkt leicht versetzt) |
| FANRPM | Mainboard „CPU Fan“ (Radiatorlüfter) | Sensorliste: 1.004–1.272 U/min, Gerät im Leerlauf bis 1000/1200 |
| PUMP SPEED | Mainboard „Pump Fan“ | Sensorliste: 2.591 U/min, Gerät voll bis 2500 |

Fehlt ein Wert, bleiben die Segmente dunkel und die Mitte zeigt „--“. Werte oberhalb von 1600 U/min (außen) sind auf keiner Aufnahme zu sehen
und werden deshalb nicht als zusätzliche Segmente erfunden.

## Prüfstatus

| Punkt | Status |
|---|---|
| QA-Vergleich Modell ↔ Fotos (15 Ansichten) | erstellt, vom Benutzer zu bestätigen |
| Pumpendisplay-Zeichnung, Sensorzuordnung | automatisiert getestet (Vitest), Zuordnung per Foto/Sensorliste geprüft |
| Pumpendisplay auf deinem PC (Echtzeit-3D, WebGPU) | **ausstehend** |
| WebGPU-Leistung auf der RTX 4070 SUPER, parallel zu einem Spiel | **ausstehend** |
| Explosions-Atlas (2,5D), Gesamtansicht Schreibtisch, Showcase-Bilder | noch mit dem Modell 1.34 gerendert; Neu-Rendern über „Modell anpassen“ → Rendern (lokal, Blender) |
