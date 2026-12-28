import { useEffect, useState } from 'react';
import Login from './landing/Login';
import { homePathFor, SESSION_NOTICE_KEY } from './landing/home-path';
import { sessionMatchesGuidedAccess } from './landing/guided-access';
import { api } from './api';
import { clearReadCache } from './read-cache';
import { navigate } from './navigation';
import { preloadAppWorkspace } from './app-preload';
import type { User } from './types';

function consumeSessionNotice() {
  try {
    const expired = sessionStorage.getItem(SESSION_NOTICE_KEY) === '1';
    if (expired) sessionStorage.removeItem(SESSION_NOTICE_KEY);
    return expired;
  } catch {
    return false;
  }
}

export default function LoginRoute({ search }: { search: string }) {
  const [sessionNotice, setSessionNotice] = useState(consumeSessionNotice);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const controller = new AbortController();
    void api<{ user: User }>('/session', { signal: controller.signal })
      .then((session) => {
        if (controller.signal.aborted) return;
        if (sessionMatchesGuidedAccess(session.user, search, '/login')) {
          void preloadAppWorkspace().catch(() => {});
          navigate(homePathFor(session.user), true);
        }
      })
      .catch(() => {
        // 401 or offline: keep the login form ready without blocking the user.
      });
    return () => controller.abort();
  }, [search]);

  return (
    <>
      {sessionNotice && (
        <div className="connection-error" role="status">
          Tu sesión terminó. Inicia sesión para recuperar tus borradores y comprobar envíos.
        </div>
      )}
      <Login
        search={search}
        onLogin={async (user) => {
          clearReadCache();
          setSessionNotice(false);
          void preloadAppWorkspace().catch(() => {});
          if (user) {
            navigate(homePathFor(user), true);
            return;
          }
          const session = await api<{ user: User }>('/session');
          navigate(homePathFor(session.user), true);
        }}
      />
    </>
  );
}
