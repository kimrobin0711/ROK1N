# RØK1N 1.45 – Photorealism & Material Fidelity

## Vermessung aus den Fotos
Kameraposition, Drehung und Brennweite von drei Fotos (Innenraum, zweimal Schreibtisch) wurden gemeinsam mit der Geometrie gelöst. Restfehler 1–3 Pixel bei 1500 Pixeln Breite, Brennweite ca. 27 mm. Probe: RAM 136 mm gemessen (133 mm real), Mauspad 93 × 40 cm, Tastatur 43 cm.
- Gehäuse 488 mm hoch inkl. Füße; hinterer Lüfter 36 mm tiefer und zur Glasseite versetzt; Radiatorlüfter 41 mm weiter hinten; Seitenlüfter direkt aneinander.
- Leuchtrahmen „GEFORCE RTX“ 97 × 18,5 mm, Schriftzug 75 mm breit.
- Tisch 160 × 72 cm (frühere Angabe 180 cm passt nicht zu den Fotos), Monitor 1800R, Unterkante 15,5 cm.
## Modell
- Mainboard: Kühlkörper, 20 Kondensatoren, Spulen, MOSFETs mit Beinen und Lötstellen, Header mit Stiften, rund 600 SMD-Teile, Durchkontaktierungen, 24-Pin mit Kontakten. Hauptteile nach Foto vermessen, Kleinstteile angenähert.
- Infinity-Fenster: Dolchform mit gefüllten Spitzen, neun gestaffelte Konturen; auch am hinteren Lüfter (auf den Schreibtischfotos sichtbar).
- Pumpe mit breitem Metallring und kupferfarbenen Schrauben, Schläuche mit natürlichem Verlauf, gekämmtes Grafikkartenkabel mit Führungen.
- Rückwand mit Sicke und Kabelschlitzen, Wabenboden, schwarzer Druckrand der Frontscheibe, echte Sechsecklochung.
## Licht
- Echtzeit-3D: Licht jedes Lüfters auf seine Umgebung mit Schatten und Rückstrahlung vorberechnet (je Vertex) und mit der aktuellen LED-Farbe gewichtet. Am Schreibtisch dasselbe für Raumlicht und LED-Leisten.
- Glas: Lüfterscheiben spiegeln sich scharf, Stärke nach Fresnel. Infinity-Konturen mit Parallaxe. Bewegungsunschärfe der Blätter nach Drehzahl.
- Belichtung: Je mehr LED-Licht, desto weiter tritt das Raumlicht zurück.
- Foto-Ansichten: Lüfterlicht als Flächenlichter, helles Raumlicht und Strukturputz am Schreibtisch.
## Prüfstatus
- WebGPU-Pfad (gleicher Shader-Code wie auf der RTX) mit Software-Adapter gezeichnet und geprüft; Shader ohne Fehler. Hardwarebeschleunigt auf der RTX 4070 SUPER: ausstehend.
- Vergleichsbilder: docs/qa/QA-1.45.jpg (gleiche Kamera und Brennweite, Farben und Raumlicht nachgestellt).
