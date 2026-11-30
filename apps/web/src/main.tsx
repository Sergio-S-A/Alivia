import React from 'react';
import './measurement';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './alivia-theme.css';
import './styles.css';
import './workspace.css';
import './community.css';
import './admin.css';
import App from './App';
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);

if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/alivia-offline-worker.js').catch(() => {
      // The online application is available even when the browser declines offline storage.
    });
  }, { once: true });
}
