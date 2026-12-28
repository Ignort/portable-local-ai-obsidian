process.env.MCP_DOCS_DISABLE_LOG = "1";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const XLSX = require("xlsx");
const {
  MAX_CHUNK,
  safePath,
  sliceChunk,
  readDoc,
  saveNote,
  listEvents,
  softDelete
} = require("./reader");

test("safePath пропускает относительный и вложенный путь внутри root", () => {
  const root = path.join(os.tmpdir(), "ai-workspace-test");
  const expected = path.join(root, "Obsidian", "doc.pdf");
  assert.equal(safePath("Obsidian/doc.pdf", root), expected);
  assert.equal(safePath(expected, root), expected);
});

test("safePath блокирует выход через .. и соседнюю папку с похожим префиксом", () => {
  const base = path.join(os.tmpdir(), "ai-prefix-case");
  const root = path.join(base, "AI-Workspace");
  const sibling = path.join(base, "AI-Workspace-2", "secret.pdf");
  assert.throws(() => safePath("../secret.pdf", root), /Доступ разрешён только внутри/);
  assert.throws(() => safePath(sibling, root), /Доступ разрешён только внутри/);
  assert.throws(() => safePath("   ", root), /не указан/);
});

test("sliceChunk режет длинный текст по MAX_CHUNK и отдаёт nextOffset", () => {
  const text = "A".repeat(MAX_CHUNK + 500);
  const first = sliceChunk(text, 0);
  assert.equal(first.text.length, MAX_CHUNK);
  assert.equal(first.hasMore, true);
  assert.equal(first.nextOffset, MAX_CHUNK);

  const second = sliceChunk(text, first.nextOffset);
  assert.equal(second.text.length, 500);
  assert.equal(second.hasMore, false);
  assert.equal(second.nextOffset, null);
});

test("readDoc отклоняет неподдерживаемое расширение", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-docs-"));
  try {
    const bad = path.join(dir, "script.exe");
    fs.writeFileSync(bad, "stub");
    await assert.rejects(() => readDoc(bad, { root: dir }), /Поддерживаются только/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readDoc возвращает ошибку для PDF без текстового слоя (скана)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-docs-"));
  try {
    const scanPdf = path.join(dir, "scan.pdf");
    fs.writeFileSync(scanPdf, Buffer.from("%PDF-1.4\n"));
    await assert.rejects(
      () =>
        readDoc(scanPdf, {
          root: dir,
          parsers: { pdf: async () => "   \n  " }
        }),
      /нет текстового слоя/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readDoc читает PDF частями через offset", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-docs-"));
  try {
    const bigPdf = path.join(dir, "manual.pdf");
    fs.writeFileSync(bigPdf, Buffer.from("%PDF-1.4\n"));
    const sample = "0123456789".repeat(3000);
    const part1 = await readDoc(bigPdf, {
      root: dir,
      offset: 0,
      parsers: { pdf: async () => sample }
    });
    const part2 = await readDoc(bigPdf, {
      root: dir,
      offset: part1.nextOffset,
      parsers: { pdf: async () => sample }
    });
    assert.equal(part1.text + part2.text, sample);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readDoc читает реальный .xlsx и форматирует листы в CSV", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-docs-"));
  try {
    const xlsxPath = path.join(dir, "table.xlsx");
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["Имя", "Балл"],
      ["Тест", 95]
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Итоги");
    XLSX.writeFile(wb, xlsxPath);

    const res = await readDoc("table.xlsx", { root: dir });
    assert.match(res.text, /## Лист: Итоги/);
    assert.match(res.text, /Тест,95/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readDoc находит файл по имени в подпапке и пропускает .obsidian", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-docs-"));
  try {
    const hiddenDir = path.join(dir, "Obsidian", ".obsidian");
    const targetDir = path.join(dir, "Obsidian", "Входящие");
    fs.mkdirSync(hiddenDir, { recursive: true });
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(hiddenDir, "Лабораторная_7_2025.docx"), "hidden");
    const targetFile = path.join(targetDir, "Лабораторная_7_2025.docx");
    fs.writeFileSync(targetFile, "real");

    const res = await readDoc("Лабораторная_7_2025.docx", {
      root: dir,
      parsers: { docx: async (p) => `opened:${p}` }
    });
    assert.equal(res.text, `opened:${targetFile}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("saveNote сохраняет .md с тегами в нижнем регистре и чистит имя файла", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-docs-"));
  try {
    const res = saveNote(
      {
        folder: "События",
        title: "Защита: отчёт?.txt",
        content: "Дата: 2027-01-12\nПринести распечатку",
        tags: ["#Учеба", "учеба", "Гео Информатика"]
      },
      { root: dir }
    );
    assert.equal(res.folder, "События");
    assert.deepEqual(res.tags, ["учеба", "гео_информатика"]);
    const saved = fs.readFileSync(res.filePath, "utf8");
    assert.match(saved, /^# Защита отчёт/m);
    assert.match(saved, /#учеба #гео_информатика/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("listEvents читает только заметки из папки События", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-docs-"));
  try {
    saveNote({ folder: "События", title: "Пара", content: "1–3 пары" }, { root: dir });
    saveNote({ folder: "Заметки", title: "Мысль", content: "Не событие" }, { root: dir });
    const items = listEvents({ root: dir });
    assert.equal(items.length, 1);
    assert.equal(items[0].title, "Пара");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("softDelete переносит файл в _Корзина и блокирует папки и .obsidian", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-docs-"));
  try {
    const created = saveNote(
      { folder: "Входящие", title: "Черновик", content: "Временный текст" },
      { root: dir }
    );
    const deleted = softDelete(created.filePath, { root: dir });
    assert.equal(fs.existsSync(created.filePath), false);
    assert.equal(fs.existsSync(deleted.movedTo), true);
    assert.match(deleted.movedTo, /_Корзина/);

    const folderPath = path.join(dir, "Obsidian", "Входящие");
    assert.throws(() => softDelete(folderPath, { root: dir }), /отдельные файлы/);

    const hiddenFile = path.join(dir, "Obsidian", ".obsidian", "app.json");
    fs.mkdirSync(path.dirname(hiddenFile), { recursive: true });
    fs.writeFileSync(hiddenFile, "{}");
    assert.throws(() => softDelete(hiddenFile, { root: dir }), /защищён/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});