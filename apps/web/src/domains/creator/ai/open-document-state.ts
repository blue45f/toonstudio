/**
 * 열어 둔 원고마다 하나씩 두는 메모리 상태.
 *
 * - 창을 닫았다 열어도, 메뉴와 AI 어시스트 어느 쪽에서 열어도 같은 값을 본다.
 * - 원고를 닫으면 값도 사라진다. 저장하지 않은 새 원고는 `documentKey`가 누구에게나 같아서, 열쇠 글자로 기억하면
 *   같은 탭에서 다음에 로그인한 사람에게 앞사람의 글이 보인다. 그래서 열어 둔 원고 객체에 묶는다.
 * - 원고 밖에서 연 창은 이어 줄 원고가 없어 그 창 안에서만 기억한다.
 */
import { useContext, useState, useSyncExternalStore } from "react";

import { StudioDocumentRuntimeContext, type StudioDocumentRuntimeLifecycle } from "../studio-router/studio-document-runtime-context";

function createStore<T>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update: (change: (current: T) => T) => {
      const next = change(state);
      if (next === state) return;
      state = next;
      for (const listener of listeners) listener();
    },
  };
}

type Store<T> = ReturnType<typeof createStore<T>>;

export function createOpenDocumentState<T>() {
  const stores = new WeakMap<StudioDocumentRuntimeLifecycle, Store<T>>();
  const storeOf = (openDocument: StudioDocumentRuntimeLifecycle, windowStore: Store<T>): Store<T> => {
    const store = stores.get(openDocument) ?? windowStore;
    stores.set(openDocument, store);
    return store;
  };
  return function useOpenDocumentState(initial: () => T) {
    const openDocument = useContext(StudioDocumentRuntimeContext);
    const [windowStore] = useState(() => createStore(initial()));
    const store = openDocument ? storeOf(openDocument, windowStore) : windowStore;
    return [useSyncExternalStore(store.subscribe, store.read, store.read), store.update] as const;
  };
}
