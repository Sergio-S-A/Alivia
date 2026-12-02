import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeSqliteReview } from '../test/fixtures/sqlite-review.mjs';

const parent = '.local/sqlite-rehearsals';
mkdirSync(parent, { recursive: true, mode: 0o700 });
const directory = mkdtempSync(join(parent, 'review-'));
const { snapshot } = await makeSqliteReview(directory);
const script = new URL('./import-sqlite.mjs', import.meta.url);
console.log('Respaldo sintético · ' + snapshot);
const result = spawnSync(process.execPath, [fileURLToPath(script), 'plan', snapshot], {
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
