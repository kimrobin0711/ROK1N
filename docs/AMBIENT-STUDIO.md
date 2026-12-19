# AMBIENT STUDIO – Etappe A (1.6.0)

Herstellerübergreifende Lichtsteuerung in RØK1N. **Standardmäßig aus.** Ohne Einschalten berechnet RØK1N nur eine Vorschau.

## Einrichten (echte Geräte)
1. **OpenRGB** installieren (kostenlos, openrgb.org) und starten.
2. In OpenRGB: Reiter **SDK Server** → **Start Server** (Port 6742).
   Unter **Settings** „Start at login“ und „Start Server“ anhaken, damit es nach jedem Windows-Start bereitsteht.
3. In OpenRGB prüfen, ob Tastatur, Mauspad und Mainboard/ARGB erkannt werden (OpenRGB braucht dafür ggf. Adminrechte).
4. Hersteller-Programme (iCUE, NGENUITY, MSI Center/Mystic Light, SignalRGB …) beenden oder deren Beleuchtung ausschalten –
   sonst überschreiben sie die Farben. RØK1N zeigt laufende Programme unter **Diagnose → Konflikte**.
5. RØK1N → **Ambient** → **Geräte**: OpenRGB muss „verbunden“ zeigen. Danach oben rechts **einschalten** und bestätigen.

## Was Etappe A kann
| Bereich | Inhalt |
|---|---|
| Schnittstellen | OpenRGB-SDK (Protokoll 3, nur lokal), Simulation (deutlich gekennzeichnet) |
| Sicherheit | Steuerung nur von Geräten mit Echtzeit-Modus „Direct“; nie SAVEMODE, nie Firmware; Lüfter-/Pumpendrehzahl unberührt; Wiederherstellung des vorherigen Modus beim Ausschalten/Beenden, nach Absturz beim nächsten Verbinden (`data\rgb-restore.json`) |
| Engine | gemeinsame Zeitbasis, 5–60 fps (Standard 30), langsame Controller max. 20 fps, nur geänderte Farben, optional 15 fps beim Spielen |
| Studio | Schreibtisch-Vorschau mit den tatsächlich berechneten Farben, Drag-and-drop, Gerätedetails, LED-Test (ganzes Gerät / einzelne LED) |
| Keyboard Studio | Tasten einzeln/Rechteck/Gruppen (WASD, Pfeile, F-Tasten, Nummernblock …), HEX/RGB/HSV, Pipette, Verlauf, Helligkeit je Auswahl, eigene Farben |
| Ebenen | beliebig viele Ebenen (max. 16), Deckkraft, Blend-Modi, Solo/Mute, Gerätemasken, Duplizieren, Rückgängig/Wiederholen |
| Effekte | Static, Breathing, Spectrum, Rainbow, Gradient, Wave, Color Pulse, Comet, Scanner, Twinkle, Reactor Core, Plasma Flow, Aurora, Deep Space, Matrix Rain, Cyber Grid, Arctic Frost, Golden Pulse, Warp Drive – ohne Stroboskop |
| Telemetry Sync | 21 Messwerte → Farbverlauf oder Balken, frei wählbare Stützpunkte, Glättung; fehlende/veraltete Werte → Ebene durchsichtig |
| Szenen | Gaming Reactor, Thermal Vision, Cyberpunk City, Deep Space, OLED Black, Founder Edition, Stealth, Aurora, Regenbogen; eigene Szenen, Import/Export (JSON) |
| Automation | Spiel erkannt → Szene (danach zurück), Nachtzeit → Szene, Warnungen als sanftes Pulsieren, Boot-Sequenz |
| Diagnose | Provider-Status, Konflikte, technische Gerätedaten, bereinigter Bericht (ohne Seriennummern/Gerätepfade) |

## Samsung Odyssey OLED G9 (G93SD)
Samsung beschreibt CoreSync/Core Lighting+ nur über das Monitormenü. Eine dokumentierte PC-Schnittstelle oder offengelegte DDC/CI-Befehle
wurden nicht gefunden. RØK1N sendet keine Befehle an den Monitor. Empfehlung: im Monitormenü „CoreSync“ einschalten.

## Prüfstand
- **Automatisiert getestet:** OpenRGB-Protokoll gegen einen Test-Server (Auslesen, Direct-Modus, LED-Update, Wiederherstellung, nie SAVEMODE,
  Absturz-Wiederherstellung), Geometrie aus Tastaturmatrix, alle Effekte, Blend-Modi, Telemetrie, Automation; Bedienung im Browser (Simulation).
- **Nicht auf echter Hardware geprüft:** HyperX-Tastatur, Corsair-Mauspad, MSI-ARGB über OpenRGB. Alle echten Geräte erscheinen deshalb als
  „Noch nicht getestet“, bis du sie geprüft hast.
- **Grenzen:** Wird OpenRGB selbst beendet oder ein Gerät abgesteckt, ist die Wiederherstellung nicht garantiert. Ein Hub, der mehrere
  Lüfter spiegelt, lässt sich nicht einzeln steuern.

## Später
- **Etappe B:** Corsair iCUE SDK, Windows Dynamic Lighting, reaktive Tasteneffekte, Lüfter-Licht-Editor, Timeline
- **Etappe C:** Audio Reactor, Screen Sync (5120 × 1440), Handy-Steuerung
