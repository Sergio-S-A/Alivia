import { databaseUrl } from '../src/infra/config.ts';
import { connect } from '../src/infra/database.ts';
import { migrate } from '../src/infra/migrate.ts';

const target = databaseUrl.safeParse(process.env.ALIVIA_DATABASE_URL);
if (!target.success) throw new Error('Configura ALIVIA_DATABASE_URL.');
const pool = connect(target.data);
try {
  await migrate(pool);
  console.log('Migraciones y catálogos verificados en PostgreSQL 16.');
} finally {
  await pool.end();
}
