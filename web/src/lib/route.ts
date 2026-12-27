import { useSyncExternalStore } from 'react';

// Screens live in the address hash, so links, reloads and the Back button all work.
const routes = ['match', 'predict', 'chat', 'ask', 'admin', 'login', 'signup', 'account', 'alerts'] as const;
export type Route = typeof routes[number];

function watch(event: string, target: EventTarget) {
  return (changed: () => void) => {
    target.addEventListener(event, changed);
    return () => target.removeEventListener(event, changed);
  };
}
const watchHash = watch('hashchange', window);
const readHash = (): Route => routes.find((route) => route === location.hash.slice(1)) ?? 'match';
export const useRoute = () => useSyncExternalStore(watchHash, readHash);
export const goTo = (route: Route) => { location.hash = route; };

const wide = matchMedia('(min-width: 1024px)');
const watchWidth = watch('change', wide);
export const useDesktop = () => useSyncExternalStore(watchWidth, () => wide.matches);
