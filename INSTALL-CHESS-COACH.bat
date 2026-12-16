@echo off
setlocal enableextensions
cd /d "%~dp0"
title Chess Coach installer
color 0A
echo.
echo %~dp0 | find /i "\Temp\Temp" >nul
if not errorlevel 1 (
  echo   [!] This folder is still inside the ZIP file.
  echo       Right-click the downloaded ZIP, choose "Extract All...", then
  echo       double-click INSTALL-CHESS-COACH.bat in the new folder.
  echo.
  pause
  exit /b 1
)
where powershell >nul 2>nul
if errorlevel 1 (
  echo   [!] Windows PowerShell was not found, so the installer cannot run.
  echo       Use START-CHESS-COACH.bat instead and follow its instructions.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1" %*
exit /b %errorlevel%
