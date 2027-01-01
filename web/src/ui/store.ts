import { useSyncExternalStore } from 'react';

/** One value outside React that a component can follow. */
export function store<T>(start: T) {
  let value = start;
  const listeners = new Set<() => void>();
  const follow = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    get: () => value,
    set(next: T) {
      value = next;
      for (const listener of listeners) listener();
    },
    use: () => useSyncExternalStore(follow, () => value),
  };
}
