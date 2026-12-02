// Opt-in, local diagnostics for reproducible browser checks. No telemetry is sent.
if (new URLSearchParams(location.search).has('measure')) {
  let ready = 0;
  const sample = () => {
    if (!ready && document.querySelector('main h1')) ready = performance.now();
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    document.documentElement.dataset.measurement = JSON.stringify({
      readyMs: ready,
      width: innerWidth,
      height: innerHeight,
      resources: resources
        .filter((r) => r.name.startsWith(location.origin))
        .map((r) => ({
          path: new URL(r.name).pathname,
          startMs: r.startTime,
          durationMs: r.duration,
          bytes: r.encodedBodySize,
          decodedBytes: r.decodedBodySize,
          transferBytes: r.transferSize,
        })),
    });
  };
  const observer = new MutationObserver(sample);
  observer.observe(document.getElementById('root')!, { childList: true, subtree: true });
  window.addEventListener('load', sample);
}
export {};
