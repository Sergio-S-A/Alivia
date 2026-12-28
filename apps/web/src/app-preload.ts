let storageReady: Promise<void> | undefined;
let appShellModule: Promise<typeof import('./AppShell')> | undefined;

export function ensureOperationalStorage() {
  if (!storageReady) {
    storageReady = Promise.all([import('./operational-storage'), import('./command-recovery')])
      .then(
        async ([
          { initializeOperationalStorage, operationalStorage },
          { configureCommandStorage },
        ]) => {
          await initializeOperationalStorage();
          configureCommandStorage(operationalStorage);
        },
      )
      .catch((error: unknown) => {
        storageReady = undefined;
        throw error;
      });
  }
  return storageReady;
}

export function loadAppShell() {
  if (!appShellModule) {
    appShellModule = import('./AppShell').catch((error: unknown) => {
      appShellModule = undefined;
      throw error;
    });
  }
  return appShellModule;
}

export function preloadAppWorkspace() {
  return Promise.all([ensureOperationalStorage(), loadAppShell()]);
}
