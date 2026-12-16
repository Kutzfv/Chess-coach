# Removes Chess Coach's shortcuts and (if you say yes) the app folder.
# Your games and notes are only deleted if you type DELETE. Node.js and Ollama are left alone.
param([string]$InstallDir = '')
$ErrorActionPreference = 'Stop'
if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA 'ChessCoach' }

function Say($t) { Write-Host "  $t" }
Write-Host ''
Say 'Chess Coach uninstaller'
Say "App folder: $InstallDir"
Write-Host ''
try {
  foreach ($lnk in @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Chess Coach.lnk'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Chess Coach.lnk'))) {
    if (Test-Path $lnk) { Remove-Item $lnk -Force; Say "Removed shortcut: $lnk" }
  }
  if (-not (Test-Path $InstallDir)) { Say 'The app folder is already gone. Nothing else to do.' }
  else {
    $mine = @('data', 'games', 'backups', 'exports') | Where-Object { Test-Path (Join-Path $InstallDir $_) }
    $ok = Read-Host '  Remove the Chess Coach program files? Close the Chess Coach window first. (y/N)'
    if ($ok -match '^[yY]') {
      Get-ChildItem $InstallDir -Force | Where-Object { $mine -notcontains $_.Name } | Remove-Item -Recurse -Force
      Say 'Program files removed.'
      if ($mine.Count -gt 0) {
        Write-Host ''
        Say "Your own data is still in $InstallDir  ($($mine -join ', '))."
        $d = Read-Host '  Delete your games, database and backups too? This cannot be undone. Type DELETE to confirm, or press Enter to keep them'
        if ($d -ceq 'DELETE') { Remove-Item $InstallDir -Recurse -Force; Say 'Everything removed.' }
        else { Say 'Your data was kept. Reinstalling later will pick it up again.' }
      } else { Remove-Item $InstallDir -Recurse -Force }
    } else { Say 'Nothing removed from the app folder.' }
  }
  Say 'Node.js and Ollama (with the Qwen model) were left installed. Remove them in Windows Settings > Apps if you want.'
} catch {
  Write-Host "  [!] $($_.Exception.Message)" -ForegroundColor Red
}
Write-Host ''
Read-Host '  Press Enter to close this window' | Out-Null
