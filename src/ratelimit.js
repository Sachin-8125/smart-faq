export class RateLimiter {
  constructor({ limit, windowMs, now = Date.now }) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.map = new Map();
  }

  #fresh(key) {
    const cutoff = this.now() - this.windowMs;
    const arr = (this.map.get(key) || []).filter((t) => t > cutoff);
    if (arr.length) this.map.set(key, arr);
    else this.map.delete(key);
    return arr;
  }

  check(key) {
    const arr = this.#fresh(key);
    if (arr.length < this.limit) return { ok: true };
    return {
      ok: false,
      retryAfter: Math.max(
        1,
        Math.ceil((arr[0] + this.windowMs - this.now()) / 1000),
      ),
    };
  }

  hit(key) {
    const arr = this.#fresh(key);
    arr.push(this.now());
    this.map.set(key, arr);
  }

  take(key) {
    const r = this.check(key);
    if (r.ok) this.hit(key);
    return r;
  }

  prune() {
    for (const k of [...this.map.keys()]) this.#fresh(k);
  }
}