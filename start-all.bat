@echo off
setlocal
cd /d "%~dp0"
set "BASE_DIR=%~dp0"
if "%BASE_DIR:~-1%"=="\" set "BASE_DIR=%BASE_DIR:~0,-1%"

set "AI_ROOT=%BASE_DIR%\AI-Workspace"
set "VAULT_DIR=%AI_ROOT%\Obsidian"
set "PATH=%BASE_DIR%\node;%PATH%"
set "npm_config_cache=%BASE_DIR%\npm-cache"

if not exist "%AI_ROOT%" mkdir "%AI_ROOT%"
if not exist "%VAULT_DIR%" mkdir "%VAULT_DIR%"
if not exist "%BASE_DIR%\obsidian\data" mkdir "%BASE_DIR%\obsidian\data"

node -e "const fs=require('fs'),p=require('path'),b=process.env.BASE_DIR;const cfg={mcpServers:{filesystem:{command:p.join(b,'node','node.exe'),args:[p.join(b,'mcp-fs','node_modules','@modelcontextprotocol','server-filesystem','dist','index.js'),process.env.VAULT_DIR],timeout_ms:60000},docs:{command:p.join(b,'node','node.exe'),args:[p.join(b,'mcp-docs','index.js')],timeout_ms:60000}}};fs.writeFileSync(p.join(b,'mcp.json'),JSON.stringify(cfg,null,2)+'\n');"

set "APPDATA=%BASE_DIR%\obsidian\data"
start "" "%BASE_DIR%\obsidian\app\Obsidian.exe"
start "" "http://127.0.0.1:8080"

llama\llama-server.exe -m models\Qwen3-4B-Q4_K_M.gguf -c 16384 -np 1 -fa on -ctk q8_0 -ctv q8_0 -b 1024 -ub 512 --reasoning-budget 0 --chat-template-kwargs "{\"enable_thinking\":false}" -n -1 --context-shift -ngl 99 --jinja --mcp-servers-config mcp.json --host 127.0.0.1 --port 8080
if errorlevel 1 (
  echo [WARN] GPU/Vulkan launch failed, falling back to CPU...
  llama\llama-server.exe -m models\Qwen3-4B-Q4_K_M.gguf -c 8192 -np 1 --reasoning-budget 0 --chat-template-kwargs "{\"enable_thinking\":false}" -n -1 --context-shift -ngl 0 --jinja --mcp-servers-config mcp.json --host 127.0.0.1 --port 8080
)
pause
