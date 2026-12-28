const fs = require("fs");
const path = require("path");
const pdfPkg = require("pdf-parse");
const mammoth = require("mammoth");
const XLSX = require("xlsx");

const DEFAULT_ROOT = path.resolve(
  process.env.AI_ROOT || path.resolve(__dirname, "..", "AI-Workspace")
);
const MAX_CHUNK = 24000;
const MIN_PDF_TEXT_LEN = 20;
const LOG_FILE = path.join(__dirname, "calls.log");
const PROTECTED_DIRS = new Set([".obsidian", "node_modules", "_Корзина"]);
const NOTE_FOLDERS = new Set(["События", "Проекты", "Заметки", "Входящие"]);

function appendLog(status, ext, info) {
  if (process.env.MCP_DOCS_DISABLE_LOG === "1") return;
  try {
    const line = `${new Date().toISOString()} | ${status} | ${ext || "-"} | ${info}\n`;
    fs.appendFileSync(LOG_FILE, line, "utf8");
  } catch {}
}

function safePath(input, root = DEFAULT_ROOT) {
  if (typeof input !== "string" || !input.trim()) {
    throw new Error("Путь к файлу не указан");
  }
  const resolvedRoot = path.resolve(root);
  const full = path.resolve(resolvedRoot, input);
  const rel = path.relative(resolvedRoot, full);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Доступ разрешён только внутри ${resolvedRoot}`);
  }
  return full;
}

function findByName(fileName, dir = DEFAULT_ROOT) {
  const target = fileName.toLowerCase();
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (PROTECTED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findByName(fileName, full);
      if (found) return found;
    } else if (entry.name.toLowerCase() === target) {
      return full;
    }
  }
  return null;
}

function sliceChunk(text, offset = 0, limit = MAX_CHUNK) {
  const normalized = String(text ?? "");
  const safeOffset = Number.isInteger(offset) && offset > 0 ? offset : 0;
  const safeLimit =
    Number.isInteger(limit) && limit > 0 ? Math.min(limit, MAX_CHUNK) : MAX_CHUNK;
  const chunk = normalized.slice(safeOffset, safeOffset + safeLimit);
  const nextOffset = safeOffset + chunk.length;
  const hasMore = nextOffset < normalized.length;
  return {
    text: chunk,
    totalLength: normalized.length,
    offset: safeOffset,
    nextOffset: hasMore ? nextOffset : null,
    hasMore
  };
}

async function parsePdf(buf) {
  if (typeof pdfPkg === "function") {
    const res = await pdfPkg(buf);
    return res.text || "";
  }
  if (typeof pdfPkg.PDFParse === "function") {
    const parser = new pdfPkg.PDFParse({ data: buf });
    try {
      const res = await parser.getText();
      return res.text || "";
    } finally {
      if (typeof parser.destroy === "function") await parser.destroy();
    }
  }
  throw new Error("Неизвестный экспорт pdf-parse");
}

async function readDoc(filePath, options = {}) {
  const {
    root = DEFAULT_ROOT,
    offset = 0,
    limit = MAX_CHUNK,
    parsers = {}
  } = options;

  let full;
  try {
    full = safePath(filePath, root);
  } catch (err) {
    appendLog("BLOCKED", path.extname(String(filePath || "")).toLowerCase(), err.message);
    throw err;
  }

  if (!fs.existsSync(full) && !/[\\/]/.test(filePath)) {
    const found = findByName(path.basename(filePath), root);
    if (found) full = found;
  }

  const ext = path.extname(full).toLowerCase();
  if (![".pdf", ".docx", ".xlsx"].includes(ext)) {
    const err = new Error("Поддерживаются только .pdf, .docx и .xlsx");
    appendLog("ERROR", ext, err.message);
    throw err;
  }

  try {
    let rawText = "";
    if (ext === ".pdf") {
      const pdfFn = parsers.pdf || parsePdf;
      rawText = await pdfFn(fs.readFileSync(full));
      if (String(rawText).trim().length < MIN_PDF_TEXT_LEN) {
        throw new Error("В PDF нет текстового слоя (вероятно, это скан)");
      }
    } else if (ext === ".docx") {
      const docxFn =
        parsers.docx ||
        (async (p) => (await mammoth.extractRawText({ path: p })).value || "");
      rawText = await docxFn(full);
    } else if (ext === ".xlsx") {
      const xlsxFn =
        parsers.xlsx ||
        ((p) => {
          const wb = XLSX.readFile(p);
          return wb.SheetNames.map((name) => {
            const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name]);
            return `## Лист: ${name}\n${csv}`;
          }).join("\n\n");
        });
      rawText = await xlsxFn(full);
    }

    const result = sliceChunk(rawText, offset, limit);
    appendLog("OK", ext, `len=${result.totalLength} offset=${result.offset} chunk=${result.text.length}`);
    return result;
  } catch (err) {
    appendLog("ERROR", ext, err.message);
    throw err;
  }
}

