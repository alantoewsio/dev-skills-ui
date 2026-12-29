; The Windows installer, for Inno Setup 6. scripts/installer.mjs compiles it:
; it names the packaged app (Payload), the version and the architecture.
;
; The wizard finds the harnesses, asks its questions and looks for a newer
; release. What it does with the harnesses' plugins and the app's settings is
; in setup/after.ts, which the installed app runs on its own runtime.
;
; The other names defined here are for check/installer.mjs: a test installer
; is an app of its own, with its own folders and its own releases.

#ifndef Payload
  #error Compile this with: npm run installer
#endif
#ifndef TestId
  #define TestId ""
#endif
#ifndef Releases
  #define Releases "https://github.com/alantoewsio/dev-skills-ui/releases"
#endif
#ifndef DefaultDir
  #define DefaultDir "{autopf}\dev-skills UI"
#endif
#ifndef StartFolder
  #define StartFolder "{autoprograms}"
#endif
#ifndef DesktopFolder
  #define DesktopFolder "{autodesktop}"
#endif
; Copies the app from Payload as it installs, in place of packing it.
#ifdef Unpacked
  #define FileFlags "external"
#else
  #define FileFlags ""
#endif

#define Name "dev-skills UI"
#define Exe "dev-skills.exe"
#define Id "dev-skills-ui" + TestId

