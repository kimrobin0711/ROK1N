# RØK1N 1.3.0 – Phase 2, Etappe 4: Thermal Vision X-RAY und Hardware-Grafiken

## Thermal Vision X-RAY 2.0
- Isometrischer Röntgenblick ins Gehäuse, **aus der erkannten Hardware zusammengesetzt**: Mainboard mit Leiterbahnen, Spannungswandler, CPU, AIO-Pumpe und Radiator (wenn eine Pumpe erkannt wird, sonst Tower-Kühler), RAM-Module, NVMe-Laufwerke, Chipsatz, Grafikkarte mit ihren Lüftern, Netzteil, Gehäuselüfter.
- Drei Ansichten: **Hardware**, **Thermisch** (wissenschaftliche Farbskala), **Last** (CPU/GPU/RAM/Laufwerksaktivität).
- **Nicht gemessene Bauteile bleiben neutral und schraffiert** (Pumpe, Radiator, Netzteil) – es wird keine Temperatur geschätzt. Unbestätigte Sensoren (z. B. „PCIe x1“) werden nicht eingefärbt.
- Lüfter drehen proportional zur echten Drehzahl; Zero-Fan = Stillstand.
- **Luftstrom** schematisch, Tempo nach mittlerer Gehäuselüfter-Drehzahl, ausdrücklich beschriftet „keine Simulation“.
- **Explosionsansicht**, Beschriftungen ein/aus (ohne Überlappung), **Klick auf ein Bauteil** → alle Messwerte, Grenzwerte und Min/Max seit Öffnen.

## Hardware-Grafiken (alle als schematisch gekennzeichnet)
- Grafikkarte: Kühlrippen, Backplate, I/O-Blende, Stromanschluss, PCIe-Kontakte mit Codierkerbe.
- DDR5: je Modul 8 DRAM-Bausteine, PMIC und SPD-Hub mit Temperatur; Chips leuchten nach Belegung; Temperatur erst ab Warnschwelle eingefärbt.
- NVMe: M.2-2280-Modul mit Controller (leuchtet nach Aktivität), NAND und M-Key-Kontakten; Rahmen nach Temperatur.

## Weitere Punkte
- **PCIe-Verbindung:** Leerlauf wird am Energiezustand (Takt/Leistung) erkannt, auch reduzierte Lane-Anzahl zählt. Unter Last reduziert → „Reduziert!“ in Warnfarbe und neue Warnregel „PCIe-Verbindung unter Last reduziert“ (Hinweis). Auslöser war deine Messung: Gen4 x1 bei 80 % Last, 2,9 GHz, 106 W.
- **Firewall:** Beim Einschalten des LAN-Zugriffs legt RØK1N (mit Adminrechten) eine Regel nur für private Netzwerke und nur für diese ROK1N.exe an; beim Ausschalten wird sie entfernt. Ohne Adminrechte erscheint ein Hinweis in den Optionen.
- **Handy:** Instrumente auf der Live-Seite sind antippbar und öffnen dieselbe Detailansicht wie am PC als Vollbild.
- **Paket:** entpackt jetzt in den festen Ordner `ROK1N` (ohne Versionsnummer) – Firewall-Regel und Autostart bleiben bei Updates gültig.

## Tests
65 .NET-, 19 Frontend- und 27 Playwright-Tests bestanden (neu: PCIe-Regel mit deinen echten Werten, PCIe-Zustände, X-RAY-Ansicht).

## Abnahme
1. Thermal: Bauteile mit Sensor farbig, Pumpe/Radiator/Netzteil schraffiert; Klick auf CPU zeigt Details.
2. Lüfter der GPU stehen im Leerlauf (Zero-Fan) und drehen im Spiel.
3. GPU-Kachel im Spiel: bei weiterhin x1 „Reduziert!“ und nach etwa 8 s die Warnung „PCIe-Verbindung unter Last reduziert“.
4. Optionen → Mobile & Netzwerk: LAN aus/ein → Hinweis „Firewall-Regel für private Netzwerke gesetzt“.
5. iPhone: GPU-Instrument antippen → Detailansicht.
