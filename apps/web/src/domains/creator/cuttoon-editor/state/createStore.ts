import { useSyncExternalStore } from "react";

export type StoreListener = () => void;

export interface Store<S> {
  readonly getState: () => S;
  readonly setState: (updater: S | ((prev: S) => S)) => void;
  readonly subscribe: (listener: StoreListener) => () => void;
}

export function createStore<S>(initialState: S): Store<S> {
  let state = initialState;
  const listeners = new Set<StoreListener>();

  function getState(): S {
    return state;
  }

  function setState(updater: S | ((prev: S) => S)): void {
    const next = typeof updater === "function"
      ? (updater as (prev: S) => S)(state)
      : updater;
    if (Object.is(next, state)) return;
    state = next;
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function subscribe(listener: StoreListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return { getState, setState, subscribe };
}

export function shallowEqual<T extends Record<string, unknown>>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !Object.is(a[key], b[key])) {
      return false;
    }
  }
  return true;
}

export interface SubscribableStore<S> {
  readonly getState: () => S;
  readonly subscribe: (listener: StoreListener) => () => void;
}

export function useStoreSelector<S, T>(
  store: SubscribableStore<S>,
  selector: (state: S) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  let cached: { readonly hasValue: boolean; value?: T } = { hasValue: false };

  return useSyncExternalStore(
    store.subscribe,
    () => {
      const next = selector(store.getState());
      if (cached.hasValue && isEqual(cached.value as T, next)) {
        return cached.value as T;
      }
      cached = { hasValue: true, value: next };
      return next;
    },
    () => selector(store.getState()),
  );
}
