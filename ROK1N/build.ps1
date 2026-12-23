<#
  RØK1N // SYSTEM CONTROL – Build-Skript (Windows, PowerShell 7 oder Windows PowerShell 5.1)

  .\build.ps1                    → Frontend bauen, Tests, Release nach .\artifacts\ROK1N (portable ZIP + optional Installer)
  .\build.ps1 -SkipTests         → ohne Tests
  .\build.ps1 -SkipPresentMon    → PresentMon nicht herunterladen
  Voraussetzungen: .NET 10 SDK, Node.js 22+
#>
param([switch]$SkipTests, [switch]$SkipPresentMon, [string]$Configuration = "Release")
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$out = Join-Path $root "artifacts\publish"
$version = "1.22.0"

Write-Host "== Frontend ==" -ForegroundColor Cyan
Push-Location (Join-Path $root "web")
npm ci
if (-not $SkipTests) { npx vitest run }
npm run build
Pop-Location

if (-not $SkipPresentMon) {
  Write-Host "== PresentMon (MIT) herunterladen ==" -ForegroundColor Cyan
  $tools = Join-Path $root "tools"
  New-Item -ItemType Directory -Force $tools | Out-Null
  if (-not (Test-Path (Join-Path $tools "PresentMon.exe"))) {
    $rel = Invoke-RestMethod "https://api.github.com/repos/GameTechDev/PresentMon/releases/latest" -Headers @{ "User-Agent" = "ROK1N-Build" }
    $asset = $rel.assets | Where-Object { $_.name -match '^PresentMon-[\d\.]+-x64\.exe$' } | Select-Object -First 1
    if ($asset) {
      Invoke-WebRequest $asset.browser_download_url -OutFile (Join-Path $tools "PresentMon.exe")
      Invoke-WebRequest "https://raw.githubusercontent.com/GameTechDev/PresentMon/main/LICENSE.txt" -OutFile (Join-Path $tools "PresentMon-LICENSE.txt")
      Write-Host "PresentMon $($rel.tag_name) übernommen."
    } else { Write-Warning "Kein PresentMon-Konsolen-Release gefunden – FPS-Messung später über Einstellungen → PresentMon-Pfad." }
  }
}

if (-not $SkipTests) {
  Write-Host "== .NET-Tests ==" -ForegroundColor Cyan
  dotnet test (Join-Path $root "tests\Rok1n.Tests") -c $Configuration
}

Write-Host "== Desktop-App veröffentlichen (win-x64, self-contained) ==" -ForegroundColor Cyan
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
dotnet publish (Join-Path $root "src\Rok1n.Desktop") -c $Configuration -r win-x64 --self-contained true -o $out -p:DebugType=None -p:PublishReadyToRun=true
dotnet publish (Join-Path $root "src\Rok1n.Headless") -c $Configuration -f net10.0-windows -r win-x64 --self-contained true -o $out -p:DebugType=None
Copy-Item (Join-Path $root "THIRD-PARTY-NOTICES.md") $out
Copy-Item (Join-Path $root "README.md") $out

Write-Host "== Portables ZIP ==" -ForegroundColor Cyan
# Ordner ohne Versionsnummer: Updates landen immer im selben Programmordner (Firewall-Regel und Autostart bleiben gültig)
$portable = Join-Path $root "artifacts\ROK1N"
if (Test-Path $portable) { Remove-Item $portable -Recurse -Force }
Copy-Item $out $portable -Recurse
New-Item (Join-Path $portable "portable.flag") -ItemType File | Out-Null
Compress-Archive -Path $portable -DestinationPath (Join-Path $root "artifacts\ROK1N-$version-portable-win-x64.zip") -Force

Write-Host "== Setup (ROK1N-Setup.exe) ==" -ForegroundColor Cyan
# Das Setup enthält das portable Paket als payload.zip und installiert es ins Benutzerprofil
$payload = Join-Path $root "artifacts\payload.zip"
Compress-Archive -Path $portable -DestinationPath $payload -Force
$setupOut = Join-Path $root "artifacts\setup"
dotnet publish (Join-Path $root "src\Rok1n.Setup") -c $Configuration -r win-x64 -o $setupOut "-p:PayloadZip=$payload"
Copy-Item (Join-Path $setupOut "ROK1N-Setup.exe") (Join-Path $root "artifacts\ROK1N-$version-Setup.exe") -Force

Write-Host "Fertig: $(Join-Path $root 'artifacts')" -ForegroundColor Green
