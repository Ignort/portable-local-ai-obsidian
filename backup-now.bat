@echo off
setlocal
cd /d "%~dp0"
set "BASE_DIR=%~dp0"
if "%BASE_DIR:~-1%"=="\" set "BASE_DIR=%BASE_DIR:~0,-1%"
set "AI_ROOT=%BASE_DIR%\AI-Workspace"

if not exist "%BASE_DIR%\backup-host.id" (
  echo [SKIP] backup-host.id not found.
  pause
  exit /b 0
)

powershell -NoProfile -Command ^
  "$allow=(Get-Content -Raw (Join-Path $env:BASE_DIR 'backup-host.id')).Trim();" ^
  "$cur=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid.Trim();" ^
  "if(-not $allow -or $cur -ne $allow){ Write-Host '[SKIP] This PC is not bound for backup.'; exit 0 }" ^
  "$trash='_'+[char]0x041A+[char]0x043E+[char]0x0440+[char]0x0437+[char]0x0438+[char]0x043D+[char]0x0430;" ^
  "$root=Join-Path $env:USERPROFILE 'Documents\Obsidian-Backups';" ^
  "$lat=Join-Path $root 'latest';" ^
  "$hist=Join-Path $root ('history\' + (Get-Date -Format 'yyyy-MM-dd_HHmm'));" ^
  "New-Item -ItemType Directory -Force -Path $lat | Out-Null;" ^
  "$src=(Resolve-Path $env:AI_ROOT).Path.TrimEnd('\');" ^
  "$latFull=(Resolve-Path $lat).Path.TrimEnd('\');" ^
  "$skipDirs=@('.obsidian\cache', $trash);" ^
  "$skipFiles=@('workspace.json','workspace-mobile.json');" ^
  "$keep=New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase);" ^
  "$copied=0; $saved=0; $removed=0;" ^
  "Get-ChildItem -LiteralPath $src -Recurse -File -Force | ForEach-Object {" ^
  "  $rel=$_.FullName.Substring($src.Length + 1);" ^
  "  if($skipFiles -contains $_.Name){ return }" ^
  "  foreach($d in $skipDirs){ if($rel -eq $d -or $rel.StartsWith($d+'\') -or $rel -like ('*\'+$d+'\*')){ return } }" ^
  "  [void]$keep.Add($rel);" ^
  "  $dst=Join-Path $latFull $rel;" ^
  "  if(-not (Test-Path -LiteralPath $dst)){" ^
  "    New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null;" ^
  "    Copy-Item -LiteralPath $_.FullName -Destination $dst -Force;" ^
  "    $copied++;" ^
  "  } else {" ^
  "    $di=Get-Item -LiteralPath $dst -Force;" ^
  "    if($_.Length -ne $di.Length -or $_.LastWriteTimeUtc -gt $di.LastWriteTimeUtc.AddSeconds(2)){" ^
  "      $old=Join-Path $hist $rel;" ^
  "      New-Item -ItemType Directory -Force -Path (Split-Path $old) | Out-Null;" ^
  "      Copy-Item -LiteralPath $dst -Destination $old -Force;" ^
  "      Copy-Item -LiteralPath $_.FullName -Destination $dst -Force;" ^
  "      $copied++; $saved++;" ^
  "    }" ^
  "  }" ^
  "};" ^
  "Get-ChildItem -LiteralPath $latFull -Recurse -File -Force | ForEach-Object {" ^
  "  $rel=$_.FullName.Substring($latFull.Length + 1);" ^
  "  if(-not $keep.Contains($rel)){" ^
  "    $old=Join-Path $hist $rel;" ^
  "    New-Item -ItemType Directory -Force -Path (Split-Path $old) | Out-Null;" ^
  "    Move-Item -LiteralPath $_.FullName -Destination $old -Force;" ^
  "    $removed++;" ^
  "  }" ^
  "};" ^
  "Get-ChildItem -LiteralPath $latFull -Recurse -Directory -Force | Sort-Object { $_.FullName.Length } -Descending | ForEach-Object {" ^
  "  if(-not (Get-ChildItem -LiteralPath $_.FullName -Force)){ Remove-Item -LiteralPath $_.FullName -Force }" ^
  "};" ^
  "Write-Host ('[OK] Copied: ' + $copied + ' | Removed from latest: ' + $removed + ' | Saved to history: ' + ($saved + $removed))"
pause
