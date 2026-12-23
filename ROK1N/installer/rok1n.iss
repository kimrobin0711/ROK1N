; RØK1N // SYSTEM CONTROL – Inno-Setup-Skript (UTF-8 mit BOM, nötig für „Ø“)
; Installation pro Benutzer (keine Adminrechte nötig). Saubere Deinstallation inkl. Autostart-Eintrag;
; Messdaten in %LOCALAPPDATA%\ROK1N bleiben auf Wunsch erhalten.

#ifndef AppVersion
  #define AppVersion "1.22.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\artifacts\ROK1N"
#endif

[Setup]
AppId={{6C1B2F5E-8E4D-4C55-9D1E-4E58A0C1D7A1}
AppName=RØK1N // SYSTEM CONTROL
AppVersion={#AppVersion}
AppPublisher=RØK1N
DefaultDirName={localappdata}\Programs\ROK1N
DefaultGroupName=RØK1N
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\artifacts
OutputBaseFilename=ROK1N-{#AppVersion}-Setup-win-x64
SetupIconFile=..\src\Rok1n.Desktop\rok1n.ico
UninstallDisplayIcon={app}\ROK1N.exe
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
MinVersion=10.0.19041
CloseApplications=yes

[Languages]
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

[Tasks]
Name: "desktopicon"; Description: "Desktop-Verknüpfung erstellen"; Flags: unchecked
Name: "autostart"; Description: "Mit Windows starten (minimiert im Infobereich)"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion; Excludes: "portable.flag"

[Icons]
Name: "{group}\RØK1N"; Filename: "{app}\ROK1N.exe"
Name: "{group}\RØK1N deinstallieren"; Filename: "{uninstallexe}"
Name: "{userdesktop}\RØK1N"; Filename: "{app}\ROK1N.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "ROK1N"; ValueData: """{app}\ROK1N.exe"" --autostart"; Tasks: autostart; Flags: uninsdeletevalue
; Auch einen später in der App aktivierten Autostart beim Deinstallieren entfernen
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "ROK1N"; Flags: uninsdeletevalue dontcreatekey

[Run]
Filename: "{app}\ROK1N.exe"; Description: "RØK1N jetzt starten"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{cmd}"; Parameters: "/c taskkill /im ROK1N.exe /f"; Flags: runhidden; RunOnceId: "KillRok1n"

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
    if MsgBox('Auch Einstellungen und Messhistorie löschen?' + #13#10 + ExpandConstant('{localappdata}\ROK1N'), mbConfirmation, MB_YESNO) = IDYES then
      DelTree(ExpandConstant('{localappdata}\ROK1N'), True, True, True);
end;
