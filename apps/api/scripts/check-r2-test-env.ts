const {
  ALIVIA_TEST_S3_ENDPOINT,
  ALIVIA_TEST_S3_BUCKET,
  ALIVIA_TEST_S3_ACCESS_KEY_ID,
  ALIVIA_TEST_S3_SECRET_ACCESS_KEY,
} = process.env;

function validateEnvironment(): string | undefined {
  if (
    !ALIVIA_TEST_S3_ENDPOINT ||
    !ALIVIA_TEST_S3_BUCKET ||
    !ALIVIA_TEST_S3_ACCESS_KEY_ID ||
    !ALIVIA_TEST_S3_SECRET_ACCESS_KEY
  ) {
    return 'Configura las cuatro variables ALIVIA_TEST_S3_* del bucket privado de pruebas.';
  }

  const endpoint = URL.parse(ALIVIA_TEST_S3_ENDPOINT);
  const accountHost = /^[a-f0-9]{32}(?:\.[a-z0-9-]+)?\.r2\.cloudflarestorage\.com$/i;
  if (
    endpoint?.protocol !== 'https:' ||
    !accountHost.test(endpoint.hostname) ||
    endpoint.port ||
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== '/' ||
    endpoint.search ||
    endpoint.hash
  ) {
    return 'test:r2 requiere el endpoint HTTPS oficial de la cuenta de Cloudflare R2.';
  }
}

const error = validateEnvironment();
if (error) {
  console.error(error);
  process.exitCode = 1;
}