function saveNote(params = {}, options = {}) {
  const { root = DEFAULT_ROOT } = options;
  const rawFolder = String(params.folder || "Входящие").trim();
  const folder = NOTE_FOLDERS.has(rawFolder) ? rawFolder : "Входящие";

  const cleanTitle = String(params.title || "Новая заметка")
    .replace(/\.(md|txt)$/i, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim() || "Новая заметка";

  const body = String(params.content || "").trim();
  const rawTags = Array.isArray(params.tags) ? params.tags : [];
  const tags = [...new Set(
    rawTags
      .map((t) => String(t || "").replace(/^#+/, "").trim().toLowerCase().replace(/\s+/g, "_"))
      .filter(Boolean)
  )];

  const targetDir = path.join(path.resolve(root), "Obsidian", folder);
  fs.mkdirSync(targetDir, { recursive: true });
  const targetFile = path.join(targetDir, `${cleanTitle}.md`);

  const parts = [];
  if (body) parts.push(body);
  if (tags.length) parts.push(tags.map((t) => `#${t}`).join(" "));
  const markdown = parts.join("\n\n") + "\n";

  fs.writeFileSync(targetFile, markdown, "utf8");
  appendLog("NOTE", ".md", `${folder}/${cleanTitle}.md tags=${tags.length}`);
  return { folder, title: cleanTitle, filePath: targetFile, tags };
}

function listEvents(options = {}) {
  const { root = DEFAULT_ROOT } = options;
  const eventsDir = path.join(path.resolve(root), "Obsidian", "События");
  if (!fs.existsSync(eventsDir)) return [];

  const entries = fs.readdirSync(eventsDir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && /\.(md|txt)$/i.test(e.name))
    .map((e) => {
      const full = path.join(eventsDir, e.name);
      const text = fs.readFileSync(full, "utf8").trim();
      return {
        file: e.name,
        title: e.name.replace(/\.(md|txt)$/i, ""),
        text: text.slice(0, 1000)
      };
    });
}

function softDelete(filePath, options = {}) {
  const { root = DEFAULT_ROOT } = options;
  let full;
  try {
    full = safePath(filePath, root);
  } catch (err) {
    appendLog("BLOCKED", path.extname(String(filePath || "")).toLowerCase(), err.message);
    throw err;
  }

  if (!fs.existsSync(full) && !/[\\/]/.test(filePath)) {
    const found = findByName(path.basename(filePath), root);
    if (found) full = found;
  }

  if (!fs.existsSync(full)) {
    throw new Error("Файл не найден");
  }
  const stat = fs.statSync(full);
  if (!stat.isFile()) {
    throw new Error("Удалять можно только отдельные файлы, не папки");
  }

  const parts = full.split(path.sep);
  if (parts.some((part) => PROTECTED_DIRS.has(part))) {
    throw new Error("Этот файл защищён от удаления");
  }

  const trashDir = path.join(path.resolve(root), "Obsidian", "_Корзина");
  fs.mkdirSync(trashDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const target = path.join(trashDir, `${stamp}_${path.basename(full)}`);

  fs.renameSync(full, target);
  appendLog("TRASH", path.extname(full).toLowerCase(), `${path.basename(full)} -> _Корзина`);
  return { original: full, movedTo: target };
}

module.exports = {
  DEFAULT_ROOT,
  MAX_CHUNK,
  MIN_PDF_TEXT_LEN,
  safePath,
  findByName,
  sliceChunk,
  readDoc,
  saveNote,
  listEvents,
  softDelete
};
