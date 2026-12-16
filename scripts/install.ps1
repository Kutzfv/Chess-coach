# Chess Coach installer for Windows.
#
# What it does, in order:
#   1. Makes sure Node.js (22.13 or newer) is installed. Installs it if not.
#   2. Copies the app to  %LOCALAPPDATA%\ChessCoach  (re-running this updates the app and keeps your games).
#   3. Downloads the app's parts (npm install), including the Stockfish engine.
#   4. Suggests Full / Standard / Lite for your PC. You pick, or just press Enter.
#   5. For Full and Standard: installs Ollama and downloads the Qwen model.
#   6. Adds a Chess Coach icon to your Desktop and Start menu.
#
# It never asks for a Chess.com password and sends nothing about you anywhere.
# Everything it downloads comes from the program makers' own sites (nodejs.org, ollama.com)
# or from Windows' own package tool (winget).
#
# Options (all optional):  -Mode auto|full|standard|lite   -Yes (no questions)   -NoShortcuts   -NoLaunch
param(
  [ValidateSet('auto', 'full', 'standard', 'lite')][string]$Mode = 'auto',
  [switch]$Yes,
  [switch]$NoShortcuts,
  [switch]$NoLaunch,
  [string]$InstallDir = ''
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # makes downloads much faster in Windows PowerShell
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }
$env:NODE_NO_WARNINGS = '1'

$Source = Split-Path -Parent $PSScriptRoot
if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA 'ChessCoach' }
$MinNode = 22013   # 22.13

function Say($t) { Write-Host "  $t" }
function Step($t) { Write-Host ''; Write-Host "  == $t" -ForegroundColor Cyan }
function Good($t) { Write-Host "  [ok] $t" -ForegroundColor Green }
function Warn($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow }
function Stop-Install($what, $fix) {
  $m = "$what`n`n      What to try: $fix"
  throw $m
}

function Update-SessionPath {
  # A program installed a moment ago is not on this window's PATH yet. Re-read it from Windows.
  $m = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $u = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = (($m, $u) | Where-Object { $_ }) -join ';'
}

function Get-NodeScore {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) { return 0 }
  $v = (& node -p "process.versions.node" 2>$null)
  if (-not $v) { return 0 }
  $p = $v.Trim().Split('.')
  return ([int]$p[0]) * 1000 + [int]$p[1]
}

function Get-File($url, $dest) {
  for ($i = 1; $i -le 3; $i++) {
    try { Invoke-WebRequest -Uri $url -OutFile $dest -UseBasicParsing; return }
    catch {
      if ($i -eq 3) { Stop-Install "Could not download $url ($($_.Exception.Message))." 'Check your internet connection, then run the installer again.' }
      Start-Sleep -Seconds (2 * $i)
    }
  }
}

function Install-Node {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Say 'Installing Node.js with Windows'' own installer tool (winget). Windows may ask your permission.'
    & winget install -e --id OpenJS.NodeJS.LTS --silent --accept-source-agreements --accept-package-agreements | Out-Host
    Update-SessionPath
    if ((Get-NodeScore) -ge $MinNode) { return }
    Warn 'winget did not finish the job. Trying the direct download instead.'
  }
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $base = 'https://nodejs.org/dist/latest-v22.x'
  $tmp = Join-Path $env:TEMP 'chesscoach-setup'
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  $sums = Join-Path $tmp 'SHASUMS256.txt'
  Get-File "$base/SHASUMS256.txt" $sums
  $line = Get-Content $sums | Where-Object { $_ -match "node-v22\.\d+\.\d+-$arch\.msi$" } | Select-Object -First 1
  if (-not $line) { Stop-Install 'Could not find the Node.js installer on nodejs.org.' 'Install the LTS version from https://nodejs.org by hand, then run this installer again.' }
  $parts = $line -split '\s+'
  $want = $parts[0].ToLower(); $name = $parts[-1]
  $msi = Join-Path $tmp $name
  Say "Downloading $name ..."
  Get-File "$base/$name" $msi
  if ((Get-FileHash $msi -Algorithm SHA256).Hash.ToLower() -ne $want) {
    Remove-Item $msi -Force
    Stop-Install 'The Node.js download was damaged (its fingerprint did not match).' 'Run the installer again.'
  }
  Say 'Installing Node.js. Windows will ask for permission: choose Yes.'
  $p = Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /passive /norestart" -Verb RunAs -Wait -PassThru
  if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) { Stop-Install "The Node.js installer stopped (code $($p.ExitCode))." 'Install the LTS version from https://nodejs.org by hand, then run this installer again.' }
  Update-SessionPath
}

