import type { MouseEvent, ReactNode } from 'react';
import { emergencyLink } from './emergency-context';

let routerNavigate: ((path: string, replace: boolean) => void) | undefined;
const listeners = new Set<() => void>();
let popstateBound = false;

export function notifyLocation() {
  for (const listener of listeners) listener();
}

export function subscribeLocation(listener: () => void) {
  if (!popstateBound && typeof window !== 'undefined') {
    window.addEventListener('popstate', notifyLocation);
    popstateBound = true;
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLocationRoute() {
  return typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search;
}

export function configureNavigation(go?: (path: string, replace: boolean) => void) {
  routerNavigate = go;
}

export function navigate(path: string, replace = false) {
  if (routerNavigate) {
    routerNavigate(path, replace);
    notifyLocation();
  } else {
    window.history[replace ? 'replaceState' : 'pushState']({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}

export function Link({
  to,
  children,
  className = '',
  onClick,
  ...props
}: {
  to: string;
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  title?: string;
  'aria-label'?: string;
  'aria-current'?: 'page' | 'location';
}) {
  to = emergencyLink(to);
  function click(e: MouseEvent<HTMLAnchorElement>) {
    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      navigate(to);
      onClick?.();
    }
  }
  return (
    <a href={to} className={className} onClick={click} {...props}>
      {children}
    </a>
  );
}
