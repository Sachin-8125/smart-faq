import path from "node:path";

export function loadConfig(env = process.env) {
  const authDisabled = env.AUTH_DISABLED === "true";
  const config = {
    port: Number(env.PORT || 3000),
    host: env.HOST || "127.0.0.1",
    appTitle: env.APP_TITLE || "Ask the handbook",
    notesDir: path.resolve(env.NOTES_DIR || "notes"),
    cacheDir: path.resolve(env.CACHE_DIR || ".cache"),
    accessCode: env.ACCESS_CODE || "",
    authDisabled,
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
  if (!config.authDisabled && config.accessCode.length < 8) {
    throw new Error(
      "Set ACCESS_CODE (8+ characters), or AUTH_DISABLED=true for local-only use.",
    );
  }
  if (
    config.authDisabled &&
    !["127.0.0.1", "localhost", "::1"].includes(config.host)
  ) {
    throw new Error(
      "AUTH_DISABLED=true is only allowed when HOST is a loopback address.",
    );
  }
  if (!config.openrouter.apiKey) {
    throw new Error(
      "Set OPENROUTER_API_KEY. Get one at https://openrouter.ai/keys",
    );
  }
}