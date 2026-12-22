@echo off
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-PilotsDeck-Ulanzi.ps1"
set "result=%ERRORLEVEL%"
if not "%result%"=="0" echo Installation failed with exit code %result%.
pause
exit /b %result%
