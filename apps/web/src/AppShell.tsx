import { useEffect } from 'react';
import { BrowserRouter, useLocation, useNavigate } from 'react-router';
import App from './App';
import { configureNavigation, notifyLocation } from './navigation';

function RouterBridge() {
  const routerNavigate = useNavigate();
  const { pathname, search } = useLocation();

  useEffect(() => {
    configureNavigation((path, replace) => {
      if (path === '/') {
        window.history[replace ? 'replaceState' : 'pushState']({}, '', '/');
        notifyLocation();
        return;
      }
      void routerNavigate(path, { replace });
    });
    return () => configureNavigation(undefined);
  }, [routerNavigate]);

  useEffect(() => {
    notifyLocation();
  }, [pathname, search]);

  return <App />;
}

export default function AppShell() {
  return (
    <BrowserRouter>
      <RouterBridge />
    </BrowserRouter>
  );
}