[Setup]
AppId={#Id}
AppName={#Name}{#TestId}
AppVersion={#Version}
AppPublisher=alantoewsio
AppPublisherURL=https://github.com/alantoewsio/dev-skills-ui
VersionInfoVersion={#Version}
DefaultDirName={#DefaultDir}
DisableDirPage=auto
DisableProgramGroupPage=yes
; For the user alone, so without an administrator's password.
PrivilegesRequired=lowest
#if Arch == "arm64"
ArchitecturesAllowed=arm64
ArchitecturesInstallIn64BitMode=arm64
#else
ArchitecturesAllowed=x64os
ArchitecturesInstallIn64BitMode=x64os
#endif
MinVersion=10.0.17763
; The app is asked to be closed below, where a Skill run may still be working.
CloseApplications=no
UsePreviousTasks=yes
SetupIconFile=..\assets\icon.ico
WizardImageFile=..\assets\wizard.png
WizardImageFileDynamicDark=..\assets\wizard.png
WizardSmallImageFile=..\assets\icon.png
WizardSmallImageFileDynamicDark=..\assets\icon.png
WizardStyle=modern dynamic
UninstallDisplayIcon={app}\{#Exe}
UninstallDisplayName={#Name}{#TestId}
Compression=lzma2
SolidCompression=yes
; Packs in parallel blocks, in a 64-bit process.
LZMAUseSeparateProcess=yes
LZMANumBlockThreads=4
OutputDir={#Output}
OutputBaseFilename=dev-skills-ui-{#Version}-{#Arch}-setup

[Messages]
WizardSelectTasks=Icons
SelectTasksDesc=Where do you want an icon?
SelectTasksLabel2=Choose where to add an icon for [name], then choose Next.
ReadyMemoTasks=Icons:

[Tasks]
Name: "desktop"; Description: "Desktop"
Name: "start"; Description: "Start menu"
; Windows pins only what is in the Start menu, so it is a part of that.
Name: "start\taskbar"; Description: "Taskbar (Windows asks you to confirm when the app first starts)"

[InstallDelete]
; What an older version had and this one may not.
Type: filesandordirs; Name: "{app}\resources"; Check: IsUpdate
Type: files; Name: "{#DesktopFolder}\{#Name}{#TestId}.lnk"; Tasks: not desktop
Type: files; Name: "{#StartFolder}\{#Name}{#TestId}.lnk"; Tasks: not start

[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs {#FileFlags}

[Icons]
Name: "{#DesktopFolder}\{#Name}{#TestId}"; Filename: "{app}\{#Exe}"; AppUserModelID: "alantoewsio.dev-skills-ui{#TestId}"; Tasks: desktop
Name: "{#StartFolder}\{#Name}{#TestId}"; Filename: "{app}\{#Exe}"; AppUserModelID: "alantoewsio.dev-skills-ui{#TestId}"; Tasks: start

[Run]
Filename: "{app}\{#Exe}"; Description: "Start {#Name}"; Flags: postinstall nowait skipifsilent

[Code]
const
  SHORT_WAIT = 4000;
  ERROR_TEXT_MOST = 1000;

var
  HasClaude, HasCodex: Boolean;
  HarnessPage: TInputOptionWizardPage;
  Results: String;
  ProgressForm: TSetupForm;
  ProgressBar: TNewProgressBar;
  IsStopped: Boolean;

function SetVariable(Name, Value: String): Boolean;
  external 'SetEnvironmentVariableW@kernel32.dll stdcall';
function ClearVariable(Name: String; Nothing: Cardinal): Boolean;
  external 'SetEnvironmentVariableW@kernel32.dll stdcall';

{ ---- The harnesses ---- }

function IsFile(Path: String): Boolean;
var
  Found: TFindRec;
begin
  Result := FindFirst(Path, Found);
  if Result then begin
    Result := (Found.Attributes and FILE_ATTRIBUTE_DIRECTORY) = 0;
    FindClose(Found);
  end;
end;

{ Whether the app will find the program, as server/programs.ts looks for it. }
function IsOnPath(Name: String): Boolean;
var
  Left, Folder: String;
  At: Integer;
begin
  Result := False;
  Left := GetEnv('PATH') + ';';
  while (Left <> '') and not Result do begin
    At := Pos(';', Left);
    Folder := Copy(Left, 1, At - 1);
    Delete(Left, 1, At);
    if Folder <> '' then begin
      Folder := AddBackslash(Folder) + Name;
      Result := IsFile(Folder + '.exe') or IsFile(Folder + '.com') or IsFile(Folder + '.cmd');
    end;
  end;
end;

function IsHarness(Name: String): Boolean;
begin
  Result := (Name = 'claude') or (Name = 'codex');
end;

function DefaultHarness: String;
begin
  if HasClaude and HasCodex then begin
    if HarnessPage.SelectedValueIndex = 1 then
      Result := 'codex'
    else
      Result := 'claude';
  end else if HasClaude then
    Result := 'claude'
  else if HasCodex then
    Result := 'codex'
  else
    Result := '';
end;

{ A harness that was used here and has no program the app could start. }
function WithoutProgram(Name, Command, Folder: String): String;
begin
  Result := Name + ': there is no "' + Command + '" command on the PATH';
  if DirExists(ExpandConstant('{%USERPROFILE}\') + Folder) then
    Result := Result + ', though it was used on this computer. The desktop app alone is not enough: install its command-line program too';
end;

{ ---- The version installed ---- }

function InstalledVersion: String;
begin
  if not RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#Id}_is1', 'DisplayVersion', Result) then
    Result := '';
end;

function IsNewer(Version, Than: String): Boolean;
var
  A, B: Int64;
begin
  Result := StrToVersion(Version, A) and StrToVersion(Than, B) and (ComparePackedVersion(A, B) > 0);
end;

function IsUpdate: Boolean;
begin
  Result := FileExists(ExpandConstant('{app}\{#Exe}'));
end;

{ ---- A newer release ---- }

{ latest.ini, which scripts/installer.mjs writes beside the installers, or ''
  when there is no release, no network, or nothing that can be read. }
function ReadLatest: String;
var
  Http: Variant;
begin
  Result := '';
  try
    Http := CreateOleObject('WinHttp.WinHttpRequest.5.1');
    Http.SetTimeouts(SHORT_WAIT, SHORT_WAIT, SHORT_WAIT, SHORT_WAIT);
    Http.Open('GET', '{#Releases}/latest/download/latest.ini', False);
    Http.Send('');
    if Http.Status = 200 then
      Result := Http.ResponseText
    else
      Log(Format('No newer release: the answer was %d.', [Integer(Http.Status)]));
  except
    Log('No newer release: ' + GetExceptionMessage);
  end;
end;

{ Only a plain file name of ours: it becomes a path here. }
function IsInstallerName(Name: String): Boolean;
var
  At: Integer;
begin
  Result := (Pos('dev-skills-ui-', Name) = 1) and (Length(Name) < 100) and (Copy(Name, Length(Name) - 9, 10) = '-setup.exe');
  for At := 1 to Length(Name) do
    if Pos(Lowercase(Name[At]), 'abcdefghijklmnopqrstuvwxyz0123456789.-') = 0 then
      Result := False;
end;

procedure StopDownload(Sender: TObject);
begin
  IsStopped := True;
end;

function OnProgress(const Url, FileName: String; const Progress, ProgressMax: Int64): Boolean;
begin
  if ProgressMax > 0 then
    ProgressBar.Position := (Progress * 1000) div ProgressMax;
  Result := not IsStopped;
end;

procedure ShowProgress(Version: String);
var
  Note: TNewStaticText;
  Stop: TNewButton;
begin
  ProgressForm := CreateCustomForm(ScaleX(380), ScaleY(110), True, True);
  ProgressForm.Caption := '{#Name}';
  Note := TNewStaticText.Create(ProgressForm);
  Note.Parent := ProgressForm;
  Note.SetBounds(ScaleX(16), ScaleY(14), ScaleX(348), ScaleY(18));
  Note.Caption := 'Downloading version ' + Version + '...';
  ProgressBar := TNewProgressBar.Create(ProgressForm);
  ProgressBar.Parent := ProgressForm;
  ProgressBar.SetBounds(ScaleX(16), ScaleY(38), ScaleX(348), ScaleY(18));
  ProgressBar.Max := 1000;
  Stop := TNewButton.Create(ProgressForm);
  Stop.Parent := ProgressForm;
  Stop.SetBounds(ScaleX(284), ScaleY(70), ScaleX(80), ScaleY(26));
  Stop.Caption := 'Cancel';
  Stop.OnClick := @StopDownload;
  ProgressForm.Show;
end;

{ Downloads the newer installer and starts it. The file is kept outside this
  installer's own temporary folder, which goes when it closes, and is checked
  again where it is started from. }
function StartNewer(Version, Name, Hash: String): Boolean;
var
  Folder: String;
  Code: Integer;
begin
  Result := False;
  IsStopped := False;
  ShowProgress(Version);
  try
    try
      DownloadTemporaryFile('{#Releases}/download/v' + Version + '/' + Name, Name, Hash, @OnProgress);
      Folder := ExpandConstant('{%TEMP}\dev-skills-ui-update');
      DelTree(Folder, True, True, True);
      if not ForceDirectories(Folder) or not CopyFile(ExpandConstant('{tmp}\') + Name, Folder + '\' + Name, False) then
        RaiseException('It could not be saved in ' + Folder + '.');
      if CompareText(GetSHA256OfFile(Folder + '\' + Name), Hash) <> 0 then
        RaiseException('It is not the file the release names.');
      if not Exec(Folder + '\' + Name, '', '', SW_SHOWNORMAL, ewNoWait, Code) then
        RaiseException(SysErrorMessage(Code));
      Result := True;
    except
      Log('The newer installer was not started: ' + GetExceptionMessage);
      ProgressForm.Hide;
      if not IsStopped then
        MsgBox('Version ' + Version + ' could not be downloaded and started.' + #13#10#13#10 + Copy(GetExceptionMessage, 1, ERROR_TEXT_MOST) + #13#10#13#10 + 'This installer goes on with version {#Version}.', mbInformation, MB_OK);
    end;
  finally
    ProgressForm.Free;
  end;
end;

{ True when a newer installer has taken over. }
function IsHandedOver: Boolean;
var
  Text, Path, Version, Name, Hash: String;
begin
  Result := False;
  Text := ReadLatest;
  if Text = '' then
    Exit;
  Path := ExpandConstant('{tmp}\latest.ini');
  if not SaveStringToFile(Path, Text, False) then
    Exit;
  Version := GetIniString('release', 'version', '', Path);
  Name := GetIniString('{#Arch}', 'file', '', Path);
  Hash := GetIniString('{#Arch}', 'sha256', '', Path);
  Log('The newest release is ' + Version + '.');
  if not IsNewer(Version, '{#Version}') or not IsInstallerName(Name) or (Length(Hash) <> 64) then
    Exit;
  if MsgBox('Version ' + Version + ' of {#Name} is available. This installer has version {#Version}.' + #13#10#13#10 + 'Download and start the newer installer instead?', mbConfirmation, MB_YESNO) = IDYES then
    Result := StartNewer(Version, Name, Hash);
end;

function InitializeSetup: Boolean;
begin
  Result := True;
  { A silent install has nobody to ask, and installs what it was given. }
  if not WizardSilent then
    Result := not IsHandedOver;
  if Result and IsNewer(InstalledVersion, '{#Version}') then
    Result := SuppressibleMsgBox('Version ' + InstalledVersion + ' of {#Name} is installed, which is newer than this installer''s {#Version}.' + #13#10#13#10 + 'Replace it with the older version?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES;
end;

{ ---- The wizard ---- }

procedure InitializeWizard;
var
  Last: String;
begin
  HasClaude := IsOnPath('claude');
  HasCodex := IsOnPath('codex');
  HarnessPage := CreateInputOptionPage(wpWelcome, 'Default harness', 'Which one should run your skills?',
    'Claude and Codex are both on this computer. Choose the one {#Name} uses unless a project says otherwise. You can change it later in Settings.', True, False);
  HarnessPage.Add('Claude');
  HarnessPage.Add('Codex');
  Last := ExpandConstant('{param:harness|}');
  if not IsHarness(Last) then
    Last := GetPreviousData('Harness', 'claude');
  if Last = 'codex' then
    HarnessPage.SelectedValueIndex := 1
  else
    HarnessPage.SelectedValueIndex := 0;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = HarnessPage.ID) and not (HasClaude and HasCodex);
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  { With no harness now, the last choice stays for the next time. }
  if DefaultHarness <> '' then
    SetPreviousData(PreviousDataKey, 'Harness', DefaultHarness)
  else
    SetPreviousData(PreviousDataKey, 'Harness', GetPreviousData('Harness', ''));
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
var
  Harness: String;
begin
  if InstalledVersion <> '' then
    Result := 'Update:' + NewLine + Space + InstalledVersion + ' to {#Version}' + NewLine + NewLine;
  Harness := DefaultHarness;
  if Harness = 'claude' then
    Harness := 'Claude'
  else if Harness = 'codex' then
    Harness := 'Codex'
  else
    Harness := 'None yet. Everything but Skill runs works without one.';
  Result := Result + MemoDirInfo + NewLine + NewLine + 'Default harness:' + NewLine + Space + Harness + NewLine;
  if not HasClaude then
    Result := Result + Space + WithoutProgram('Claude', 'claude', '.claude') + '.' + NewLine;
  if not HasCodex then
    Result := Result + Space + WithoutProgram('Codex', 'codex', '.codex') + '.' + NewLine;
  if HasClaude or HasCodex then
    Result := Result + NewLine + 'dev-skills plugin:' + NewLine + Space + 'Installed, or updated to the newest version, in each harness found' + NewLine;
  if MemoTasksInfo <> '' then
    Result := Result + NewLine + MemoTasksInfo;
end;

{ ---- Installing ---- }

{ Windows lets nobody write to a program that is running. }
function IsHeld: Boolean;
var
  Exe: TFileStream;
begin
  Result := False;
  if FileExists(ExpandConstant('{app}\{#Exe}')) then
    try
      Exe := TFileStream.Create(ExpandConstant('{app}\{#Exe}'), fmOpenReadWrite or fmShareDenyNone);
      Exe.Free;
    except
      Result := True;
    end;
end;

{ An app that was just closed takes a moment to end its agents. }
function IsRunning: Boolean;
var
  Looks: Integer;
begin
  Looks := 0;
  Result := IsHeld;
  while Result and (Looks < 12) do begin
    Sleep(250);
    Looks := Looks + 1;
    Result := IsHeld;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  while IsRunning and (Result = '') do
    if SuppressibleMsgBox('{#Name} is open. Close its window, or right-click its icon in the tray and choose Exit, then choose Retry.' + #13#10#13#10 + 'Closing it ends a Skill run that is still working; the app asks first.', mbInformation, MB_RETRYCANCEL, IDCANCEL) <> IDRETRY then
      Result := '{#Name} is still open. Close it and install again.';
end;

procedure AfterInstall;
var
  Found, Pin, Path: String;
  Text: AnsiString;
  Code: Integer;
begin
  Found := '';
  if HasClaude then
    Found := 'claude';
  if HasCodex then begin
    if Found <> '' then
      Found := Found + ',';
    Found := Found + 'codex';
  end;
  Pin := 'no';
  if WizardIsTaskSelected('start\taskbar') then
    Pin := 'yes';
  if Found <> '' then
    WizardForm.StatusLabel.Caption := 'Checking the dev-skills plugin. This can take a minute...';
  WizardForm.FilenameLabel.Caption := '';
  Path := ExpandConstant('{tmp}\result.txt');
  SetVariable('ELECTRON_RUN_AS_NODE', '1');
  try
    if not Exec(ExpandConstant('{app}\{#Exe}'),
      AddQuotes(ExpandConstant('{app}\resources\app.asar\server\as-node.ts')) + ' ' + AddQuotes(ExpandConstant('{app}\resources\app.asar\setup\after.ts')) +
      ' --harnesses=' + Found + ' --harness=' + DefaultHarness + ' --pin=' + Pin + ' --result=' + AddQuotes(Path),
      '', SW_HIDE, ewWaitUntilTerminated, Code) then
      Code := -1;
  finally
    { Else the app itself would start as Node.js from the last page. }
    ClearVariable('ELECTRON_RUN_AS_NODE', 0);
  end;
  if (Code = 0) and LoadStringFromFile(Path, Text) then
    Results := UTF8Decode(Copy(Text, 4, Length(Text)))
  else
    Results := Format('The plugin and the settings could not be set up (code %d). Choose the harness in the app''s Settings.', [Code]);
  Log(Results);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
    AfterInstall;
end;

procedure CurPageChanged(CurPageID: Integer);
var
  Bottom: Integer;
begin
  if (CurPageID = wpFinished) and (Results <> '') then begin
    WizardForm.FinishedLabel.Caption := '{#Name} {#Version} is installed.' + #13#10#13#10 + Results;
    WizardForm.FinishedLabel.AdjustHeight;
    Bottom := WizardForm.RunList.Top + WizardForm.RunList.Height;
    WizardForm.RunList.Top := WizardForm.FinishedLabel.Top + WizardForm.FinishedLabel.Height + ScaleY(12);
    WizardForm.RunList.Height := Bottom - WizardForm.RunList.Top;
  end;
end;

{ ---- Uninstalling ---- }

function InitializeUninstall: Boolean;
begin
  Result := True;
  while Result and IsRunning do
    Result := SuppressibleMsgBox('{#Name} is open. Close its window, or right-click its icon in the tray and choose Exit, then choose Retry.', mbInformation, MB_RETRYCANCEL, IDCANCEL) = IDRETRY;
end;
