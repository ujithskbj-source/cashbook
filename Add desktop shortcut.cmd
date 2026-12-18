@echo off
rem Creates or updates the "Cashbook" shortcut on your desktop, with the Cashbook icon.
rem Safe to run again: it only touches the Cashbook shortcut. Your data is not affected.
set "CB=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$d = $env:CB.TrimEnd('\');" ^
  "if (-not (Test-Path (Join-Path $d 'index.html'))) { Write-Host 'index.html not found next to this file.'; exit 1 }" ^
  "$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Cashbook.lnk';" ^
  "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut($lnk);" ^
  "$s.TargetPath = Join-Path $d 'index.html'; $s.WorkingDirectory = $d;" ^
  "if (Test-Path (Join-Path $d 'cashbook.ico')) { $s.IconLocation = (Join-Path $d 'cashbook.ico') + ',0' };" ^
  "$s.Description = 'Cashbook - personal cash and finance manager'; $s.Save();" ^
  "try { & ie4uinit.exe -show } catch {};" ^
  "Write-Host 'Done: the Cashbook shortcut is on your desktop.'"
echo.
pause
