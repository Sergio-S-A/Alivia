/* global document */
import { prepareEvidence } from './evidence-browser.mjs';

const form = document.querySelector('form');
const output = document.querySelector('output');
const button = form.querySelector('button');

async function api(path, body) {
  const response = await fetch(
    '/api/v2' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Request-ID': crypto.randomUUID() },
          body: JSON.stringify(body),
        }
      : {},
  );
  const json = await response.json();
  if (!response.ok) throw new Error(json.error);
  return json;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  button.disabled = true;
  output.textContent = 'Preparando el archivo…';
  try {
    const fields = new FormData(form);
    const username = fields.get('username'),
      password = fields.get('password');
    if (username || password) await api('/auth/login', { username, password });
    const file = await prepareEvidence(fields.get('file'));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    const sha256 = Array.from(hash, (value) => value.toString(16).padStart(2, '0')).join('');
    const { id } = await api(
      '/dispatches/' + encodeURIComponent(fields.get('dispatchId')) + '/evidence',
      {
        name: file.name,
        mimeType: file.type,
        size: file.size,
        sha256,
      },
    );
    const signed = await api('/evidence/' + id + '/upload-url');
    const stored = await fetch(signed.url, { method: 'PUT', headers: signed.headers, body: file });
    if (!stored.ok) throw new Error('El almacenamiento rechazó el archivo.');
    output.textContent = 'Carga lista. Usa este ID en evidenceIds al guardar la recepción.\n' + id;
  } catch (error) {
    output.textContent = error.message;
  } finally {
    button.disabled = false;
    form.elements.password.value = '';
  }
});
