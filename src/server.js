import express from "express";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createFaq } from "./faq.js";
import { createAuth } from "./auth.js";
import { RateLimiter } from "./ratelimit.js";
import { HttpError, fail } from "./errors.js";
import { log } from "./log.js";

const PUBLIC_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "public",
);
const MAX_QUESTION = 300;

function readQuestion(body) {
  const q =
    typeof body?.question === "string"
      ? body.question.replace(/\s+/g, " ").trim()
      : "";
  if (q.length < 2)
    throw new HttpError(400, "bad_question", "Type a question first.");
  if (q.length > MAX_QUESTION)
    throw new HttpError(
      400,
      "bad_question",
      `Keep questions under ${MAX_QUESTION} characters.`,
    );
  return q;
}

function readMode(body) {
  const m = body?.mode ?? "keyword";
  if (m !== "keyword" && m !== "embeddings")
    throw new HttpError(400, "bad_mode", "Unknown search mode.");
  return m;
}

export async function createApp(config, { client } = {}) {
  const faq = await createFaq(config, { client });
  const auth = createAuth(config);
  const searchLimit = new RateLimiter({ limit: 60, windowMs: 60 * 1000 });
  const askLimit = new RateLimiter({ limit: 15, windowMs: 60 * 1000 });
  const ipLimit = new RateLimiter({ limit: 120, windowMs: 60 * 1000 });

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  app.use((req, res, next) => {
    req.id = randomUUID().slice(0, 8);
    res.set({
      "X-Request-Id": req.id,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    next();
  });

  app.use(
    express.static(PUBLIC_DIR, { index: "index.html", dotfiles: "ignore" }),
  );

  const api = express.Router();
  api.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  api.use(auth.sameOrigin);
  api.use(express.json({ limit: "8kb" }));
  api.use(auth.attach);

  api.get("/me", auth.me);
  api.post("/login", auth.login);
  api.post("/logout", auth.logout);

  api.get("/config", auth.require, (_req, res) => {
    res.json({
      title: config.appTitle,
      files: faq.files,
      passageCount: faq.passageCount,
      suggestions: faq.suggestions,
      maxQuestion: MAX_QUESTION,
      modes: faq.modes(),
      embeddingsConfigured: faq.embeddingsConfigured,
    });
  });

  const guard = (limiter) => (req, res, next) => {
    const ip = ipLimit.take(req.ip);
    const who = limiter.take(req.principal.id);
    const blocked = !ip.ok ? ip : !who.ok ? who : null;
    if (!blocked) return next();
    res.set("Retry-After", String(blocked.retryAfter));
    log("rate.limit", {
      reqId: req.id,
      session: req.principal.id,
      path: req.path,
    });
    return fail(
      res,
      429,
      "rate_limited",
      `You're asking quickly. Try again in ${blocked.retryAfter}s.`,
      { retryAfter: blocked.retryAfter },
    );
  };

  api.post(
    "/search",
    auth.require,
    guard(searchLimit),
    async (req, res, next) => {
      try {
        const question = readQuestion(req.body);
        const mode = readMode(req.body);
        const t0 = Date.now();
        const result = await faq.search(question, mode);
        log("search", {
          reqId: req.id,
          session: req.principal.id,
          mode,
          qLen: question.length,
          relevant: result.relevant,
          ms: Date.now() - t0,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  api.post("/ask", auth.require, guard(askLimit), async (req, res, next) => {
    try {
      const question = readQuestion(req.body);
      const mode = readMode(req.body);
      const t0 = Date.now();
      const result = await faq.ask(question, mode);
      log("ask", {
        reqId: req.id,
        session: req.principal.id,
        mode,
        qLen: question.length,
        status: result.status,
        reason: result.reason,
        passages: result.passages.length,
        ms: Date.now() - t0,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  api.use((_req, res) => fail(res, 404, "not_found", "Not found."));
  app.use("/api", api);

  app.use((err, req, res, _next) => {
    if (err.type === "entity.parse.failed")
      return fail(res, 400, "bad_json", "Request body must be valid JSON.");
    if (err.type === "entity.too.large")
      return fail(res, 413, "too_large", "Request too large.");
    if (err instanceof HttpError) {
      if (err.status >= 500)
        log("error", { reqId: req.id, code: err.code, ...err.extra });
      return fail(res, err.status, err.code, err.message);
    }
    log("error", { reqId: req.id, msg: err.message });
    return fail(res, 500, "internal", "Something went wrong on our side.");
  });

  return { app, faq };
}