# Qualitätsprüfung 1.29.0 (Phase 6)

## Messung in der Entwicklungsumgebung

**Wichtig:** Gemessen in der Sandbox ohne Grafikkarte. Chrome rendert WebGL dort per SwiftShader auf der CPU. Die Werte zeigen nur **Unterschiede zwischen den Versionen**, nicht die Leistung auf deinem PC (Ryzen 7 7800X3D, RTX 4070 SUPER, Odyssey G9). Für echte Werte gibt es ab 1.29.0 die eingebaute Leistungsmessung (Optionen → Leistungsmessung).

Vergleich 1.25.2 (vor Phase 4/5) → aktueller Stand, je Szenario 10 s, 1920×1080, Demo-Daten:

| Szenario | Bilder/s (Oberfläche) | Hauptthread % | Browser-CPU % (alle Prozesse) | RØK1N-Dienst CPU % |
|---|---|---|---|---|
| Command Center (Leerlauf) | 59 → 57.2 | 52.9 → 58.4 | 116.9 → 135.4 | 0.2 → 0.3 |
| Thermal Vision – Präzise | 37.3 → 35.6 | 85.5 → 86.7 | 137.5 → 134.9 | 0.2 → 0.3 |
| Thermal Vision – Holografisch | – → 36.7 | – → 87 | – → 134.1 | – → 0.4 |
| Ambient Studio – Szenengalerie | 60.1 → 60 | 11.3 → 18 | 23.1 → 31.5 | 9.2 → 7 |
| Showcase – Intro | 2.9 → 1.2 | 100 → 100.1 | 116.2 → 110.4 | 6.4 → 4.8 |
| Showcase – Intro (30 Bilder/s) | – → 1.4 | – → 100 | – → 111 | – → 4.8 |
| Showcase – Holographic Reveal | – → 1 | – → 99.6 | – → 145.5 | – → 4.6 |

Einordnung:
- **Thermal Vision**: Präzise und Holografisch liegen gleichauf mit 1.25.2 (Abweichungen im Rauschen). Das dynamische HUD zeichnet weniger Schilder als die bisherige Vollbeschriftung.
- **Szenengalerie**: Hauptthread etwas höher (≈ +5–7 Prozentpunkte), weil die neuen Cover größer sind. Unkritisch.
- **Showcase**: In der Sandbox in beiden Versionen am Anschlag (1–3 Bilder/s), weil jedes Vollbild per Software gerendert wird – auf einer echten GPU nicht aussagekräftig. Neu: Bildrate „Sparsam (30 Bilder/s)“ für den Dauerbetrieb auf dem G9; sie halbiert auf echter Hardware die Zahl der gezeichneten Bilder bei Kamerafahrten.
- **RØK1N-Dienst**: unverändert niedrig (≈ 0,3 % im Leerlauf, ≈ 5–9 % während Szenenvorschauen berechnet werden).

## Funktionsprüfung
- Automatische Tests: Backend (xUnit), Frontend (Vitest), Browser-Ende-zu-Ende (Playwright) – alle grün.
- Sichtprüfung per Screenshot: Thermal Vision (vier Profile, Fokus, Scan), Showcase (drei Stile, 16:9 und 32:9), Szenengalerie.
- Nicht geprüft: echte Hardware (Sensoren, OpenRGB, LED-Leisten), Vollbild/Wake Lock im WebView2, Bildraten auf RTX und G9.
