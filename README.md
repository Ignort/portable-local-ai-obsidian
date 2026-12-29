# Portable Local AI + Obsidian (MCP)

**Русский** | [English](README.en.md)

Полностью переносная сборка локальной нейросети `Qwen3-4B-Q4_K_M` на базе `llama.cpp` (Vulkan с автооткатом на CPU), переносного Obsidian и двух локальных MCP-серверов (`server-filesystem` и собственный `mcp-docs`) без установки программ на диск `C:` и без жёсткой привязки к букве диска.

## Возможности

- **Автоопределение пути запуска:** `start-all.bat` вычисляет `BASE_DIR` через `%~dp0`, передаёт `AI_ROOT` в дочерние процессы и пересобирает `mcp.json` при каждом старте.
- **Автооткат Vulkan → CPU:** при ошибке инициализации GPU сервер автоматически перезапускается на CPU (`-ngl 0`, контекст `8192`).
- **Резервное копирование с привязкой к своему ПК:**
  - `bind-backup-pc.bat` сохраняет `MachineGuid` текущего компьютера в локальный `backup-host.id` (добавлен в `.gitignore`, чтобы не попадать в репозиторий);
  - `backup-now.bat` срабатывает только на привязанном ПК: синхронизирует `AI-Workspace` в `%USERPROFILE%\Documents\Obsidian-Backups\latest` (копируя только новые и изменённые файлы с допуском 2 с для FAT32/exFAT, пропуская `.obsidian\cache`, `_Корзина`, `workspace*.json` и пустые папки), а перезаписанные и удалённые файлы сохраняет в `history\YYYY-MM-DD_HHmm`.
- **Собственный MCP-сервер `mcp-docs` (JSON-RPC поверх `stdio`):**
  - `read_document` — чтение `.pdf` (текстовый слой), `.docx` и `.xlsx` (листы в CSV) порциями до `24 000` символов (`offset`), автопоиск по имени в подпапках (`findByName`, с пропуском `.obsidian`, `node_modules` и `_Корзина`) и явная ошибка для сканов PDF;
  - `save_note` — сохранение заметок `.md` в папки `События`, `Проекты`, `Заметки` и `Входящие` с тегами в нижнем регистре и подсказкой ближайших дат в описании инструмента;
  - `list_events` — чтение заметок из папки `События` вместе с точными датами («Сегодня», «Завтра» и ближайшие дни недели);
  - `get_current_time` — локальные дата, время, часовой пояс, шаблоны `isoDate`/`dateKey` и массив `upcoming` на 14 дней вперёд;
  - `delete_file` — мягкое удаление файла в `Obsidian/_Корзина` с защитой папок, `.obsidian`, `node_modules` и `_Корзина`;
  - проверка границ пути через `path.relative` (`safePath`) и журнал вызовов `mcp-docs/calls.log`.
- **Сборка оглавления хранилища (`mcp-docs/build-index.js`):** обходит `AI-Workspace/Obsidian` и формирует `Индекс.md` с `[[ссылками]]` и краткими описаниями через локальный API `llama-server` (с запасным описанием по первой строке текста).
- **Автотесты на встроенном `node:test`** без дополнительных зависимостей (`mcp-docs/reader.test.js` и `mcp-docs/run-tests.bat`).

## Структура каталогов

```text
<ROOT>/
├── .gitignore
├── LICENSE
├── README.md
├── README.en.md
├── start-all.bat
├── bind-backup-pc.bat        # записывает MachineGuid текущего ПК в backup-host.id
├── backup-now.bat            # инкрементальный бэкап AI-Workspace с историей версий
├── backup-host.id            # локальный ID ПК (в .gitignore)
├── system-prompt.txt
├── mcp.example.json
├── mcp.json                  # генерируется автоматически при запуске
├── mcp-docs/
│   ├── index.js              # JSON-RPC обёртка (stdio)
│   ├── reader.js             # safePath, findByName, sliceChunk, readDoc, saveNote, listEvents, softDelete
│   ├── reader.test.js        # модульные тесты (node:test)
│   ├── run-tests.bat         # запуск тестов под любую букву диска
│   ├── build-index.js        # генератор Индекс.md
│   ├── build-index.bat       # запуск сборки индекса под любую букву диска
│   ├── package.json
│   └── package-lock.json
├── mcp-fs/                   # @modelcontextprotocol/server-filesystem
├── llama/                    # llama.cpp (Windows x64 Vulkan)
├── models/                   # Qwen3-4B-Q4_K_M.gguf
├── node/                     # портативный Node.js (Windows x64 zip)
├── obsidian/                 # app/ и data/ (APPDATA перенаправляется сюда)
└── AI-Workspace/
    └── Obsidian/             # хранилище заметок
```

## Тестовый стенд и замеры

- **Железо:** NVIDIA GeForce GTX 980 Ti (6 ГБ VRAM, архитектура Maxwell), 12 ГБ ОЗУ, USB-накопитель 32 ГБ.
- **Конфигурация запуска:** `Qwen3-4B-Q4_K_M.gguf`, `-c 16384 -np 1 -fa on -ctk q8_0 -ctv q8_0 --reasoning-budget 0`.
- **Скорость:** `29–40 tk/s` на генерации в Vulkan; отключение длинных размышлений (`--reasoning-budget 0`) сокращает время типового ответа с ~1 минуты до ~15–20 секунд.

## Запуск, бэкап и тестирование

1. Положите бинарники `llama.cpp`, портативный `node`, распакованный `Obsidian` и файл модели `models/Qwen3-4B-Q4_K_M.gguf` по схеме выше.
2. Установите зависимости в `mcp-fs` (`@modelcontextprotocol/server-filesystem`) и `mcp-docs` (`pdf-parse`, `mammoth`, `xlsx`).
3. Запустите `start-all.bat` — откроются Obsidian и локальный чат `http://127.0.0.1:8080`.
4. Чтобы включить локальные копии на основном компьютере, один раз запустите `bind-backup-pc.bat` (повторите после переустановки Windows), затем после работы запускайте `backup-now.bat`.
5. Для прогона тестов запустите `mcp-docs/run-tests.bat` (11 проверок: `safePath`, защита от префиксных коллизий, `sliceChunk`, неподдерживаемые расширения, сканы PDF, чтение по `offset`, парсинг `.xlsx`, `findByName` с пропуском `.obsidian`, `saveNote`, `listEvents` и `softDelete`).

## Известные ограничения

- `pdf-parse` извлекает только текстовый слой — отсканированные PDF без OCR отклоняются с ошибкой.
- Описания англоязычных MCP-инструментов занимают заметную часть контекста и могут переключать небольшую модель `4B` на английский; это компенсируется системным промптом и русскими описаниями инструментов `mcp-docs`.