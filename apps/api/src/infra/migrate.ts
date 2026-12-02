import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { transaction, type Pool } from './database.ts';
import { seedCatalog } from '../modules/territory/repository.ts';

const migrations = new URL('../../migrations/', import.meta.url);

export async function migrate(pool: Pool) {
  await transaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(16223301)');
    const {
      rows: [server],
    } = await db.query<{ version: number }>(
      "SELECT current_setting('server_version_num')::int AS version",
    );
    if (Math.floor(server.version / 10000) < 16)
      throw new Error('Alivía requiere PostgreSQL 16 o superior.');
    await db.query(`CREATE TABLE IF NOT EXISTS public.alivia_migrations
      (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    for (const name of (await readdir(migrations))
      .filter((file) => /^\d{4}_[a-z_]+\.sql$/.test(file))
      .sort()) {
      const source = await readFile(new URL(name, migrations), 'utf8');
      const checksum = createHash('sha256').update(source).digest('hex');
      const {
        rows: [applied],
      } = await db.query<{ checksum: string }>(
        'SELECT checksum FROM public.alivia_migrations WHERE name=$1',
        [name],
      );
      if (applied && applied.checksum !== checksum)
        throw new Error(`La migración ${name} difiere de la versión aplicada.`);
      if (applied) continue;
      await db.query(source);
      await db.query('INSERT INTO public.alivia_migrations(name,checksum) VALUES ($1,$2)', [
        name,
        checksum,
      ]);
    }
    await seedCatalog(db);
  });
}
