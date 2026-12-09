!include "WinVer.nsh"

!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${AtLeastWin10}
      MessageBox MB_OK|MB_ICONSTOP "Mumi 需要 64 位 Windows 10 或更新版本。$\r$\nMumi requires 64-bit Windows 10 or later." /SD IDOK
      SetErrorLevel 1633
      Quit
    ${EndIf}
  !endif
!macroend
