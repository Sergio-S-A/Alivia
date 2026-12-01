import { username, adminPassword } from '@alivia/contracts/api';
import { z } from 'zod';
import { databaseUrl } from '../src/infra/config.ts';
import { connect, transaction } from '../src/infra/database.ts';
import { bootstrapAdministrator } from '../src/modules/identity/repository.ts';

const settings = z
  .object({
    ALIVIA_DATABASE_URL: databaseUrl,
    ALIVIA_ADMIN_NAME: z.string().trim().min(1).max(180),
    ALIVIA_ADMIN_USERNAME: username,
    ALIVIA_ADMIN_PASSWORD: adminPassword,
  })
  .safeParse(process.env);
if (!settings.success)
  throw new Error(
    'Configura ALIVIA_DATABASE_URL, ALIVIA_ADMIN_NAME, ALIVIA_ADMIN_USERNAME y ALIVIA_ADMIN_PASSWORD.',
  );
const input = settings.data,
  pool = connect(input.ALIVIA_DATABASE_URL);
try {
  await transaction(pool, (db) =>
    bootstrapAdministrator(db, {
      name: input.ALIVIA_ADMIN_NAME,
      username: input.ALIVIA_ADMIN_USERNAME,
      password: input.ALIVIA_ADMIN_PASSWORD,
    }),
  );
  console.log('Administración provisionada.');
} finally {
  await pool.end();
}
