@echo off
setlocal
set "DOCS_DIR=%~dp0"
if "%DOCS_DIR:~-1%"=="\" set "DOCS_DIR=%DOCS_DIR:~0,-1%"
for %%I in ("%DOCS_DIR%\..") do set "BASE_DIR=%%~fI"
set "AI_ROOT=%BASE_DIR%\AI-Workspace"
set "VAULT_DIR=%AI_ROOT%\Obsidian"
"%BASE_DIR%\node\node.exe" "%DOCS_DIR%\build-index.js"
pause
