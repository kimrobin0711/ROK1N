# Drittanbieter-Komponenten

RØK1N verwendet folgende Komponenten unverändert als Bibliotheken.

| Komponente | Version | Lizenz | Quelle |
|---|---|---|---|
| LibreHardwareMonitorLib | 0.9.6 | MPL-2.0 | https://github.com/LibreHardwareMonitor/LibreHardwareMonitor |
| DiskInfoToolkit, RAMSPDToolkit-NDD, BlackSharp.Core (Abhängigkeiten von LHM) | 1.1.2 / 1.4.2 / 1.0.7 | MPL-2.0 | über NuGet |
| HidSharp | 2.6.4 | Apache-2.0 | https://www.zer7.com/software/hidsharp |
| Microsoft.Web.WebView2 SDK | 1.0.4370.26 | Microsoft-Softwarelizenz (weiterverteilbar) | NuGet |
| Microsoft.Data.Sqlite, System.Management, System.Diagnostics.PerformanceCounter, System.Security.Cryptography.ProtectedData | 10.x | MIT | https://github.com/dotnet |
| SQLitePCLRaw / SQLite | 2.1.14 | Apache-2.0 / Public Domain | NuGet |
| React, React DOM | 19 | MIT | https://react.dev |
| qrcode-generator | 2.0.4 | MIT | npm |
| Chakra Petch, Saira Semi Condensed (via Fontsource) | 5.x | SIL Open Font License 1.1 | https://fonts.google.com |
| Intel PresentMon (mitgeliefert in `tools`, Lizenz in `tools/PresentMon-LICENSE.txt`) | 2.6.1 | MIT | https://github.com/GameTechDev/PresentMon |

Nicht mitgeliefert, aber optional nutzbar: **PawnIO**-Treiber (https://pawnio.eu) für CPU-Temperaturen, Mainboard-Sensoren und Spannungen über LibreHardwareMonitor. Er ersetzt den als unsicher eingestuften WinRing0-Treiber. Das Setup lädt auf Wunsch das offizielle Installationsprogramm von GitHub (namazso/PawnIO.Setup) und startet es mit Zustimmung des Nutzers (UAC); RØK1N selbst enthält den Treiber nicht.

Nicht mitgeliefert, aber optional nutzbar: **OpenRGB** (https://openrgb.org, GPL-2.0) für AMBIENT STUDIO. Das Setup lädt auf Wunsch das offizielle Installationspaket (Version 1.1, codeberg.org/OpenRGB) und installiert es still mit Zustimmung des Nutzers (UAC). RØK1N enthält keinen OpenRGB-Code; es spricht nur über das dokumentierte SDK-Netzwerkprotokoll (127.0.0.1) mit OpenRGB und startet das installierte Programm bei Bedarf mit `--server --server-host 127.0.0.1 --startminimized`.

Die Quelltexte der MPL-2.0-Komponenten sind unter den angegebenen Adressen verfügbar. RØK1N verändert diese Dateien nicht.

## NAudio.Wasapi (MIT)
Copyright (c) Mark Heath. Verwendet für den Audio Reactor (WASAPI-Loopback und optional Mikrofon). https://github.com/naudio/NAudio – Lizenz: MIT.
