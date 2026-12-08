@echo off
rem PumpPiping - start the local bridge: serves index.html and sends the plan view to AutoCAD.
rem It also makes AutoCAD open a new drawing (starts AutoCAD first if it is not running).
rem Keep this file pure ASCII: cmd decodes .bat files with the current code page.
rem Options are passed through, e.g.  PumpPiping.bat -Port 9300   or   PumpPiping.bat -NoNewDwg
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-PumpBridge.ps1" %*
if errorlevel 1 pause
