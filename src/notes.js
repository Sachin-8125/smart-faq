import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const EXT = new Set([".md", ".markdown", ".txt"]);
const MAX_CHUNK = 900; // characters

export async function loadNotes(dir) {
  const files = (await readdir(dir))
    .filter((n) => !n.startsWith("_") && EXT.has(path.extname(n).toLowerCase()))
    .sort();
  const chunks = [];
  for (const file of files) {
    const raw = await readFile(path.join(dir, file), "utf8");
    chunks.push(...chunkDocument(file, raw));
  }
  chunks.forEach((c, i) => {
    c.id = i;
  });
  return { files, chunks };
}

export async function loadSuggestions(dir) {
  try {
    const raw = await readFile(path.join(dir, "_suggestions.txt"), "utf8");
    return raw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 4);
  } catch {
    return [];
  }
}

export function chunkDocument(file, raw) {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const trail = [];
  const out = [];
  let buf = [];

  const flush = () => {
    const body = buf.join("\n").trim();
    buf = [];
    if (!body) return;
    const parts = trail.filter(Boolean);
    const heading =
      (parts.length > 1 ? parts.slice(1) : parts).join(" › ") || file;
    for (const text of splitLong(body)) out.push({ file, heading, text });
  };

  for (const line of lines) {
    const m = /^(#{1,4})\s+(.*?)\s*#*\s*$/.exec(line);
    if (m) {
      flush();
      const depth = m[1].length;
      trail.length = depth - 1;
      trail[depth - 1] = m[2];
      continue;
    }
    buf.push(line);
  }
  flush();
  return out;
}

function splitLong(body) {
  if (body.length <= MAX_CHUNK) return [body];
  const parts = [];
  let cur = "";
  for (const para of body.split(/\n{2,}/)) {
    if (cur && cur.length + para.length + 2 > MAX_CHUNK) {
      parts.push(cur);
      cur = "";
    }
    cur = cur ? `${cur}\n\n${para}` : para;
  }
  if (cur) parts.push(cur);
  return parts;
}