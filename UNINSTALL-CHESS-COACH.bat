@echo off
setlocal enableextensions
title Chess Coach uninstaller
color 0A
rem Run from a copy in TEMP so the app folder is not in use and can be deleted.
copy /y "%~dp0scripts\uninstall.ps1" "%TEMP%\chesscoach-uninstall.ps1" >nul
cd /d "%TEMP%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%TEMP%\chesscoach-uninstall.ps1" %*
exit /b %errorlevel%
