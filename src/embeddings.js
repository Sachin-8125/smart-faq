import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const unit = (v) => {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
};

export class EmbeddingIndex {
  ready = false;

  constructor({ client, model, cachePath }) {
    this.client = client;
    this.model = model;
    this.cachePath = cachePath;
    this.queryCache = new Map();
  }

  key(c) {
    return createHash("sha1")
      .update(`${this.model}\n${c.heading}\n${c.text}`)
      .digest("hex");
  }

  async build(chunks) {
    let cache = {};
    if (this.cachePath) {
      try {
        cache = JSON.parse(await readFile(this.cachePath, "utf8"));
      } catch {
        /* first run */
      }
    }
    const keys = chunks.map((c) => this.key(c));
    const missing = chunks
      .map((c, i) => ({ c, key: keys[i] }))
      .filter((m) => !cache[m.key]);
    for (let i = 0; i < missing.length; i += 64) {
      const batch = missing.slice(i, i + 64);
      const vecs = await this.client.embed(
        batch.map((m) => `${m.c.heading}\n${m.c.text}`),
      );
      batch.forEach((m, j) => {
        cache[m.key] = vecs[j];
      });
    }
    if (missing.length && this.cachePath) {
      await mkdir(path.dirname(this.cachePath), { recursive: true });
      await writeFile(this.cachePath, JSON.stringify(cache));
    }
    this.chunks = chunks;
    this.vectors = keys.map((k) => unit(cache[k]));
    this.ready = true;
  }

  async embedQuery(q) {
    if (this.queryCache.has(q)) return this.queryCache.get(q);
    const [v] = await this.client.embed([q]);
    const u = unit(v);
    if (this.queryCache.size >= 100)
      this.queryCache.delete(this.queryCache.keys().next().value);
    this.queryCache.set(q, u);
    return u;
  }

  async search(query, k = 4) {
    const q = await this.embedQuery(query);
    return this.vectors
      .map((v, i) => ({
        chunk: this.chunks[i],
        score: v.reduce((s, x, j) => s + x * q[j], 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}