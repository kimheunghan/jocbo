; 우리의 족보 - 설치 파일(jocbo-setup.exe)을 만듭니다.
; desktop\build.py 로 build\app 을 먼저 만든 뒤 ISCC desktop\jocbo.iss 로 엮습니다.
; 관리자 권한 없이 이 사용자에게만 설치합니다. 족보 데이터는 %LocalAppData%\jocbo 에
; 따로 있어 다시 설치하거나 지워도 남습니다.

#define AppVersion GetEnv("JOCBO_VERSION")
#if AppVersion == ""
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{681C7776-0B61-4FC0-BB1E-478ED4C8CE0F}}
AppName=우리의 족보
AppVersion={#AppVersion}
AppPublisher=kimheunghan
AppPublisherURL=https://github.com/kimheunghan/jocbo
DefaultDirName={localappdata}\Programs\jocbo
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
OutputDir=..\build
OutputBaseFilename=jocbo-setup
SetupIconFile=jocbo.ico
UninstallDisplayIcon={app}\jocbo.ico
UninstallDisplayName=우리의 족보
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"

[Tasks]
Name: "desktopicon"; Description: "바탕화면에 바로가기 만들기"

[InstallDelete]
; 새 판으로 덮을 때 옛 판에만 있던 파일이 남지 않게 합니다.
Type: filesandordirs; Name: "{app}\python"
Type: filesandordirs; Name: "{app}\backend"
Type: filesandordirs; Name: "{app}\frontend"
Type: filesandordirs; Name: "{app}\db"

[Files]
Source: "..\build\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\우리의 족보"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"""; WorkingDir: "{app}"; IconFilename: "{app}\jocbo.ico"
; 이미 이 판을 여는 아이콘이면 다시 쓰지 않습니다. 다시 쓰면 Windows 가 아이콘을 바탕화면
; 맨 위 빈칸으로 옮겨, 업데이트할 때마다 손님이 놓아 둔 자리가 바뀌었습니다(2026-12-11).
Name: "{autodesktop}\우리의 족보"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"""; WorkingDir: "{app}"; IconFilename: "{app}\jocbo.ico"; Tasks: desktopicon; Check: DesktopIconNeedsFix
; 바탕화면에 이미 "우리의 족보" 아이콘이 있으면, 체크하지 않았어도 이 판을 여는 아이콘으로 바꿉니다.
; 깨진 아이콘, 아주 예전 방식(install.bat 의 start.bat), Store 판 아이콘이 모두 이 판으로 맞춰집니다.
Name: "{autodesktop}\우리의 족보"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"""; WorkingDir: "{app}"; IconFilename: "{app}\jocbo.ico"; Check: HadDesktopIcon and DesktopIconNeedsFix

[Run]
Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"""; WorkingDir: "{app}"; Description: "우리의 족보 실행"; Flags: postinstall nowait skipifsilent
; 프로그램 안의 [지금 업데이트]로 창 없이 깔았을 때(/RELAUNCH=1) 다시 켭니다.
Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"""; WorkingDir: "{app}"; Flags: nowait; Check: Relaunch
; 다시 켠 앱 창이 화면에 뜰 때까지(최대 30초) 설치 창을 "다시 여는 중"으로 남겨 둡니다.
; 설치 창이 바로 닫히면 앱 창이 뜰 때까지 5~11초 동안 화면이 비었습니다(2026-12-11).
Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"" --wait-window"; WorkingDir: "{app}"; StatusMsg: "우리의 족보를 다시 여는 중입니다..."; Check: Relaunch

[UninstallDelete]
; 프로그램 폴더만 지웁니다. 족보 데이터(%LocalAppData%\jocbo)는 남습니다.
Type: filesandordirs; Name: "{app}"

[Code]
var
  DesktopIconBefore: Boolean;

function InitializeSetup(): Boolean;
begin
  // 설치를 시작할 때 바탕화면 아이콘이 있었는지 적어 둡니다(설치 중에 새로 만든 것과 가리기 위해).
  DesktopIconBefore := FileExists(ExpandConstant('{autodesktop}\우리의 족보.lnk'));
  Result := True;
end;

function HadDesktopIcon(): Boolean;
begin
  Result := DesktopIconBefore;
end;

// 바탕화면 "우리의 족보" 아이콘이 없거나, 이 판(이 폴더의 launcher.py)을 열지 않으면 True.
function DesktopIconNeedsFix(): Boolean;
var
  Shell, Link: Variant;
  LinkPath, Target, Args: String;
begin
  Result := True;
  LinkPath := ExpandConstant('{autodesktop}\우리의 족보.lnk');
  if not FileExists(LinkPath) then
    Exit;
  try
    Shell := CreateOleObject('WScript.Shell');
    Link := Shell.CreateShortcut(LinkPath);
    Target := Link.TargetPath;
    Args := Link.Arguments;
    Result := not ((CompareText(Target, ExpandConstant('{app}\python\pythonw.exe')) = 0)
      and (Pos(Lowercase(ExpandConstant('{app}\launcher.py')), Lowercase(Args)) > 0));
  except
    Result := True;
  end;
end;

function Relaunch(): Boolean;
begin
  Result := ExpandConstant('{param:RELAUNCH|0}') = '1';
end;

// 프로그램 안의 [지금 업데이트]로 깔 때(/RELAUNCH=1)는 [취소]를 막습니다. 설치 중에 취소하면
// 옛 파일은 이미 지워지고 새 파일은 덜 깔린 채 끝나 프로그램이 열리지 않을 수 있습니다.
procedure CurPageChanged(CurPageID: Integer);
begin
  if Relaunch() then
    WizardForm.CancelButton.Enabled := False;
end;

// 설치 파일판을 지울 때, 바탕화면 "우리의 족보" 아이콘이 이 판이 아니라 Store 판 등 다른 것을 열면
// 남겨 둡니다. 전에는 같은 이름이라 함께 지워져 Store 판을 쓰는 손님의 아이콘이 사라졌습니다(2026-12-13).
var
  DesktopIconKeep: String;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  LinkPath: String;
begin
  LinkPath := ExpandConstant('{autodesktop}\우리의 족보.lnk');
  if CurUninstallStep = usUninstall then
  begin
    DesktopIconKeep := '';
    if FileExists(LinkPath) and DesktopIconNeedsFix() then
    begin
      DesktopIconKeep := AddBackslash(GetTempDir()) + 'jocbo-desktop-icon.lnk';
      if not FileCopy(LinkPath, DesktopIconKeep, False) then
        DesktopIconKeep := '';
    end;
  end
  else if CurUninstallStep = usPostUninstall then
  begin
    if (DesktopIconKeep <> '') and FileExists(DesktopIconKeep) then
    begin
      if not FileExists(LinkPath) then
        FileCopy(DesktopIconKeep, LinkPath, False);
      DeleteFile(DesktopIconKeep);
    end;
  end;
end;

procedure CancelButtonClick(CurPageID: Integer; var Cancel, Confirm: Boolean);
begin
  if Relaunch() then
  begin
    Cancel := False;
    Confirm := False;
  end;
end;
