export class AttemptLimits {
  #attempts = new Map();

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
    this.#attempts.set(key, { count: (attempt?.count ?? 0) + 1, until: attempt?.until ?? now + duration });
  }

  clear(key) { this.#attempts.delete(key); }

  removeExpired(now) {
    for (const [key, attempt] of this.#attempts)
      if (attempt.until <= now) this.#attempts.delete(key);
  }
}
