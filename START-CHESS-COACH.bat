@echo off
setlocal enableextensions
cd /d "%~dp0"
title Chess Coach
color 0A
echo.
echo   ================================
echo     Chess Coach
echo   ================================
echo.

rem ---- 1. Is Node.js installed? ----
where node >nul 2>nul
if errorlevel 1 (
  echo   [!] Node.js is not installed yet.
  echo.
  echo       Chess Coach needs Node.js ^(a free program^). To fix this:
  echo         1. Open  https://nodejs.org  and download the "LTS" version.
  echo         2. Run the installer ^(keep clicking Next^).
  echo         3. Double-click this file again.
  echo.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)

rem ---- 2. Is it new enough? (needs 22.13 or newer) ----
for /f %%v in ('node -p "(()=>{const [a,b]=process.versions.node.split('.').map(Number);return a*1000+b})()"') do set NODEV=%%v
if %NODEV% LSS 22013 (
  echo   [!] Your Node.js is too old ^(found version:
  node -v
  echo       ^). Chess Coach needs version 22.13 or newer.
  echo.
  echo       Download the newest "LTS" from https://nodejs.org , install it,
  echo       then double-click this file again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)

rem ---- 3. First-time setup: download the app's parts (needs internet, about 1-3 minutes) ----
if not exist "node_modules\stockfish\package.json" (
  echo   First-time setup: downloading Chess Coach's parts, including the Stockfish engine.
  echo   This can take a few minutes. It only happens once.
  echo.
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo   [!] Setup did not finish. Common reasons:
    echo         - No internet connection. Connect and double-click this file again.
    echo         - A firewall or antivirus blocked it. Try again, or allow "npm".
    echo       If it keeps failing, see "Fixing common problems" in README.md.
    pause
    exit /b 1
  )
  echo.
  echo   Setup complete.
)

rem ---- 4. Start the app and open it in your browser ----
set PORT=8765
echo   Starting Chess Coach...
echo   Your browser will open in a moment. If it does not, open:  http://127.0.0.1:%PORT%
echo   Leave this window open while you use the app. Close it to stop Chess Coach.
echo.
start "" /min cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:%PORT%"
node server\index.js
if errorlevel 1 (
  echo.
  echo   [!] Chess Coach stopped because of a problem. Read the message above.
  echo       If the port is busy, Chess Coach may already be running: open http://127.0.0.1:%PORT%
)
pause
