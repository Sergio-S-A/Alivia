import { PageLoadError } from './PageRecovery';
import { createElement, lazy, type ComponentType } from 'react';

const pages = new Map<string, { component?: unknown; pending?: Promise<unknown> }>();
// Resolve the requested page alongside its data, before showing it. This avoids
// a second network waterfall and React's fallback delay on every first visit.
export function deferredPage<P extends object>(
  name: string,
  load: () => Promise<ComponentType<P>>,
) {
  if (!pages.has(name)) pages.set(name, {});
  const entry = pages.get(name)!;
  const preload = () =>
    (entry.pending ??= load()
      .then((component) => {
        entry.component = component;
        return component;
      })
      .catch(() => {
        entry.pending = undefined;
        throw new PageLoadError();
      })) as Promise<ComponentType<P>>;
  const Lazy = lazy(() => preload().then((component) => ({ default: component })));
  function Page(props: P) {
    return createElement((entry.component as ComponentType<P> | undefined) ?? Lazy, props);
  }
  Page.preload = preload;
  return Page;
}