function Copy-App {
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  if ((Resolve-Path $Source).Path.TrimEnd('\') -eq (Resolve-Path $InstallDir).Path.TrimEnd('\')) { Say 'Already running from the install folder. Nothing to copy.'; return }
  # Copy the app, never your personal folders. Nothing already in the destination is ever deleted.
  $skip = @('node_modules', '.git', 'data', 'games', 'backups', 'exports', 'demo-data', 'tmp') | ForEach-Object { Join-Path $Source $_ }
  $roboArgs = @($Source, $InstallDir, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/XD') + $skip + @('/XF', '*.db', '*.db-journal', '*.pgn', '*.log')
  & robocopy @roboArgs | Out-Null
  if ($LASTEXITCODE -ge 8) { Stop-Install "Copying the app failed (robocopy code $LASTEXITCODE)." "Make sure there is free space on drive $($InstallDir.Substring(0,1)): and run the installer again." }
  $global:LASTEXITCODE = 0

  # Files from an internet ZIP carry a "downloaded from the internet" mark that makes Windows
  # show a security warning each time START-CHESS-COACH.bat is opened. Clear it on our copy.
  if ($env:OS -eq 'Windows_NT') { Get-ChildItem $InstallDir -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue }

  # If you already ran START-CHESS-COACH.bat from the downloaded folder, bring that history along
  # (once, and only if the installed app has none yet). The originals are left where they are.
  $oldDb = Join-Path $Source 'data\coach.db'
  if ((Test-Path $oldDb) -and -not (Test-Path (Join-Path $InstallDir 'data\coach.db'))) {
    foreach ($d in @('data', 'games', 'backups')) {
      $from = Join-Path $Source $d
      if (Test-Path $from) { New-Item -ItemType Directory -Force -Path (Join-Path $InstallDir $d) | Out-Null; Copy-Item (Join-Path $from '*') (Join-Path $InstallDir $d) -Recurse -Force }
    }
    Say 'Brought over the games and notes from your earlier run.'
  }
}

function Find-Ollama {
  $c = Get-Command ollama -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  foreach ($p in @((Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'), (Join-Path $env:ProgramFiles 'Ollama\ollama.exe'))) { if (Test-Path $p) { return $p } }
  return $null
}

function Install-Ollama {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Say 'Installing Ollama with winget (it runs the AI on your own PC).'
    & winget install -e --id Ollama.Ollama --silent --accept-source-agreements --accept-package-agreements | Out-Host
    Update-SessionPath
    if (Find-Ollama) { return }
    Warn 'winget did not finish the job. Trying the direct download instead.'
  }
  $tmp = Join-Path $env:TEMP 'chesscoach-setup'
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  $exe = Join-Path $tmp 'OllamaSetup.exe'
  Say 'Downloading the Ollama installer from ollama.com (about 700 MB or less) ...'
  Get-File 'https://ollama.com/download/OllamaSetup.exe' $exe
  $sig = Get-AuthenticodeSignature $exe
  if ($sig.Status -ne 'Valid') { Remove-Item $exe -Force; Stop-Install "The Ollama download is not properly signed (status: $($sig.Status))." 'Run the installer again, or install Ollama yourself from https://ollama.com/download and then run this installer again.' }
  Say 'Installing Ollama ...'
  $p = Start-Process $exe -ArgumentList '/SILENT', '/NORESTART' -Wait -PassThru
  if ($p.ExitCode -ne 0) { Stop-Install "The Ollama installer stopped (code $($p.ExitCode))." 'Install Ollama yourself from https://ollama.com/download, then run this installer again.' }
  Update-SessionPath
}

function Test-OllamaUp {
  try { Invoke-WebRequest -Uri 'http://127.0.0.1:11434/api/version' -UseBasicParsing -TimeoutSec 3 | Out-Null; return $true } catch { return $false }
}

function Start-OllamaServer($exe) {
  if (Test-OllamaUp) { return }
  Say 'Starting Ollama ...'
  Start-Process -FilePath $exe -ArgumentList 'serve' -WindowStyle Hidden
  for ($i = 0; $i -lt 30; $i++) { Start-Sleep -Seconds 1; if (Test-OllamaUp) { return } }
  Stop-Install 'Ollama is installed but did not start.' 'Open Ollama from the Start menu (a llama icon appears near your clock), then run this installer again.'
}

function Test-ModelPresent($model) {
  try {
    $r = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 5
    return [bool]($r.models | Where-Object { $_.name -eq $model -or $_.name -eq "$model`:latest" })
  } catch { return $false }
}

function Install-Model($exe, $model, $size) {
  if (Test-ModelPresent $model) { Good "The Qwen model $model is already downloaded."; return $true }
  Say "Downloading the Qwen model $model ($size). This is the long step. You can leave it running."
  for ($i = 1; $i -le 3; $i++) {
    & $exe pull $model | Out-Host   # Out-Host keeps the progress text out of this function's return value
    if ($LASTEXITCODE -eq 0 -and (Test-ModelPresent $model)) { return $true }
    if ($i -lt 3) { Warn "The download stopped. Trying again (it carries on where it left off) ..."; Start-Sleep -Seconds 3 }
  }
  return $false
}

function Read-Choice($default) {
  $answer = Read-Host '  Type 1, 2 or 3 and press Enter (or just press Enter)'
  if (-not $answer) { return $default }
  switch ($answer.Trim()) { '1' { return 'full' } '2' { return 'standard' } '3' { return 'lite' } default { return $default } }
}

function New-Shortcut($path, $target, $workDir, $icon) {
  $sh = New-Object -ComObject WScript.Shell
  $s = $sh.CreateShortcut($path)
  $s.TargetPath = $target
  $s.WorkingDirectory = $workDir
  $s.Description = 'Chess Coach - your own chess coach'
  if ($icon -and (Test-Path $icon)) { $s.IconLocation = $icon }
  $s.Save()
}

# ----------------------------------------------------------------------------------------------
$failed = $false
try {
  Write-Host ''
  Write-Host '  ================================' -ForegroundColor Green
  Write-Host '    Chess Coach installer'           -ForegroundColor Green
  Write-Host '  ================================' -ForegroundColor Green
  Say "The app will be installed in:  $InstallDir"
  Say 'Your games and notes stay inside that folder, on this PC only.'

  if ($Source -match '\\Temp\\Temp\d') {
    Stop-Install 'This folder is still inside the ZIP file.' 'Right-click the downloaded ZIP, choose "Extract All...", then run INSTALL-CHESS-COACH.bat from the new folder.'
  }
  if (-not (Test-Path (Join-Path $Source 'server\index.js'))) {
    Stop-Install 'The installer cannot see the Chess Coach files next to it.' 'Keep INSTALL-CHESS-COACH.bat inside the full Chess Coach folder and run it from there.'
  }

  Step '1 of 5   Node.js'
  if ((Get-NodeScore) -ge $MinNode) { Good ("Node.js " + (& node -v) + " is already installed.") }
  else { Install-Node; if ((Get-NodeScore) -lt $MinNode) { Stop-Install 'Node.js is still missing.' 'Close this window and run the installer again (Windows sometimes needs a fresh window to see a new program), or install the LTS version from https://nodejs.org.' }; Good ("Node.js " + (& node -v) + " is ready.") }

  Step '2 of 5   Copying the app'
  Copy-App
  Good "Chess Coach files are in $InstallDir"
  Set-Location $InstallDir

  Step '3 of 5   Downloading the app''s parts (including the Stockfish engine)'
  & npm install --no-audit --no-fund --omit=dev
  if ($LASTEXITCODE -ne 0) { Stop-Install 'npm could not download the app''s parts.' 'Check your internet connection, make sure a firewall or antivirus is not blocking "npm", then run the installer again.' }
  Good 'Parts downloaded.'

  Step '4 of 5   Picking how hard your PC should work'
  $recJson = & node scripts/install-helper.js recommend
  if ($LASTEXITCODE -ne 0 -or -not $recJson) { Stop-Install 'The app''s parts did not install correctly (the helper could not start).' 'Run the installer again. If it keeps failing, see "Fixing common problems" in README.md.' }
  $rec = $recJson | ConvertFrom-Json
  $byKey = @{}; foreach ($m in $rec.modes) { $byKey[$m.key] = $m }
  Say "Your PC: $($rec.hardware.cores) cores, $($rec.hardware.ramGb) GB memory."
  Say $rec.why
  $chosen = $rec.recommended
  if ($Mode -ne 'auto') { $chosen = $Mode }
  elseif (-not $Yes) {
    Write-Host ''
    $i = 0
    foreach ($k in @('full', 'standard', 'lite')) {
      $i++; $m = $byKey[$k]
      $tag = if ($k -eq $rec.recommended) { '  <- suggested for your PC' } else { '' }
      $dl = if ($m.ai) { "downloads Qwen, $($m.modelSize)" } else { 'no AI chat, nothing extra to download' }
      Say "$i) $($m.label): $dl$tag"
    }
    Write-Host ''
    $chosen = Read-Choice $rec.recommended
  }
  $pick = $byKey[$chosen]
  Good "Mode: $($pick.label)"

  # Free space: the app needs about 0.7 GB, plus the model.
  $needGb = 0.7 + $pick.sizeGb
  $drive = Get-PSDrive -Name $InstallDir.Substring(0, 1) -ErrorAction SilentlyContinue
  if ($drive -and ($drive.Free / 1GB) -lt $needGb) { Warn ("Only {0:N1} GB free on drive {1}: and about {2:N1} GB is needed. Free some space if the download fails." -f ($drive.Free / 1GB), $InstallDir.Substring(0, 1), $needGb) }

  $aiNote = $null
  if ($pick.ai) {
    Step '5 of 5   Ollama and the Qwen AI model'
    $ollama = Find-Ollama
    if ($ollama) { Good 'Ollama is already installed.' } else { Install-Ollama; $ollama = Find-Ollama }
    if (-not $ollama) { $aiNote = 'Ollama could not be installed. Install it from https://ollama.com/download, then open Chess Coach > Ask Coach and press the download button.' }
    else {
      Start-OllamaServer $ollama
      if (Install-Model $ollama $pick.model $pick.modelSize) { Good "Qwen ($($pick.model)) is ready." }
      else { $aiNote = "The Qwen download did not finish. Everything else works. Later, open Chess Coach > Ask Coach and press the download button, and it will carry on." }
    }
  } else {
    Step '5 of 5   AI model'
    Say 'Lite mode needs no AI, so there is nothing to download. You can switch modes any time in Settings.'
  }

  & node scripts/install-helper.js set-mode $chosen | Out-Null
  if ($LASTEXITCODE -ne 0) { Warn 'Could not save your mode choice. You can pick it on the first screen of the app.' }

  if (-not $NoShortcuts) {
    Step 'Adding shortcuts'
    $ico = Join-Path $InstallDir 'chess-coach.ico'
    & node scripts/install-helper.js make-icon $ico | Out-Null
    $target = Join-Path $InstallDir 'START-CHESS-COACH.bat'
    $desktop = [Environment]::GetFolderPath('Desktop')
    $startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
    New-Shortcut (Join-Path $desktop 'Chess Coach.lnk') $target $InstallDir $ico
    New-Shortcut (Join-Path $startMenu 'Chess Coach.lnk') $target $InstallDir $ico
    Good 'Added "Chess Coach" to your Desktop and Start menu.'
  }

  Write-Host ''
  Write-Host '  ================================' -ForegroundColor Green
  Write-Host '    Chess Coach is installed!'       -ForegroundColor Green
  Write-Host '  ================================' -ForegroundColor Green
  if ($aiNote) { Write-Host ''; Warn $aiNote }
  Write-Host ''
  Say 'To open it later: double-click "Chess Coach" on your Desktop.'
  Say 'A black window opens with it. Leave that window open while you play; close it to stop the app.'
  Say 'To remove it: run  UNINSTALL-CHESS-COACH.bat  from the folder you downloaded.'
  Write-Host ''
  if (-not $NoLaunch) {
    $go = 'y'
    if (-not $Yes) { $go = Read-Host '  Open Chess Coach now? (Y/n)' }
    if (-not $go -or $go -match '^[yY]') { Start-Process -FilePath (Join-Path $InstallDir 'START-CHESS-COACH.bat') -WorkingDirectory $InstallDir }
  }
}
catch {
  $failed = $true
  Write-Host ''
  Write-Host '  [!] The install did not finish.' -ForegroundColor Red
  Write-Host "      $($_.Exception.Message)" -ForegroundColor Red
  Write-Host ''
  Say 'Nothing is broken: you can run INSTALL-CHESS-COACH.bat again and it will carry on.'
}
if (-not $Yes) { Write-Host ''; Read-Host '  Press Enter to close this window' | Out-Null }
if ($failed) { exit 1 }
