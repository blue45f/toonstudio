/**
 * 광장 연결(스트림·온라인·화면 보임)을 바깥 저장소 하나로 모은다.
 *
 * `useStudioEcosystemStream`은 카페·권한 등 모든 생태계 사건마다 부른 컴포넌트를 다시 그린다.
 * 그래서 그 훅은 화면에 아무것도 그리지 않는 `PlazaStreamBridge` 안에서만 부르고(셸이 한 번 렌더한다),
 * 다리가 `plaza.*` 사건만 걸러 이 저장소로 넘긴다. 셸·데이터 훅은 이 저장소의 이산 값만 구독하므로
 * 광장 밖 사건에는 다시 그려지지 않는다. 다리가 없으면 스트림 상태가 연결되지 않은 채로 남아 30초 폴링으로 간다.
 */

import { useEffect, useSyncExternalStore } from "react";

import { useStudioEcosystemStream } from "@/platform/use-studio-ecosystem-stream";
import type { EcosystemStreamEvent, EcosystemStreamStatus } from "@/platform/use-studio-ecosystem-stream";

export interface PlazaConnectionState {
  readonly streamStatus: EcosystemStreamStatus;
  readonly online: boolean;
  readonly visible: boolean;
  /** plaza.* 사건만, 새것이 앞. */
  readonly events: readonly EcosystemStreamEvent[];
}

const MAX_EVENTS = 30;

function readOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

function readVisible(): boolean {
  return typeof document === "undefined" ? true : document.visibilityState !== "hidden";
}

let state: PlazaConnectionState = {
  streamStatus: "reconnecting",
  online: readOnline(),
  visible: readVisible(),
  events: [],
};
const listeners = new Set<() => void>();

function setState(patch: Partial<PlazaConnectionState>): void {
  const next = { ...state, ...patch };
  if (
    next.streamStatus === state.streamStatus
    && next.online === state.online
    && next.visible === state.visible
    && next.events === state.events
  ) {
    return;
  }
  state = next;
  for (const listener of listeners) listener();
}

export function subscribePlazaConnection(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPlazaConnection(): PlazaConnectionState {
  return state;
}

export function isPlazaEvent(event: EcosystemStreamEvent): boolean {
  return event.type.startsWith("plaza.");
}

/** 스트림 훅의 값(새것이 앞)에서 plaza 사건만 골라 저장소에 넣는다. 사건 id 목록이 같으면 그대로 둔다. */
export function publishPlazaStream(status: EcosystemStreamStatus, events: readonly EcosystemStreamEvent[]): void {
  const plaza = events.filter(isPlazaEvent).slice(0, MAX_EVENTS);
  const same = plaza.length === state.events.length && plaza.every((event, i) => event.id === state.events[i]?.id);
  setState({ streamStatus: status, events: same ? state.events : plaza });
}

/** 시험·패널 해제용. */
export function resetPlazaConnection(): void {
  state = { streamStatus: "reconnecting", online: readOnline(), visible: readVisible(), events: [] };
  for (const listener of listeners) listener();
}

/**
 * 생태계 스트림을 한 번만 열고 plaza 사건만 저장소로 넘기는 다리. 아무것도 그리지 않는다.
 * 셸이 광장 안에 한 번 렌더한다(이 컴포넌트만 모든 생태계 사건에 다시 그려진다).
 */
export function PlazaStreamBridge(): null {
  const { status, events } = useStudioEcosystemStream(true);
  useEffect(() => {
    publishPlazaStream(status, events);
  }, [status, events]);
  useEffect(
    () => () => {
      setState({ streamStatus: "reconnecting" });
    },
    [],
  );
  return null;
}

/** online·visibilitychange 를 저장소에 반영하고, 연결 상태를 구독한다. */
export function usePlazaConnection(): PlazaConnectionState {
  useEffect(() => {
    const sync = () => setState({ online: readOnline(), visible: readVisible() });
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return useSyncExternalStore(subscribePlazaConnection, getPlazaConnection, getPlazaConnection);
}

/**
 * 새로 들어온 plaza 사건마다 `onEvent`를 부른다(React 밖 구독 — 부른 쪽을 다시 그리지 않는다).
 * 구독을 시작한 때 이미 있던 사건은 넘기지 않는다.
 */
export function watchPlazaEvents(onEvent: (event: EcosystemStreamEvent) => void): () => void {
  const seen = new Set(state.events.map((event) => event.id));
  let lastEvents = state.events;
  return subscribePlazaConnection(() => {
    if (state.events === lastEvents) return;
    lastEvents = state.events;
    const fresh = state.events.filter((event) => !seen.has(event.id));
    for (const event of fresh) seen.add(event.id);
    // 오래된 것부터 차례로.
    for (let i = fresh.length - 1; i >= 0; i -= 1) onEvent(fresh[i]);
  });
}

/** 재조회 일정이 따르는 연결 입력. */
export interface PlazaPollerControl {
  readonly request: () => void;
  readonly requestDebounced: () => void;
  readonly setPolling: (on: boolean) => void;
  readonly setVisible: (visible: boolean) => void;
  readonly stop: () => void;
}

function applyConnection(poller: PlazaPollerControl, current: PlazaConnectionState): void {
  poller.setVisible(current.visible);
  poller.setPolling(current.visible && current.streamStatus !== "connected");
}

/**
 * 읽기 일정(poller)을 연결 상태에 묶는다: 첫 진입 1회 · `types` 사건이 오면 300ms 디바운스 ·
 * 스트림이 끊긴 동안 30초 폴링 · 숨으면 멈춤 · 다시 보이면 1회. 부른 컴포넌트를 다시 그리지 않는다.
 */
export function usePlazaPollerWiring(poller: PlazaPollerControl, types: readonly string[]): void {
  const typeKey = types.join("|");
  useEffect(() => {
    const wanted = new Set(typeKey.split("|"));
    poller.request();
    applyConnection(poller, getPlazaConnection());
    const stopEvents = watchPlazaEvents((event) => {
      if (wanted.has(event.type)) poller.requestDebounced();
    });
    const stopConnection = subscribePlazaConnection(() => applyConnection(poller, getPlazaConnection()));
    return () => {
      stopEvents();
      stopConnection();
      poller.stop();
    };
  }, [poller, typeKey]);
}
