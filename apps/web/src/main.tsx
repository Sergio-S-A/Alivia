import React from 'react';
import './measurement';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './alivia-theme.css';
import './styles.css';
import './workspace.css';
import './community.css';
import './admin.css';
import App from './App';
import { configureNavigation } from './ui';
import { configureCommandStorage } from './command-recovery';
import { initializeOperationalStorage, operationalStorage } from './operational-storage';

const router = createBrowserRouter([{ path: '*', element: <App /> }]);
configureNavigation((path, replace) => {
  void router.navigate(path, { replace });
});
void initializeOperationalStorage().then(() => {
  configureCommandStorage(operationalStorage);
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <RouterProvider router={router} />
    </React.StrictMode>,
  );
});

if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener(
    'load',
    () => {
      void navigator.serviceWorker.register('/alivia-offline-worker.js').catch(() => {
        // The online application is available even when the browser declines offline storage.
      });
    },
    { once: true },
  );
}
