@echo off
setlocal
set "DOCS_DIR=%~dp0"
if "%DOCS_DIR:~-1%"=="\" set "DOCS_DIR=%DOCS_DIR:~0,-1%"
for %%I in ("%DOCS_DIR%\..") do set "BASE_DIR=%%~fI"
"%BASE_DIR%\node\node.exe" --test "%DOCS_DIR%\reader.test.js"
pause
