Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma

!define PRODUCT_EXECUTABLE "stroka.exe"
!define UNINST_KEY_NAME "Stroka"
!define WAILS_WIN10_REQUIRED "Для Stroka требуется Windows 10 или новее."
!define WAILS_ARCHITECTURE_NOT_SUPPORTED "Для Stroka требуется Windows x64."
!ifndef WAILS_INSTALL_SCOPE
  !define WAILS_INSTALL_SCOPE "user"
  !define REQUEST_EXECUTION_LEVEL "user"
!endif
!include "wails_tools.nsh"
!include "MUI2.nsh"
!include "WordFunc.nsh"

Name "Stroka ${INFO_PRODUCTVERSION}"
OutFile "${ARG_WAILS_AMD64_BINARY}.setup.exe"
VIProductVersion "${INFO_PRODUCTVERSION}.0"
VIAddVersionKey "CompanyName" "${INFO_COMPANYNAME}"
VIAddVersionKey "FileDescription" "Установка Stroka"
VIAddVersionKey "ProductName" "Stroka"
VIAddVersionKey "ProductVersion" "${INFO_PRODUCTVERSION}"
VIAddVersionKey "FileVersion" "${INFO_PRODUCTVERSION}"
VIAddVersionKey "LegalCopyright" "${INFO_COPYRIGHT}"

Var Intro
!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
!define MUI_WELCOMEPAGE_TEXT "$Intro$\r$\n$\r$\nСохраните изменения и закройте все окна Stroka. Проекты и настройки сохранятся."
!define MUI_FINISHPAGE_RUN "$INSTDIR\stroka.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"

# Путь и ключ постоянны для всех выпусков. Не берём путь удаления
# из аргументов командной строки или редактируемого значения реестра.
!macro Init
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Stroka"
  System::Call 'kernel32::CreateMutexW(p0,i0,w "Local\StrokaSetup")p.r0 ?e'
  Pop $1
  ${If} $0 == 0
  ${OrIf} $1 == 183
    MessageBox MB_ICONSTOP "Установка или удаление Stroka уже выполняется." /SD IDOK
    SetErrorLevel 1618
    Abort
  ${EndIf}
!macroend

Function .onInit
  !insertmacro wails.checkArchitecture
  !insertmacro Init
  StrCpy $Intro "Stroka ${INFO_PRODUCTVERSION} будет установлена для текущего пользователя."
  ReadRegStr $0 HKCU "${UNINST_KEY}" "DisplayVersion"
  ${If} $0 != ""
    ${VersionCompare} "$0" "${INFO_PRODUCTVERSION}" $1
    ${If} $1 == 1
      MessageBox MB_ICONSTOP "Уже установлена более новая версия Stroka $0." /SD IDOK
      SetErrorLevel 1638
      Abort
    ${EndIf}
    StrCpy $Intro "Установлена Stroka $0. Программа будет обновлена до ${INFO_PRODUCTVERSION}."
  ${EndIf}
FunctionEnd

!define WEBVIEW "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Function CheckWebView
  ReadRegStr $0 HKLM "Software\WOW6432Node\${WEBVIEW}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "Software\${WEBVIEW}" "pv"
  ${EndIf}
  ${If} $0 == "0.0.0.0"
    StrCpy $0 ""
  ${EndIf}
FunctionEnd

Section "Stroka"
  Call CheckWebView
  ${If} $0 == ""
    DetailPrint "Установка Microsoft Edge WebView2 Runtime…"
    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    File "tmp\MicrosoftEdgeWebview2Setup.exe"
    ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install' $1
    Call CheckWebView
    ${If} $0 == ""
      MessageBox MB_ICONSTOP "Не удалось установить WebView2 Runtime. Проверьте подключение к интернету или установите компонент Microsoft вручную и повторите установку." /SD IDOK
      SetErrorLevel 1603
      Abort
    ${EndIf}
  ${EndIf}

  # Распаковываем на том же диске. Заменяем старую программу только
  # после полной записи новой, не завершая процессы с открытыми файлами.
  ClearErrors
  SetOutPath "$INSTDIR"
  GetTempFileName $1 "$INSTDIR"
  ${If} ${Errors}
    Abort "Не удалось создать временный файл в каталоге Stroka."
  ${EndIf}
  SetOverwrite try
  File "/oname=$1" "${ARG_WAILS_AMD64_BINARY}"
  ${If} ${Errors}
    Delete "$1"
    Abort "Не удалось распаковать Stroka."
  ${EndIf}
  retry:
    System::Call 'kernel32::MoveFileExW(w r1,w "$INSTDIR\stroka.exe",i 9)i.r0'
    ${If} $0 == 0
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Не удалось заменить stroka.exe. Закройте все окна Stroka и повторите попытку." /SD IDCANCEL IDRETRY retry
      Delete "$1"
      SetErrorLevel 1603
      Abort
    ${EndIf}
  ClearErrors
  !insertmacro wails.writeUninstaller
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  CreateShortcut "$SMPROGRAMS\Stroka.lnk" "$INSTDIR\stroka.exe"
  IfErrors 0 +2
    Abort "Не удалось зарегистрировать Stroka."
SectionEnd

Function un.onInit
  !insertmacro Init
FunctionEnd

Section "Uninstall"
  retry:
    ClearErrors
    Delete "$INSTDIR\stroka.exe"
    ${If} ${Errors}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Закройте все окна Stroka и повторите попытку." /SD IDCANCEL IDRETRY retry
      SetErrorLevel 1603
      Abort
    ${EndIf}
  Delete "$SMPROGRAMS\Stroka.lnk"
  !insertmacro wails.deleteUninstaller
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
