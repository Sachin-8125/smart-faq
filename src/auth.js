import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { fail } from "./errors.js";
import { RateLimiter } from "./ratelimit.js";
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

export function createAuth({ accessCode, disabled, cookieSecure }) {
  const sessions = new Map(); // sha256(token) hex -> { created, last }
  const loginByIp = new RateLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });
  const loginAll = new RateLimiter({ limit: 30, windowMs: 15 * 60 * 1000 });
  const codeDigest = sha(accessCode || "");

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [k, s] of sessions)
      if (now - s.created > ABSOLUTE_MS || now - s.last > IDLE_MS)
        sessions.delete(k);
    loginByIp.prune();
    loginAll.prune();
  }, 60 * 1000);
  sweeper.unref();

  function resolve(req) {
    if (disabled) return { id: "local" };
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

  return {
    attach(req, _res, next) {
      req.principal = resolve(req);
      next();
    },

    require(req, res, next) {
      if (req.principal) return next();
      log("auth.deny", { reqId: req.id, ip: req.ip, path: req.path });
      return fail(
        res,
        401,
        "unauthenticated",
        "Enter the access code to continue.",
      );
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
      if (!req.is("application/json"))
        return fail(res, 415, "json_only", "Send JSON.");
      return next();
    },

    me(req, res) {
      res.json({
        authRequired: !disabled,
        authenticated: Boolean(req.principal),
      });
    },

    login(req, res) {
      if (disabled) return res.json({ ok: true });
      const ip = req.ip;
      const a = loginByIp.check(ip);
      const b = loginAll.check("all");
      if (!a.ok || !b.ok) {
        const retryAfter = Math.max(a.retryAfter || 0, b.retryAfter || 0);
        log("auth.login", { reqId: req.id, ip, outcome: "throttled" });
        res.set("Retry-After", String(retryAfter));
        return fail(
          res,
          429,
          "too_many_attempts",
          `Too many attempts. Try again in ${Math.ceil(retryAfter / 60)} min.`,
          { retryAfter },
        );
      }
      const code =
        typeof req.body?.code === "string" ? req.body.code.slice(0, 200) : "";
      if (!timingSafeEqual(sha(code), codeDigest)) {
        loginByIp.hit(ip);
        loginAll.hit("all");
        log("auth.login", { reqId: req.id, ip, outcome: "denied" });
        return fail(
          res,
          401,
          "bad_code",
          "That code didn't work. Check it and try again.",
        );
      }
      if (sessions.size >= MAX_SESSIONS)
        sessions.delete(sessions.keys().next().value);
      const token = randomBytes(32).toString("base64url");
      const now = Date.now();
      sessions.set(sha(token).toString("hex"), { created: now, last: now });
      res.cookie(COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: cookieSecure,
        path: "/",
        maxAge: ABSOLUTE_MS,
      });
      log("auth.login", { reqId: req.id, ip, outcome: "ok" });
      return res.json({ ok: true });
    },

    logout(req, res) {
      if (req.principal?.key) sessions.delete(req.principal.key);
      clearCookie(res);
      log("auth.logout", { reqId: req.id, session: req.principal?.id });
      res.json({ ok: true });
    },
  };
}