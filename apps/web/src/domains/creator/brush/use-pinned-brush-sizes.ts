import { useCallback, useSyncExternalStore } from "react";

import { createBrushSizePins, type BrushSizePins } from "./studio-pinned-brush-sizes";
import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { getAuthUserId, subscribeAuthSession } from "@/platform/auth-session-bridge";

const NAMESPACE = "studio-pinned-brush-sizes";
const guest = () => null;
const idle: BrushSizePins = { sizes: [], status: "loading" };
const serverSnapshot = () => idle;

function openPins(owner: string | null) {
  const key = owner === null ? "guest" : `user:${encodeURIComponent(owner)}`;
  return createBrushSizePins(async () => {
    const { acquireStudioLocalDatabase } = await import("../workspace/local-database-runtime");
    const database = requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
    return {
      read: () => database.kvGet(NAMESPACE, key),
      replace: (expected, next) => getAuthUserId() === owner
        ? database.kvCompareAndSet(NAMESPACE, key, expected, next)
        : Promise.resolve(false),
    };
  });
}

// 설정 창을 닫았다 다시 열어도 같은 계정의 저장 대기열과 탭 내 선택을 이어 쓴다.
let active: { owner: string | null; pins: ReturnType<typeof openPins> } | undefined;

export function usePinnedBrushSizes(enabled: boolean) {
  const owner = useSyncExternalStore(subscribeAuthSession, getAuthUserId, guest);
  const subscribe = useCallback((notify: () => void) => {
    if (!enabled || getAuthUserId() !== owner) return () => undefined;
    if (!active || active.owner !== owner) active = { owner, pins: openPins(owner) };
    const stop = active.pins.subscribe(notify);
    active.pins.load();
    return stop;
  }, [enabled, owner]);
  const read = () => enabled && active?.owner === owner ? active.pins.snapshot() : idle;
  const state = useSyncExternalStore(subscribe, read, serverSnapshot);
  function toggle(size: number) {
    if (enabled && getAuthUserId() === owner && active?.owner === owner) active.pins.toggle(size);
  }
  return { ...state, toggle };
}
