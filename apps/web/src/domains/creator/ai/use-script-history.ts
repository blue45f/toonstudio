/**
 * 콘티 대본과 되돌리기 기록.
 *
 * 대본을 바꾸는 단추가 여러 패널에 흩어져 있고, 그중에는 대본 전체를 갈아 치우는 단추도 있다. 그래서 패널마다
 * 되돌리기를 두지 않고 대본을 가진 창이 한 번에 기억한다.
 * - 단추가 바꾸기 직전의 대본과, 그 뒤에 작가가 직접 고친 글을 차례로 되돌릴 수 있다.
 * - 같은 원고를 열어 둔 동안에는 창을 닫았다 열어도, 메뉴와 AI 어시스트 어느 쪽에서 열어도 이어진다.
 * - 원고를 닫으면 대본도 사라진다. 저장하지 않은 새 원고는 `documentKey`가 누구에게나 같아서, 열쇠 글자로 기억하면
 *   같은 탭에서 다음에 로그인한 사람에게 앞사람의 대본이 보인다. 그래서 열어 둔 원고 객체에 묶는다.
 */
import { useContext, useMemo, useState, useSyncExternalStore, type SetStateAction } from "react";

import { StudioDocumentRuntimeContext, type StudioDocumentRuntimeLifecycle } from "../studio-router/studio-document-runtime-context";

export type ScriptChange =
  | { readonly kind: "added"; readonly lines: number }
  | { readonly kind: "replaced" | "edited" | "undone" | "redone" };

interface ScriptStep {
  readonly script: string;
  /** 단추가 아니라 작가가 직접 고치기 직전의 대본이면 참이다. */
  readonly typed: boolean;
}

interface ScriptHistoryState {
  readonly script: string;
  readonly past: readonly ScriptStep[];
  readonly future: readonly ScriptStep[];
  /** 마지막 단추가 한 일. 그 뒤에 직접 고쳤으면 비운다. */
  readonly change: ScriptChange | null;
}

export interface ScriptHistory extends Pick<ScriptHistoryState, "script" | "change"> {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** 작가가 입력칸에서 직접 고칠 때 쓴다. 글자 단위 되돌리기는 입력칸이 맡는다. */
  readonly type: (next: string) => void;
  /** 단추가 대본을 바꿀 때 쓴다. 바꾸기 전 대본을 남긴다. */
  readonly apply: (next: SetStateAction<string>) => void;
  readonly undo: () => void;
  readonly redo: () => void;
}

const MAX_STEPS = 30;

const scriptLines = (script: string) => script.split("\n").map((line) => line.trim()).filter(Boolean);

function describeChange(previous: string, next: string): ScriptChange {
  const before = scriptLines(previous);
  const after = scriptLines(next);
  const added = after.length - before.length;
  if (added > 0 && before.every((line, index) => line === after[index])) return { kind: "added", lines: added };
  return { kind: before.some((line) => after.includes(line)) ? "edited" : "replaced" };
}

function typed(state: ScriptHistoryState, next: string): ScriptHistoryState {
  if (next === state.script) return state;
  // 단추로 바꾼 적이 없으면 입력칸의 되돌리기로 충분하다. 이어서 쓰는 글은 한 단계로 묶는다.
  const last = state.past.at(-1);
  const past = last && !last.typed ? [...state.past, { script: state.script, typed: true }] : state.past;
  return { script: next, past, future: [], change: null };
}

function applied(state: ScriptHistoryState, next: string): ScriptHistoryState {
  if (next === state.script) return state;
  return {
    script: next,
    past: [...state.past, { script: state.script, typed: false }].slice(-MAX_STEPS),
    future: [],
    change: describeChange(state.script, next),
  };
}

function undone(state: ScriptHistoryState): ScriptHistoryState {
  const step = state.past.at(-1);
  if (!step) return state;
  return {
    script: step.script,
    past: state.past.slice(0, -1),
    future: [...state.future, { script: state.script, typed: step.typed }],
    change: { kind: "undone" },
  };
}

function redone(state: ScriptHistoryState): ScriptHistoryState {
  const step = state.future.at(-1);
  if (!step) return state;
  return {
    script: step.script,
    past: [...state.past, { script: state.script, typed: step.typed }],
    future: state.future.slice(0, -1),
    change: { kind: "redone" },
  };
}

function createScriptStore(script: string) {
  let state: ScriptHistoryState = { script, past: [], future: [], change: null };
  const listeners = new Set<() => void>();
  return {
    read: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update: (change: (current: ScriptHistoryState) => ScriptHistoryState) => {
      const next = change(state);
      if (next === state) return;
      state = next;
      for (const listener of listeners) listener();
    },
  };
}

type ScriptStore = ReturnType<typeof createScriptStore>;

const documentStores = new WeakMap<StudioDocumentRuntimeLifecycle, ScriptStore>();

function documentStore(openDocument: StudioDocumentRuntimeLifecycle, script: string): ScriptStore {
  const store = documentStores.get(openDocument) ?? createScriptStore(script);
  documentStores.set(openDocument, store);
  return store;
}

export function useScriptHistory(exampleScript: string): ScriptHistory {
  const openDocument = useContext(StudioDocumentRuntimeContext);
  // 원고 밖에서 연 창은 이어 줄 원고가 없어 그 창 안에서만 기억한다.
  const [windowStore] = useState(() => createScriptStore(exampleScript));
  const store = openDocument ? documentStore(openDocument, exampleScript) : windowStore;
  const state = useSyncExternalStore(store.subscribe, store.read, store.read);
  const actions = useMemo(() => ({
    type: (next: string) => store.update((current) => typed(current, next)),
    apply: (next: SetStateAction<string>) =>
      store.update((current) => applied(current, typeof next === "function" ? next(current.script) : next)),
    undo: () => store.update(undone),
    redo: () => store.update(redone),
  }), [store]);
  return {
    ...actions,
    script: state.script,
    change: state.change,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
