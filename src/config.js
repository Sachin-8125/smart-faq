import path from "node:path";

export function loadConfig(env = process.env) {
  const config = {
    port: Number(env.PORT || 3000),
    host: env.HOST || "127.0.0.1",
    appTitle: env.APP_TITLE || "Ask the handbook",
    notesDir: path.resolve(env.NOTES_DIR || "notes"),
    cacheDir: path.resolve(env.CACHE_DIR || ".cache"),
    cookieSecure: env.COOKIE_SECURE === "true" || env.NODE_ENV === "production",
    trustProxy: env.TRUST_PROXY === "true",
    topK: 4,
    minSimilarity: Number(env.MIN_SIMILARITY || 0.3),
    openrouter: {
      apiKey: env.OPENROUTER_API_KEY || "",
      baseUrl: env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
      model: env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
      embedModel: env.EMBED_MODEL || "",
    },
  };
  return config;
}

export function validateConfig(config) {
  if (!config.openrouter.apiKey) {
    throw new Error(
      "Set OPENROUTER_API_KEY. Get one at https://openrouter.ai/keys",
    );
  }
}