import { loadConfig, validateConfig } from "./config.js";
import { createApp } from "./server.js";
import { log } from "./log.js";

const config = loadConfig();
try {
  validateConfig(config);
} catch (err) {
  console.error(`Config error: ${err.message}`);
  process.exit(1);
}

const { app, faq } = await createApp(config);

app.listen(config.port, config.host, () => {
  log("listening", {
    url: `http://${config.host}:${config.port}`,
    notes: faq.files,
    passages: faq.passageCount,
  });
  faq.ready.then(() => {
    if (faq.embeddingsConfigured)
      log("embeddings.ready", { ready: faq.modes().embeddings });
  });
});