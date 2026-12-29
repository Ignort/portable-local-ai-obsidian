# Portable Local AI + Obsidian (MCP)

[Русский](README.md) | **English**

A fully portable local setup combining `Qwen3-4B-Q4_K_M` on `llama.cpp` (Vulkan with automatic CPU fallback), portable Obsidian, and two local MCP servers (`server-filesystem` and a custom `mcp-docs` server) with zero installation on `C:` and no hardcoded drive letters.

## Features

- **Drive-letter agnostic startup:** `start-all.bat` resolves `BASE_DIR` from `%~dp0`, passes `AI_ROOT` to child processes, and regenerates `mcp.json` on every launch.
- **Automatic Vulkan → CPU fallback:** if GPU initialization fails, the server restarts on CPU (`-ngl 0`, context `8192`).
- **Host-bound incremental backup:**
  - `bind-backup-pc.bat` writes the current PC's `MachineGuid` to a local `backup-host.id` file (gitignored so it never leaks to the repository);
  - `backup-now.bat` runs only on the bound machine: syncs `AI-Workspace` into `%USERPROFILE%\Documents\Obsidian-Backups\latest` (copying only new and changed files with a 2-second FAT32/exFAT timestamp tolerance, skipping `.obsidian\cache`, `_Корзина`, `workspace*.json`, and empty directories), while archiving overwritten and removed files into `history\YYYY-MM-DD_HHmm`.
- **Custom `mcp-docs` MCP server (JSON-RPC over `stdio`):**
  - `read_document` — extracts text from `.pdf` (text layer), `.docx`, and `.xlsx` (sheets formatted as CSV) in chunks up to `24,000` characters (`offset`), with recursive filename lookup (`findByName`, skipping `.obsidian`, `node_modules`, and `_Корзина`) and explicit error reporting for scanned PDFs;
  - `save_note` — saves `.md` notes into Obsidian folders (`События`, `Проекты`, `Заметки`, `Входящие`) with lowercased tags and upcoming date hints embedded in the tool description;
  - `list_events` — reads notes from the `События` folder together with exact resolved dates ("today", "tomorrow", and upcoming weekdays);
  - `get_current_time` — returns local date, time, time zone, `isoDate`/`dateKey` helpers, and a 14-day `upcoming` array;
  - `delete_file` — soft-deletes a single file into `Obsidian/_Корзина` while protecting directories, `.obsidian`, `node_modules`, and `_Корзина`;
  - boundary validation via `path.relative` (`safePath`) and audit logging to `mcp-docs/calls.log`.
- **Vault index generator (`mcp-docs/build-index.js`):** scans `AI-Workspace/Obsidian` and generates `Индекс.md` with `[[wikilinks]]` and short summaries via the local `llama-server` API (falling back to the first meaningful line when offline).
- **Zero-dependency unit tests** built on `node:test` (`mcp-docs/reader.test.js` and `mcp-docs/run-tests.bat`).

## Directory Structure

```text
<ROOT>/
├── .gitignore
├── LICENSE
├── README.md
├── README.en.md
├── start-all.bat
├── bind-backup-pc.bat        # writes the current PC's MachineGuid to backup-host.id
├── backup-now.bat            # incremental AI-Workspace backup with file history
├── backup-host.id            # local PC identifier (gitignored)
├── system-prompt.txt
├── mcp.example.json
├── mcp.json                  # auto-generated on startup
├── mcp-docs/
│   ├── index.js              # JSON-RPC wrapper (stdio)
│   ├── reader.js             # safePath, findByName, sliceChunk, readDoc, saveNote, listEvents, softDelete
│   ├── reader.test.js        # unit tests (node:test)
│   ├── run-tests.bat         # drive-agnostic test runner
│   ├── build-index.js        # Индекс.md generator
│   ├── build-index.bat       # drive-agnostic index runner
│   ├── package.json
│   └── package-lock.json
├── mcp-fs/                   # @modelcontextprotocol/server-filesystem
├── llama/                    # llama.cpp (Windows x64 Vulkan)
├── models/                   # Qwen3-4B-Q4_K_M.gguf
├── node/                     # portable Node.js (Windows x64 zip)
├── obsidian/                 # app/ and data/ (APPDATA redirected here)
└── AI-Workspace/
    └── Obsidian/             # Obsidian vault
```

## Test Bench & Measurements

- **Hardware:** NVIDIA GeForce GTX 980 Ti (6 GB VRAM, Maxwell), 12 GB RAM, 32 GB USB flash drive.
- **Launch flags:** `Qwen3-4B-Q4_K_M.gguf`, `-c 16384 -np 1 -fa on -ctk q8_0 -ctv q8_0 --reasoning-budget 0`.
- **Throughput:** `29–40 tk/s` generation on Vulkan; disabling long reasoning chains (`--reasoning-budget 0`) cuts typical response latency from ~1 minute down to ~15–20 seconds.

## Setup, Backup & Testing

1. Place `llama.cpp` binaries, portable `node`, extracted `Obsidian`, and `models/Qwen3-4B-Q4_K_M.gguf` according to the layout above.
2. Install npm packages inside `mcp-fs` (`@modelcontextprotocol/server-filesystem`) and `mcp-docs` (`pdf-parse`, `mammoth`, `xlsx`).
3. Run `start-all.bat` to launch Obsidian and the local web UI at `http://127.0.0.1:8080`.
4. To enable local backups on your primary machine, run `bind-backup-pc.bat` once (re-run after reinstalling Windows), then run `backup-now.bat` after work.
5. Run `mcp-docs/run-tests.bat` to execute all 11 unit tests (`safePath`, prefix-collision blocking, `sliceChunk`, unsupported extensions, scanned PDFs, `offset` pagination, `.xlsx` parsing, `findByName` skipping `.obsidian`, `saveNote`, `listEvents`, and `softDelete`).

## Known Limitations

- `pdf-parse` reads embedded text layers only; image-only scanned PDFs without OCR fail with an explicit error.
- English tool schemas consume a noticeable share of context and can nudge a small `4B` model into replying in English; this is mitigated by the system prompt and Russian descriptions inside `mcp-docs`.