const fs = require("fs");
const path = require("path");
const { DEFAULT_ROOT, readDoc } = require("./reader");

const AI_ROOT = path.resolve(process.env.AI_ROOT || DEFAULT_ROOT);
const VAULT_DIR = path.resolve(
  process.env.VAULT_DIR || path.join(AI_ROOT, "Obsidian")
);
const INDEX_PATH = path.join(VAULT_DIR, "Индекс.md");
const API_URL =
  process.env.LLAMA_API_URL ||
  ["http://", "127.0.0.1", ":8080/v1/chat/completions"].join("");

const TEXT_EXTS = new Set([".md", ".txt"]);
const DOC_EXTS = new Set([".pdf", ".docx", ".xlsx"]);
const SKIP_DIRS = new Set([
  ".obsidian",
  ".git",
  "node_modules",
  "backups",
  "_Корзина"
]);
const MAX_SAMPLE_CHARS = 1800;

function collectFiles(dir, result = []) {
  if (!fs.existsSync(dir)) return result;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, result);
      continue;
    }
    if (path.resolve(full) === path.resolve(INDEX_PATH)) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (TEXT_EXTS.has(ext) || DOC_EXTS.has(ext)) {
      result.push(full);
    }
  }
  return result;
}

function fallbackSummary(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^[#>*\-\s]+/, "").trim())
    .filter((line) => line.length > 3);
  if (!lines.length) return "Пустой или нераспознанный файл";
  const first = lines[0].replace(/\s+/g, " ");
  return first.length > 140 ? `${first.slice(0, 137)}...` : first;
}

async function summarizeWithLLM(relPath, sample) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        temperature: 0.2,
        max_tokens: 90,
        chat_template_kwargs: { enable_thinking: false },
        messages: [
          {
            role: "system",
            content:
              "Дай строго одно короткое предложение на русском (до 15 слов), о чём этот файл. Без кавычек, списков, ссылок и вводных слов."
          },
          {
            role: "user",
            content: `Файл: ${relPath}\n\nФрагмент:\n${sample}`
          }
        ]
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content || "";
    const cleaned = raw
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function extractSample(fullPath) {
  const ext = path.extname(fullPath).toLowerCase();
  if (TEXT_EXTS.has(ext)) {
    const raw = fs.readFileSync(fullPath, "utf8");
    return raw.slice(0, MAX_SAMPLE_CHARS);
  }
  const doc = await readDoc(fullPath, {
    root: AI_ROOT,
    offset: 0,
    limit: MAX_SAMPLE_CHARS
  });
  return doc.text;
}

function formatWikiLink(relVaultPath) {
  const posixRel = relVaultPath.split(path.sep).join("/");
  const ext = path.extname(posixRel).toLowerCase();
  if (ext === ".md") {
    return `[[${posixRel.slice(0, -3)}]]`;
  }
  return `[[${posixRel}]]`;
}

async function main() {
  const files = collectFiles(VAULT_DIR).sort((a, b) => a.localeCompare(b, "ru"));
  const groups = new Map();

  for (const full of files) {
    const rel = path.relative(VAULT_DIR, full);
    const folder =
      path.dirname(rel) === "."
        ? "Корень"
        : path.dirname(rel).split(path.sep).join("/");
    let summary;

    try {
      const sample = await extractSample(full);
      const aiSummary = sample.trim() ? await summarizeWithLLM(rel, sample) : null;
      summary = aiSummary || fallbackSummary(sample);
    } catch (err) {
      summary = `Не прочитан: ${err.message}`;
    }

    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push(`- ${formatWikiLink(rel)} — ${summary}`);
    console.log(`[OK] ${rel}`);
  }

  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const out = [
    "# Индекс хранилища",
    "",
    `Обновлено: ${stamp} | Всего файлов: ${files.length} | #индекс`,
    ""
  ];

  for (const [folder, items] of groups.entries()) {
    out.push(`## ${folder}`, "", ...items, "");
  }

  fs.mkdirSync(VAULT_DIR, { recursive: true });
  fs.writeFileSync(INDEX_PATH, out.join("\n"), "utf8");
  console.log(`\nГотово: ${INDEX_PATH} (${files.length} файлов)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
