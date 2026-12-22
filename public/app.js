const $ = (sel) => document.querySelector(sel);

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat())
    if (kid != null && kid !== false) el.append(kid);
  return el;
}

class ApiError extends Error {
  constructor(message, status, code, retryAfter) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

async function api(path, body, signal) {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new ApiError(
      data.error?.message || "Request failed.",
      res.status,
      data.error?.code,
      data.error?.retryAfter,
    );
  return data;
}

const el = {
  login: $("#view-login"),
  app: $("#view-app"),
  fatal: $("#fatal"),
  loginForm: $("#login-form"),
  code: $("#code"),
  loginError: $("#login-error"),
  title: $("#title"),
  loaded: $("#loaded"),
  signout: $("#signout"),
  q: $("#q"),
  go: $("#go"),
  count: $("#count"),
  suggestions: $("#suggestions"),
  modes: $("#modes"),
  modeEmb: $("#mode-emb"),
  embNote: $("#emb-note"),
  result: $("#result"),
  compare: $("#compare"),
  compareBody: $("#compare-body"),
};

let config = null;
let busy = false;
let controller = null;
let lastQuestion = "";

const mode = () =>
  document.querySelector('input[name="mode"]:checked')?.value || "keyword";


function showLogin(message = "") {
  el.app.hidden = true;
  el.login.hidden = false;
  el.loginError.textContent = message;
  el.code.value = "";
  el.code.focus();
}

async function enter() {
  config = await api("/api/config");
  document.title = config.title;
  el.title.textContent = config.title;
  const n = config.passageCount;
  el.loaded.textContent = `Searching ${config.files.length} ${config.files.length === 1 ? "file" : "files"} (${config.files.join(", ")}), ${n} passages.`;
  el.q.maxLength = config.maxQuestion;

  el.suggestions.replaceChildren(
    ...config.suggestions.map((s) =>
      h(
        "li",
        {},
        h(
          "button",
          {
            type: "button",
            class: "link",
            onclick: () => {
              el.q.value = s;
              updateCount();
              submit();
            },
          },
          s,
        ),
      ),
    ),
  );

  el.modes.hidden = !config.embeddingsConfigured;
  el.compare.hidden = !config.embeddingsConfigured;
  syncModes();
  if (config.embeddingsConfigured && !config.modes.embeddings) pollModes(10);

  el.login.hidden = true;
  el.app.hidden = false;
  el.q.focus();
}

function syncModes() {
  const ready = config.modes.embeddings;
  el.modeEmb.disabled = !ready;
  el.embNote.textContent = ready ? "" : "(warming up)";
  if (!ready && mode() === "embeddings")
    document.querySelector('input[value="keyword"]').checked = true;
}

async function pollModes(tries) {
  if (tries <= 0 || el.app.hidden) return;
  await new Promise((r) => setTimeout(r, 4000));
  try {
    config = await api("/api/config");
    syncModes();
    if (!config.modes.embeddings) pollModes(tries - 1);
  } catch {
    /* session ended; login flow handles it */
  }
}


function marked(text, ranges) {
  const frag = document.createDocumentFragment();
  let pos = 0;
  for (const [s, e] of ranges || []) {
    if (s < pos) continue;
    frag.append(text.slice(pos, s), h("mark", {}, text.slice(s, e)));
    pos = e;
  }
  frag.append(text.slice(pos));
  return frag;
}

function answerWithCitations(text) {
  const p = h("p", { class: "answer" });
  text.split(/(\[\d+\])/).forEach((part) => {
    const m = /^\[(\d+)\]$/.exec(part);
    if (!m) {
      p.append(part);
      return;
    }
    const n = m[1];
    p.append(
      h(
        "button",
        {
          type: "button",
          class: "cite",
          "aria-label": `Go to source ${n}`,
          onclick: () => jumpTo(n),
        },
        n,
      ),
    );
  });
  return p;
}

function jumpTo(n) {
  const li = document.getElementById(`src-${n}`);
  if (!li) return;
  li.scrollIntoView({
    block: "nearest",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });
  li.focus({ preventScroll: true });
}

function sourcesList(passages, cited = [], title) {
  return h(
    "section",
    {},
    h("h2", { class: "sources-title" }, title),
    h(
      "ol",
      { class: "sources" },
      passages.map((p) => {
        const used = cited.includes(p.rank);
        return h(
          "li",
          { id: `src-${p.rank}`, tabindex: "-1", class: used ? "used" : "" },
          h(
            "div",
            { class: "src-meta" },
            h("span", { class: "num" }, String(p.rank)),
            h("span", { class: "where" }, p.heading),
            h("span", { class: "file" }, p.file),
            used && h("span", { class: "used-tag" }, "Used in the answer"),
          ),
          h("p", { class: "src-text" }, marked(p.text, p.highlights)),
        );
      }),
    ),
  );
}

function skeleton(label) {
  return [
    h("p", { class: "status" }, label),
    h(
      "div",
      { class: "skel", "aria-hidden": "true" },
      h("div", { class: "bar w1" }),
      h("div", { class: "bar w2" }),
      h("div", { class: "bar w3" }),
    ),
  ];
}

const DECLINE_TEXT = {
  no_match:
    "No passage in the notes matches your question closely enough to answer it.",
  not_in_notes:
    "Some passages look related, but none of them answers the question.",
  uncited: "The answer couldn't be tied to a passage, so it was withheld.",
};

function renderDeclined(res) {
  el.result.replaceChildren(
    h(
      "div",
      { class: "verdict" },
      h("h2", {}, "The notes don't cover this."),
      h("p", {}, DECLINE_TEXT[res.reason] || DECLINE_TEXT.no_match),
      h("p", {}, "Try different words, or ask whoever maintains these notes."),
    ),
    res.passages.length
      ? sourcesList(
          res.passages,
          [],
          "Closest notes (these do not answer the question)",
        )
      : null,
  );
}

function renderError(err, retry) {
  const text =
    err.status === 429 ? err.message : err.message || "Something went wrong.";
  el.result.replaceChildren(
    h(
      "div",
      { class: "problem" },
      h("h2", {}, "Couldn't get an answer."),
      h("p", { role: "alert" }, text),
      err.status === 429
        ? null
        : h(
            "button",
            { type: "button", class: "primary", onclick: retry },
            "Try again",
          ),
    ),
  );
}

function setBusy(on) {
  busy = on;
  el.result.setAttribute("aria-busy", String(on));
  el.go.textContent = on ? "Cancel" : "Ask";
  el.go.disabled = !on && el.q.value.trim().length < 2;
}

function updateCount() {
  const left = (config?.maxQuestion || 300) - el.q.value.length;
  el.count.textContent = left <= 50 ? `${left} characters left` : "";
  if (!busy) el.go.disabled = el.q.value.trim().length < 2;
}

async function submit() {
  const question = el.q.value.replace(/\s+/g, " ").trim();
  if (busy || question.length < 2) return;
  lastQuestion = question;
  el.suggestions.hidden = true;
  controller = new AbortController();
  const { signal } = controller;
  const m = mode();
  setBusy(true);
  el.result.replaceChildren(...skeleton("Searching the notes…"));

  try {
    const found = await api("/api/search", { question, mode: m }, signal);
    if (!found.relevant) {
      renderDeclined({ reason: "no_match", passages: found.passages });
      return;
    }

    el.result.replaceChildren(
      ...skeleton(
        `Writing an answer from ${found.passages.length} ${found.passages.length === 1 ? "passage" : "passages"}…`,
      ),
      sourcesList(found.passages, [], "Found in the notes"),
    );
    const res = await api("/api/ask", { question, mode: m }, signal);
    if (res.status === "answered") {
      el.result.replaceChildren(
        answerWithCitations(res.answer),
        sourcesList(res.passages, res.cited, "Sources"),
      );
    } else {
      renderDeclined(res);
    }
  } catch (err) {
    if (err.name === "AbortError") {
      el.result.replaceChildren(
        h("p", { class: "status" }, "Stopped. Ask again whenever you like."),
      );
    } else if (err.status === 401) {
      showLogin("Your session ended. Enter the access code to continue.");
    } else {
      renderError(err, submit);
    }
  } finally {
    setBusy(false);
    controller = null;
    if (el.compare.open) runCompare();
  }
}

async function runCompare() {
  if (!lastQuestion) {
    el.compareBody.replaceChildren(
      h("p", { class: "meta" }, "Ask a question first, then compare."),
    );
    return;
  }
  el.compareBody.replaceChildren(h("p", { class: "meta" }, "Comparing…"));
  const [kw, em] = await Promise.allSettled([
    api("/api/search", { question: lastQuestion, mode: "keyword" }),
    api("/api/search", { question: lastQuestion, mode: "embeddings" }),
  ]);
  const key = (p) => `${p.file}|${p.heading}`;
  const keysOf = (r) =>
    new Set(r.status === "fulfilled" ? r.value.passages.map(key) : []);
  const column = (title, r, other) => {
    if (r.status === "rejected")
      return h(
        "div",
        {},
        h("h3", {}, title),
        h("p", { class: "meta" }, r.reason.message),
      );
    return h(
      "div",
      {},
      h("h3", {}, title),
      h(
        "ol",
        {},
        r.value.passages.map((p) =>
          h(
            "li",
            {},
            h("strong", {}, p.heading),
            " ",
            h("span", { class: "file" }, p.file),
            h(
              "div",
              { class: "meta" },
              `score ${p.score}${other.has(key(p)) ? ", also in the other list" : ""}`,
            ),
          ),
        ),
      ),
      r.value.relevant
        ? null
        : h(
            "p",
            { class: "meta" },
            "Nothing passed the relevance check; these are the closest.",
          ),
    );
  };
  el.compareBody.replaceChildren(
    h(
      "div",
      { class: "cols" },
      column("Keyword", kw, keysOf(em)),
      column("Meaning", em, keysOf(kw)),
    ),
  );
}

el.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  el.loginError.textContent = "";
  try {
    await api("/api/login", { code: el.code.value });
    await enter();
    if (lastQuestion) submit();
  } catch (err) {
    el.loginError.textContent = err.message;
    el.code.select();
  }
});

el.signout.addEventListener("click", async () => {
  try {
    await api("/api/logout", {});
  } catch {
    /* already gone */
  }
  el.result.replaceChildren();
  el.q.value = "";
  lastQuestion = "";
  showLogin();
});

el.go.addEventListener("click", () => (busy ? controller?.abort() : submit()));
el.q.addEventListener("input", updateCount);
el.q.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (!busy) submit();
  }
  if (e.key === "Escape") {
    el.q.value = "";
    updateCount();
  }
});
document.addEventListener("keydown", (e) => {
  if (
    e.key === "/" &&
    !el.app.hidden &&
    !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)
  ) {
    e.preventDefault();
    el.q.focus();
  }
});
document
  .getElementById("ask-form")
  .addEventListener("submit", (e) => e.preventDefault());
el.compare.addEventListener("toggle", () => {
  if (el.compare.open) runCompare();
});

(async function boot() {
  try {
    const me = await api("/api/me");
    if (me.authRequired && !me.authenticated) showLogin();
    else await enter();
  } catch {
    el.fatal.hidden = false;
    el.fatal.textContent =
      "Can't reach the server. Check that it is running, then reload.";
  }
})();