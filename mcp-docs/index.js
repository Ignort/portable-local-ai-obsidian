const readline = require("readline");
const { MAX_CHUNK, readDoc, saveNote, softDelete, listEvents } = require("./reader");

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function getCurrentTimePayload(now = new Date()) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const pad = (n) => String(n).padStart(2, "0");
  const formatDay = (d) => {
    const weekday = new Intl.DateTimeFormat("ru-RU", {
      timeZone,
      weekday: "long"
    }).format(d);
    const isoDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const dateKey = `${pad(d.getDate())}_${pad(d.getMonth() + 1)}`;
    return { weekday, isoDate, dateKey };
  };

  const upcoming = [];
  for (let i = 0; i <= 14; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    upcoming.push({ offsetDays: i, ...formatDay(d) });
  }

  const local = new Intl.DateTimeFormat("ru-RU", {
    timeZone,
    dateStyle: "full",
    timeStyle: "medium"
  }).format(now);

  return JSON.stringify(
    {
      local,
      iso: now.toISOString(),
      ...formatDay(now),
      timeZone,
      upcoming
    },
    null,
    2
  );
}

rl.on("line", async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined) return;

  if (msg.method === "initialize") {
    return send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: msg.params?.protocolVersion || "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "local-docs", version: "1.7.0" }
      }
    });
  }

  if (msg.method === "tools/list") {
    const timeHint = JSON.parse(getCurrentTimePayload())
		.upcoming.slice(0, 8)
		.map((d) => `${d.weekday}=${d.isoDate}`)
		.join(", ");
	
	return send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        tools: [
          {
            name: "list_events",
            description: "Читает все заметки из папки «События» в Obsidian и сразу возвращает точные даты («Сегодня», «Завтра» и ближайшие дни недели). ВСЕГДА вызывай этот инструмент на вопросы «какие события завтра / сегодня / в понедельник», НЕ используй поиск по чатам и НЕ ограничивайся get_current_time.",
            inputSchema: {
              type: "object",
              properties: {}
            }
          },
          {
            name: "save_note",
            description: "Сохраняет любую запись, событие, расписание, дедлайн, пару или идею как Markdown-файл (.md) в хранилище Obsidian (папки: События, Проекты, Заметки, Входящие). Теги передаются массивом строк и записываются в файл как #тег — отдельный календарь или трекер задач не нужен. Отвечай пользователю кратко на русском.",
            inputSchema: {
              type: "object",
              properties: {
                folder: {
                  type: "string",
                  description: "Папка внутри Obsidian: События, Проекты, Заметки или Входящие"
                },
                title: {
                  type: "string",
                  description: "Короткое русское название заметки без расширения"
                },
                content: {
                  type: "string",
                  description: "Текст заметки (включая дату и подробности)"
                },
                tags: {
                  type: "array",
                  items: { type: "string" },
                  description: "Список тегов без символа #, например: [\"учеба\", \"геоинформатика\"]"
                }
              },
              required: ["folder", "title", "content"]
            }
          },
          {
            name: "read_document",
            description: `Извлекает текст из .pdf, .docx и .xlsx внутри AI-Workspace порциями до ${MAX_CHUNK} символов`,
            inputSchema: {
              type: "object",
              properties: {
                path: {
                  type: "string",
                  description: "Полный или относительный путь либо имя файла .pdf, .docx или .xlsx внутри AI-Workspace"
                },
                offset: {
                  type: "integer",
                  description: "Смещение в символах для чтения следующей части длинного документа (по умолчанию 0)",
                  minimum: 0
                }
              },
              required: ["path"]
            }
          },
          {
            name: "get_current_time",
            description: "Возвращает только текущие часы и дату ПК (НЕ содержит событий и планов). Для вопросов про события, пары и планы на сегодня, завтра или день недели вызывай list_events.",
            inputSchema: {
              type: "object",
              properties: {}
            }
          },
          {
            name: "delete_file",
            description: "Безопасно удаляет один файл внутри AI-Workspace, перенося его в папку _Корзина хранилища Obsidian (папки и .obsidian не удаляет)",
            inputSchema: {
              type: "object",
              properties: {
                path: {
                  type: "string",
                  description: "Полный или относительный путь либо имя файла внутри AI-Workspace"
                }
              },
              required: ["path"]
            }
          }
        ]
      }
    });
  }

  if (msg.method === "tools/call" && msg.params?.name === "list_events") {
    try {
      const timeInfo = JSON.parse(getCurrentTimePayload());
      const today = timeInfo.upcoming[0];
      const tomorrow = timeInfo.upcoming[1];
      const items = listEvents();
      const header = [
        `Сегодня: ${today.weekday}, ${today.isoDate} (dateKey: ${today.dateKey})`,
        `Завтра: ${tomorrow.weekday}, ${tomorrow.isoDate} (dateKey: ${tomorrow.dateKey})`,
        `Ближайшие дни: ${timeInfo.upcoming.slice(0, 8).map((d) => `${d.weekday} = ${d.isoDate} (${d.dateKey})`).join("; ")}`
      ].join("\n");
      const body = items.length
        ? items.map((x) => `### ${x.title}\n${x.text}`).join("\n\n---\n\n")
        : "В папке «События» пока нет заметок.";
      return send({
        jsonrpc: "2.0",
        id: msg.id,
        result: { content: [{ type: "text", text: `${header}\n\n${body}` }] }
      });
    } catch (err) {
      return send({
        jsonrpc: "2.0",
        id: msg.id,
        result: { isError: true, content: [{ type: "text", text: String(err.message || err) }] }
      });
    }
  }

  if (msg.method === "tools/call" && msg.params?.name === "save_note") {
    try {
      const res = saveNote(msg.params.arguments || {});
      return send({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          content: [{
            type: "text",
            text: `Готово, сохранил заметку «${res.title}» в папку «${res.folder}» (${res.tags.map((t) => `#${t}`).join(" ") || "без тегов"}).`
          }]
        }
      });
    } catch (err) {
      return send({
        jsonrpc: "2.0",
        id: msg.id,
        result: { isError: true, content: [{ type: "text", text: String(err.message || err) }] }
      });
    }
  }

  if (msg.method === "tools/call" && msg.params?.name === "get_current_time") {
    return send({
      jsonrpc: "2.0",
      id: msg.id,
      result: { content: [{ type: "text", text: getCurrentTimePayload() }] }
    });
  }

  if (msg.method === "tools/call" && msg.params?.name === "read_document") {
    try {
      const args = msg.params.arguments || {};
      const offset = Number.isInteger(args.offset) ? args.offset : 0;
      const res = await readDoc(args.path || "", { offset });
      const footer = res.hasMore
        ? `\n\n[Показаны символы ${res.offset}..${res.nextOffset} из ${res.totalLength}. Для продолжения вызови read_document с offset: ${res.nextOffset}]`
        : "";
      return send({
        jsonrpc: "2.0",
        id: msg.id,
        result: { content: [{ type: "text", text: res.text + footer }] }
      });
    } catch (err) {
      return send({
        jsonrpc: "2.0",
        id: msg.id,
        result: { isError: true, content: [{ type: "text", text: String(err.message || err) }] }
      });
    }
  }

  if (msg.method === "tools/call" && msg.params?.name === "delete_file") {
    try {
      const args = msg.params.arguments || {};
      const res = softDelete(args.path || "");
      return send({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          content: [{ type: "text", text: `Файл перенесён в корзину: ${res.movedTo}` }]
        }
      });
    } catch (err) {
      return send({
        jsonrpc: "2.0",
        id: msg.id,
        result: { isError: true, content: [{ type: "text", text: String(err.message || err) }] }
      });
    }
  }

  send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } });
});
