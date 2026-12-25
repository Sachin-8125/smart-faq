const STOP = new Set(
  (
    "a an and are as at be been but by can could did do does for from get go had has have how i if in is it its " +
    "me much many my of on or our s should so than that the their them then there these they this to up us was we " +
    "were what when where which who whom why will with would you your about into any some there"
  ).split(" "),
);

const WORD = /[\p{L}\p{N}]+/gu;

export function stem(w) {
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("sses")) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3)
    w = w.slice(0, -1);
  if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
  if (w.endsWith("ment") && w.length > 7) w = w.slice(0, -4); // reimbursement
  if (w.endsWith("e") && w.length > 3) w = w.slice(0, -1); // reimburse
  if (/([^aeiou])\1$/.test(w) && w.length > 3) w = w.slice(0, -1); // run
  return w;
}

export function tokenize(text) {
  const out = [];
  for (const m of text.toLowerCase().matchAll(WORD)) {
    const raw = m[0];
    if (raw.length < 2 || STOP.has(raw)) continue;
    out.push({ stem: stem(raw), start: m.index, end: m.index + raw.length });
  }
  return out;
}

export class KeywordIndex {
  constructor(chunks, { k1 = 1.5, b = 0.75 } = {}) {
    this.chunks = chunks;
    this.k1 = k1;
    this.b = b;
    this.df = new Map();
    this.docs = chunks.map((c) => {
      const head = tokenize(c.heading).map((t) => t.stem);
      const body = tokenize(c.text).map((t) => t.stem);
      const terms = [...head, ...head, ...body]; // headings count double
      const tf = new Map();
      for (const t of terms) tf.set(t, (tf.get(t) || 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
      return { tf, len: terms.length };
    });
    this.avgLen =
      this.docs.reduce((s, d) => s + d.len, 0) / Math.max(1, this.docs.length);
  }

  queryStems(query) {
    return [...new Set(tokenize(query).map((t) => t.stem))];
  }

  search(query, k = 4) {
    const qStems = this.queryStems(query);
    if (!qStems.length) return { hits: [], qStems };
    const N = this.docs.length;
    const hits = [];
    this.docs.forEach((d, i) => {
      let score = 0;
      const matched = [];
      for (const t of qStems) {
        const f = d.tf.get(t);
        if (!f) continue;
        matched.push(t);
        const df = this.df.get(t) || 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        score +=
          idf *
          ((f * (this.k1 + 1)) /
            (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avgLen)));
      }
      if (score > 0)
        hits.push({
          chunk: this.chunks[i],
          score,
          matched,
          coverage: matched.length / qStems.length,
        });
    });
    hits.sort((a, b) => b.score - a.score);
    return { hits: hits.slice(0, k), qStems };
  }
}

export function highlights(text, qStems) {
  const set = new Set(qStems);
  return tokenize(text)
    .filter((t) => set.has(t.stem))
    .map((t) => [t.start, t.end]);
}