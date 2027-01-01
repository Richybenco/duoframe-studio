; DuoFrame 0.7.7: cerrar la version anterior para que NSIS pueda reemplazar exe/asar bloqueados
!macro customInit
  nsExec::Exec 'taskkill /F /IM "DuoFrame Studio.exe" /T'
  Sleep 900
!macroend
