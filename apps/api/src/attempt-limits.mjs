export class AttemptLimits {
  #attempts = new Map();
  #maxEntries;

  constructor(maxEntries = 10_000) {
    this.#maxEntries = maxEntries;
  }

  current(key, now) {
    const attempt = this.#attempts.get(key);
    if (attempt && attempt.until <= now) {
      this.#attempts.delete(key);
      return undefined;
    }
    return attempt;
  }

  record(key, now, duration) {
    const attempt = this.current(key, now);
    if (!attempt && this.#attempts.size >= this.#maxEntries) {
      this.removeExpired(now);
      while (this.#attempts.size >= this.#maxEntries) {
        this.#attempts.delete(this.#attempts.keys().next().value);
      }
    }
    if (attempt) this.#attempts.delete(key);
    this.#attempts.set(key, {
      count: (attempt?.count ?? 0) + 1,
      until: attempt?.until ?? now + duration,
    });
  }

  clear(key) {
    this.#attempts.delete(key);
  }

  removeExpired(now) {
    for (const [key, attempt] of this.#attempts)
      if (attempt.until <= now) this.#attempts.delete(key);
  }
}
