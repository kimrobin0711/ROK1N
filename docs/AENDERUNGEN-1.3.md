# RØK1N 1.3.1 – Korrekturen

## Grafikkarte: dedizierte Karte vor der Prozessorgrafik

**Befund auf echter Hardware:** Nach einem BIOS-Update (MSI B650 GAMING PLUS WIFI, 7E26v1O5)
war die Grafikeinheit des Ryzen 7 7800X3D aktiv. LibreHardwareMonitor meldet sie vor der
RTX 4070 SUPER. Alle Ansichten zeigen die erste Karte als „die“ GPU. Deshalb stand dort
„AMD Radeon(TM) Graphics“ mit 1 GB, ohne Sensoren und mit der NVIDIA-Treiberversion.

**Korrektur:**
- Neu: `GpuOrdering` erkennt die Prozessorgrafik (AMD „Radeon Graphics“/„Radeon 7x0M“,
  Intel UHD/Iris/„Intel Graphics“, sonst AMD/Intel mit ≤ 2 GB eigenem Speicher) und setzt
  dedizierte Karten immer an den Anfang. Karten, die über NVML gelesen werden, gelten immer
  als dediziert. Die Ids (`gpu0`, `gpu1`) werden nach dem Sortieren neu vergeben.
- `GpuInfo.Integrated` kennzeichnet die Prozessorgrafik.
- Die NVML-Treiberversion bekommen nur noch NVIDIA-Karten. Andere Karten erhalten ihre
  Version aus WMI.
- Tests: `GpuOrderingTests` (Erkennung, Reihenfolge).

**Status:** kompiliert und getestet (xUnit). Auf echter Hardware noch zu prüfen: Die GPU-Kachel
muss wieder „NVIDIA GeForce RTX 4070 SUPER“ mit Temperatur, Takt und PCIe-Anbindung zeigen.

## Build-Skript

`build.ps1` hat die Veröffentlichung nach `artifacts\ROK1N` geschrieben und denselben Ordner
anschließend für das portable Paket gelöscht. Jetzt wird nach `artifacts\publish`
veröffentlicht und erst danach nach `artifacts\ROK1N` kopiert.

# RØK1N 1.3.2 – iPhone: „Rig“

- Neuer Tab **Rig** in der iPhone-Ansicht (ersetzt „Systeme“ in der Leiste; Systeme liegt jetzt unter „Mehr“):
  - **X-RAY**: dieselbe isometrische Gehäuseszene wie Thermal Vision am PC, mit den Modi Hardware/Thermisch/Last,
    Luftstrom (schematisch), Explosionsansicht und Beschriftung. Bauteil antippen → Details. Gefärbt wird nur, was
    gemessen wird.
  - **Hardware-Grafiken**: Grafikkarte (drehende Lüfter nach echter Drehzahl), CPU-Die mit Kernen, RAM-Module und
    NVMe-Laufwerke – dieselben Komponenten wie im Command Center. Karte antippen → Verlauf und Details.
- Thermal Vision: Beschriftungen, für die kein freier Platz bleibt, werden weggelassen statt übereinandergelegt
  (Werte stehen immer in der Liste).
- Querformat: X-RAY links, Hardware-Karten rechts.
- Tests: Playwright „Rig: X-RAY und Hardware-Grafiken, Bauteil antippen“ (iPhone 17 Pro Max).

**Status:** im Browser mit iPhone-Abmessungen getestet (Demo-Daten). Auf einem echten iPhone noch nicht geprüft.
