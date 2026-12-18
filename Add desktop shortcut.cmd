@echo off
rem Creates or updates the "Cashbook" shortcut on your desktop, with the Cashbook icon.
rem It opens the online Cashbook (the same books as your phone) in its own app window, using Microsoft Edge.
rem Safe to run again: it only touches the Cashbook shortcut. Your data is not affected.
set "CB=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$d = $env:CB.TrimEnd('\');" ^
  "$edge = @(${env:ProgramFiles(x86)} + '\Microsoft\Edge\Application\msedge.exe', $env:ProgramFiles + '\Microsoft\Edge\Application\msedge.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1;" ^
  "if (-not $edge) { Write-Host 'Microsoft Edge was not found.'; exit 1 }" ^
  "$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Cashbook.lnk';" ^
  "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut($lnk);" ^
  "$s.TargetPath = $edge; $s.Arguments = '--app=https://ujithskbj-source.github.io/cashbook/'; $s.WorkingDirectory = Split-Path $edge;" ^
  "if (Test-Path (Join-Path $d 'cashbook.ico')) { $s.IconLocation = (Join-Path $d 'cashbook.ico') + ',0' };" ^
  "$s.Description = 'Cashbook - personal cash and finance manager'; $s.Save();" ^
  "try { & ie4uinit.exe -show } catch {};" ^
  "Write-Host 'Done: the Cashbook shortcut is on your desktop.'"
echo.
pause
