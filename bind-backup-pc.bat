@echo off
chcp 65001 >nul
setlocal
set "BASE_DIR=%~dp0"
if "%BASE_DIR:~-1%"=="\" set "BASE_DIR=%BASE_DIR:~0,-1%"
powershell -NoProfile -Command "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $g=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid.Trim(); [IO.File]::WriteAllText((Join-Path $env:BASE_DIR 'backup-host.id'), $g, (New-Object Text.UTF8Encoding($false))); Write-Host ('OK, привязан ПК: ' + $g)"
pause