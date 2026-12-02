import { preparePublicDemo } from '../apps/api/src/public-demo.mjs';
import { prepareCleanProduction } from '../apps/api/src/production-bootstrap.mjs';

if (process.env.RETO21_LOCAL_TEAM_DEMO === 'true') {
  if (
    process.env.RETO21_PUBLIC_DEMO !== 'true' ||
    process.env.RETO21_MODE !== 'operation' ||
    !process.env.RETO21_DATA_DIR
  )
    throw new Error(
      'La demo pública requiere RETO21_PUBLIC_DEMO=true, RETO21_MODE=operation y su propio RETO21_DATA_DIR.',
    );
  const result = preparePublicDemo(process.env.RETO21_DATA_DIR);
  console.log(
    `Demostración pública ${result.created ? 'preparada' : 'recuperada'}: ${result.users} cuentas con datos sintéticos.`,
  );
} else {
  if (process.env.RETO21_MODE !== 'operation' || !process.env.RETO21_DATA_DIR)
    throw new Error('El arranque operativo requiere RETO21_MODE=operation y RETO21_DATA_DIR.');
  delete process.env.RETO21_PUBLIC_DEMO;
  const result = prepareCleanProduction(process.env.RETO21_DATA_DIR, { replacePublicDemo: true });
  console.log(
    `Base operativa ${result.created ? 'inicializada limpia' : 'recuperada'}: ${result.users} cuenta(s) registrada(s).`,
  );
}

await import('../apps/api/src/index.mjs');
