export function allowsRequestOrigin(req, origin, port) {
  const received = req.headers.origin;
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite === 'cross-site') return false;
  if (!received) return fetchSite !== 'same-site';
  if (received === origin) return true;
  const configured = new URL(origin);
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const localOrigins = [
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`,
    `http://[::1]:${port}`,
  ];
  // VS Code rewrites same-origin requests to localhost when forwarding a port.
  return (
    loopback &&
    configured.protocol === 'https:' &&
    fetchSite === 'same-origin' &&
    req.headers['x-forwarded-host'] === configured.host &&
    req.headers['x-forwarded-proto'] === 'https' &&
    localOrigins.includes(received) &&
    req.headers.host === new URL(received).host
  );
}
