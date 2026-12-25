import path from "node:path";
import { loadNotes, loadSuggestions } from "./notes.js";
import { KeywordIndex, highlights } from "./retrieval.js";
import { EmbeddingIndex } from "./embeddings.js";
import { createOpenRouter } from "./openrouter.js";
import { buildMessages, parseAnswer } from "./grounding.js";
import { HttpError } from "./errors.js";
import { log } from "./log.js";

const MIN_COVERAGE = 0.5;

export async function createFaq(config, { client } = {}) {
  const { files, chunks } = await loadNotes(config.notesDir);
  if (!chunks.length)
    throw new Error(`No .md or .txt notes found in ${config.notesDir}`);
  const suggestions = await loadSuggestions(config.notesDir);
  return createFaqFromChunks(config, { client, files, chunks, suggestions });
}

export async function createFaqFromChunks(
  config,
  { client, files, chunks, suggestions = [], temporary = false } = {},
) {
  const keyword = new KeywordIndex(chunks);
  const llm = client ?? createOpenRouter(config.openrouter);

  let embeddings = null;
  let ready = Promise.resolve();
  if (config.openrouter.embedModel) {
    const model = config.openrouter.embedModel;
    embeddings = new EmbeddingIndex({
      client: llm,
      model,
      cachePath: temporary
        ? null
        : path.join(
            config.cacheDir,
            `embeddings-${model.replace(/[^\w.-]/g, "_")}.json`,
          ),
    });
    ready = embeddings
      .build(chunks)
      .catch((err) => log("embeddings.error", { msg: err.message }));
  }

  const toPassages = (hits, qStems) =>
    hits.map((h, i) => ({
      rank: i + 1,
      file: h.chunk.file,
      heading: h.chunk.heading,
      text: h.chunk.text,
      score: Math.round(h.score * 1000) / 1000,
      highlights: highlights(h.chunk.text, qStems),
    }));

  async function retrieve(question, mode) {
    if (mode === "embeddings") {
      if (!embeddings?.ready) {
        throw new HttpError(
          503,
          "embeddings_unavailable",
          "Meaning search is not ready. Use keyword search for now.",
        );
      }
      const hits = await embeddings.search(question, config.topK);
      const qStems = keyword.queryStems(question);
      const passing = hits.filter((h) => h.score >= config.minSimilarity);
      return {
        relevant: toPassages(passing, qStems),
        nearest: toPassages(hits, qStems),
      };
    }
    const { hits, qStems } = keyword.search(question, config.topK);
    const passing = hits.filter((h) => h.coverage >= MIN_COVERAGE);
    return {
      relevant: toPassages(passing, qStems),
      nearest: toPassages(hits, qStems),
    };
  }

  return {
    files,
    passageCount: chunks.length,
    suggestions,
    ready,
    modes: () => ({ keyword: true, embeddings: Boolean(embeddings?.ready) }),
    embeddingsConfigured: Boolean(embeddings),

    async search(question, mode = "keyword") {
      const r = await retrieve(question, mode);
      return r.relevant.length
        ? { mode, relevant: true, passages: r.relevant }
        : { mode, relevant: false, passages: r.nearest };
    },

    async ask(question, mode = "keyword") {
      const r = await retrieve(question, mode);
      if (!r.relevant.length)
        return { status: "declined", reason: "no_match", passages: r.nearest };
      const raw = await llm.chat(buildMessages(question, r.relevant));
      const parsed = parseAnswer(raw, r.relevant.length);
      if (parsed.status === "declined")
        return { ...parsed, passages: r.relevant };
      return {
        status: "answered",
        answer: parsed.text,
        cited: parsed.cited,
        passages: r.relevant,
      };
    },
  };
}
