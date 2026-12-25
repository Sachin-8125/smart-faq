import { createHash, randomBytes } from "node:crypto";
import { fail } from "./errors.js";
import { log } from "./log.js";

const COOKIE = "faq_sid";
const IDLE_MS = 30 * 60 * 1000; // sliding
const ABSOLUTE_MS = 8 * 60 * 60 * 1000; // hard stop
const MAX_SESSIONS = 500;

const sha = (s) => createHash("sha256").update(s).digest();

function readCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name)
      return part.slice(i + 1).trim();
  }
  return null;
}

export function createAuth({ cookieSecure }) {
  const sessions = new Map(); // sha256(token) hex -> { created, last }

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [k, s] of sessions)
      if (now - s.created > ABSOLUTE_MS || now - s.last > IDLE_MS)
        sessions.delete(k);
  }, 60 * 1000);
  sweeper.unref();

  function resolve(req) {
    const token = readCookie(req.headers.cookie, COOKIE);
    if (!token) return null;
    const key = sha(token).toString("hex");
    const s = sessions.get(key);
    if (!s) return null;
    const now = Date.now();
    if (now - s.created > ABSOLUTE_MS || now - s.last > IDLE_MS) {
      sessions.delete(key);
      return null;
    }
    s.last = now;
    return { id: key.slice(0, 8), key };
  }

  const clearCookie = (res) =>
    res.clearCookie(COOKIE, {
      httpOnly: true,
      sameSite: "lax",
      secure: cookieSecure,
      path: "/",
    });

  function createSession(res) {
    if (sessions.size >= MAX_SESSIONS)
      sessions.delete(sessions.keys().next().value);
    const token = randomBytes(32).toString("base64url");
    const key = sha(token).toString("hex");
    const now = Date.now();
    sessions.set(key, { created: now, last: now });
    res.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: cookieSecure,
      path: "/",
      maxAge: ABSOLUTE_MS,
    });
    return { id: key.slice(0, 8), key };
  }

  return {
    attach(req, _res, next) {
      req.principal = resolve(req);
      next();
    },

    require(req, res, next) {
      if (req.principal) return next();
      req.principal = createSession(res);
      return next();
    },

    sameOrigin(req, res, next) {
      if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
      const origin = req.get("origin");
      if (origin) {
        let host = null;
        try {
          host = new URL(origin).host;
        } catch {
          /* malformed */
        }
        if (host !== req.get("host"))
          return fail(res, 403, "bad_origin", "Cross-origin request blocked.");
      }
      if (req.method === "DELETE") return next();
      if (!req.is("application/json"))
        return fail(res, 415, "json_only", "Send JSON.");
      return next();
    },

    me(req, res) {
      if (!req.principal) req.principal = createSession(res);
      res.json({ authRequired: false, authenticated: true });
    },

    logout(req, res) {
      if (req.principal?.key) sessions.delete(req.principal.key);
      clearCookie(res);
      log("auth.logout", { reqId: req.id, session: req.principal?.id });
      res.json({ ok: true });
    },
  };
}