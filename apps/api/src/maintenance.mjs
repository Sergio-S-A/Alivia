import { join } from 'node:path';
import { writeBackupManifest } from './recovery.mjs';

export function startMaintenance(
  store,
  { backupDirectory, backupMinutes = 60, intervalMs = 60000, onMaintenance } = {},
) {
  if (!Number.isFinite(backupMinutes) || backupMinutes < 1 || backupMinutes > 10080)
    throw new Error('Intervalo de respaldo inválido.');
  let backingUp = false,
    lastBackup = 0,
    running = null;
  const status = { lastRun: null, lastBackup: null, failure: null };
  const run = async () => {
    try {
      store.integrity();
      store.pruneExpiredCommands?.();
      onMaintenance?.();
      status.lastRun = new Date().toISOString();
      if (backupDirectory && !backingUp && Date.now() - lastBackup >= backupMinutes * 60000) {
        backingUp = true;
        try {
          const path = await store.backup(join(backupDirectory, `state-${Date.now()}.sqlite`));
          writeBackupManifest(path);
          lastBackup = Date.now();
          status.lastBackup = new Date().toISOString();
        } finally {
          backingUp = false;
        }
      }
      status.failure = null;
    } catch (error) {
      status.failure = { at: new Date().toISOString(), code: error.code ?? 'MAINTENANCE_FAILED' };
      console.error(JSON.stringify({ event: 'maintenance_failed', ...status.failure }));
    }
  };
  const tick = () =>
    running ??
    (running = run().finally(() => {
      running = null;
    }));
  const timer = setInterval(() => {
    void tick();
  }, intervalMs);
  timer.unref();
  return {
    status,
    tick,
    stop: async () => {
      clearInterval(timer);
      await running;
    },
  };
}
