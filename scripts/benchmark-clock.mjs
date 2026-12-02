// Isolated measurement only: domain expiry must see the same instant before/after.
// performance.now() and timers remain real. Never imported by the application.
if (process.env.ALIVIA_BENCHMARK_NOW) {
  const instant = Number(process.env.ALIVIA_BENCHMARK_NOW),
    RealDate = Date;
  if (!Number.isFinite(instant)) throw new Error('Instante de medición inválido.');
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [instant]));
    }
    static now() {
      return instant;
    }
  };
}
