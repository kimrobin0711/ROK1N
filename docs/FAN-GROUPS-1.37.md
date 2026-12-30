# RØK1N 1.37 – Lüftergruppen

- Mehrere Lüfter an einem Drehzahlsensor (Splitter, Gehäuse-Hub, AIO-Kabelbaum) bilden eine Gruppe. Alle Lüfter der Gruppe drehen in Echtzeit-3D und Foto-Ansicht mit dem gemeinsamen Wert.
- Schilder kennzeichnen gemeinsame Werte („· gemeinsam“); Explosionsansicht und Diagnose-Scan führen je Sensor nur einen Eintrag. Keine scheinbar unabhängigen Einzeldrehzahlen.
- Automatische Annahme: aktive Gehäuseanschlüsse in Reihenfolge auf Seite oben, Seite unten, hinten; fehlen Anschlüsse, hängen die übrigen Plätze am letzten aktiven (z. B. ein SYS_FAN mit Hub → alle drei). Radiatorlüfter am CPU-Lüfteranschluss. Gekennzeichnet als „angenommen“.
- Lüfter anklicken → Übersicht „Lüftergruppen“, „Zuordnung übernehmen“ speichert die Annahme fest, oder je Platz einen anderen Sensor wählen.
- Ein Lüfter mit 0 U/min (z. B. Zero-RPM-Modus) liefert keinen Wert; ist die Annahme dadurch falsch, Sensor je Platz zuordnen.
- Nur Anzeige: keine Lüftersteuerung. Auf echter Hardware: ausstehend.
