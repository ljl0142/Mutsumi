!include "WinVer.nsh"

!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${If} ${AtLeastWin8}
      Goto mumi_win7_supported
    ${EndIf}
    ${If} ${IsWin7}
    ${AndIf} ${AtLeastServicePack} 1
      Goto mumi_win7_supported
    ${EndIf}
    MessageBox MB_OK|MB_ICONSTOP "Mumi Win7 需要 64 位 Windows 7 SP1 或更新版本。$\r$\nMumi Win7 requires 64-bit Windows 7 SP1 or later." /SD IDOK
    SetErrorLevel 1633
    Quit
    mumi_win7_supported:
  !endif
!macroend
