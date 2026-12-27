import { useCallback, useSyncExternalStore } from "react";

import { normalizeHexColor } from "../color/color-utils";
import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";

export const MAX_WORK_PINNED_SWATCHES = 6;

const NAMESPACE = "toonstudio:work-palette-pins";
const DEFAULT_WORK_ID = "default-work";
const EMPTY_SWATCHES: readonly string[] = Object.freeze([]);

type Swatches = readonly string[];
type Edit = { color: string; pinned: boolean };
type Snapshot = { readonly colors: Swatches; readonly sessionOnly: boolean; readonly loading: boolean };

interface WorkPalette {
  colors: Swatches;
  sessionOnly: boolean;
  loaded: boolean;
  snapshot: Snapshot;
  edits: Edit[];
  listeners: Set<() => void>;
  syncing: boolean;
  refresh: boolean;
  channel: BroadcastChannel | null;
}

const palettes = new Map<string, WorkPalette>();
const EMPTY_SNAPSHOT: Snapshot = Object.freeze({ colors: EMPTY_SWATCHES, sessionOnly: false, loading: true });
let runtime: Promise<typeof import("../workspace/local-database-runtime")> | undefined;

function paletteFor(key: string): WorkPalette {
  let palette = palettes.get(key);
  if (!palette) {
    palette = {
      colors: EMPTY_SWATCHES,
      sessionOnly: false,
      loaded: false,
      snapshot: EMPTY_SNAPSHOT,
      edits: [],
      listeners: new Set(),
      syncing: false,
      refresh: false,
      channel: null,
    };
    palettes.set(key, palette);
  }
  return palette;
}

function sanitizeSwatchList(value: unknown): Swatches {
  if (!Array.isArray(value)) return EMPTY_SWATCHES;
  const unique: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const normalized = normalizeHexColor(item);
    if (!normalized || unique.includes(normalized)) continue;
    unique.push(normalized);
    if (unique.length >= MAX_WORK_PINNED_SWATCHES) break;
  }
  return unique.length > 0 ? Object.freeze(unique) : EMPTY_SWATCHES;
}

// 현재 SQLite 저장 형식만 읽는다. 레거시 localStorage 키는 읽거나 삭제하지 않는다.
function readStoredColors(raw: string | null): Swatches {
  if (raw === null) return EMPTY_SWATCHES;
  try {
    return sanitizeSwatchList(JSON.parse(raw));
  } catch {
    return EMPTY_SWATCHES;
  }
}

function applyEdits(colors: Swatches, edits: readonly Edit[]): Swatches {
  const next = new Set(colors);
  for (const { color, pinned } of edits) {
    if (pinned) {
      if (!next.has(color) && next.size < MAX_WORK_PINNED_SWATCHES) next.add(color);
    } else {
      next.delete(color);
    }
  }
  return Object.freeze([...next]);
}

function publish(
  palette: WorkPalette,
  next: Swatches,
  sessionOnly = palette.sessionOnly,
  loaded = palette.loaded,
) {
  if (
    palette.colors.join() === next.join()
    && palette.sessionOnly === sessionOnly
    && palette.loaded === loaded
  ) return;
  palette.colors = next;
  palette.sessionOnly = sessionOnly;
  palette.loaded = loaded;
  palette.snapshot = Object.freeze({ colors: next, sessionOnly, loading: !loaded });
  for (const notify of palette.listeners) notify();
}

function openChannel(key: string) {
  try {
    return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(NAMESPACE + ":" + key);
  } catch {
    return null;
  }
}

function announce(key: string, palette: WorkPalette) {
  const channel = palette.channel ?? openChannel(key);
  try {
    channel?.postMessage("changed");
  } catch {
    // 탭 알림을 지원하지 않아도 저장 결과는 다음 구독 때 다시 읽는다.
  } finally {
    if (channel !== palette.channel) channel?.close();
  }
}

async function synchronize(key: string, palette: WorkPalette, superseded = 0) {
  if (palette.syncing) {
    palette.refresh = true;
    return;
  }
  palette.syncing = true;
  let dbRuntime: Awaited<typeof import("../workspace/local-database-runtime")> | undefined;
  let completed = false;
  try {
    palette.refresh = false;
    runtime ??= import("../workspace/local-database-runtime");
    dbRuntime = await runtime;
    if (typeof dbRuntime.retryFailedStudioLocalDatabaseOpen === "function") {
      await dbRuntime.retryFailedStudioLocalDatabaseOpen().catch(() => false);
    }
    const db = requireStudioAtomicKeyValueDatabase(await dbRuntime.acquireStudioLocalDatabase());
    let saved = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      palette.refresh = false;
      const raw = await db.kvGet(NAMESPACE, key);
      // 복원 도중 들어온 고정·해제만 다시 적용해 다른 탭에서 추가한 색도 보존한다.
      const stored = readStoredColors(raw);
      if (superseded) {
        palette.edits.splice(0, superseded);
        superseded = 0;
      }
      const count = palette.edits.length;
      const next = applyEdits(stored, palette.edits);
      // 여섯 칸 한도를 넘긴 추가분은 잘라내고, 저장 결과와 달라진 경우에만 기록한다.
      if (count > 0 && next.join() !== stored.join()) {
        if (!await db.kvCompareAndSet(NAMESPACE, key, raw, JSON.stringify(next))) continue;
      }
      palette.edits.splice(0, count);
      if (count > 0 && next.join() !== stored.join()) announce(key, palette);
      if (!palette.edits.length) publish(palette, next, false, true);
      else if (!palette.loaded) publish(palette, palette.colors, palette.sessionOnly, true);
      saved = true;
      break;
    }
    if (!saved) {
      // 3회 경합으로 미저장 편집이 남았을 때는 세션 전용 상태를 알리고 수동 재시도를 허용한다.
      publish(palette, palette.colors, true, true);
    }
    completed = saved;
  } catch {
    // 일시적인 Worker 개방·쓰기 실패는 세대를 비우고 자동 무한 루프 대신 세션 전용 경고로 전환한다.
    palette.refresh = false;
    if (typeof dbRuntime?.retryFailedStudioLocalDatabaseOpen === "function") {
      await dbRuntime.retryFailedStudioLocalDatabaseOpen().catch(() => false);
    }
    runtime = undefined;
    publish(palette, palette.colors, true, true);
  } finally {
    palette.syncing = false;
    if (completed && (palette.edits.length > 0 || (palette.refresh && palette.listeners.size > 0))) {
      void synchronize(key, palette);
    } else {
      palette.refresh = false;
    }
  }
}

function subscribe(key: string, listener: () => void) {
  const palette = paletteFor(key);
  palette.listeners.add(listener);
  if (palette.listeners.size === 1) {
    const channel = openChannel(key);
    palette.channel = channel;
    if (channel) channel.onmessage = event => {
      if (event.data !== "changed" || palette.channel !== channel) return;
      // 다른 탭의 저장이 확정되면 실패했던 메모리 사본을 새 원본으로 갱신한다.
      void synchronize(key, palette, palette.syncing ? 0 : palette.edits.length);
    };
    void synchronize(key, palette);
  }
  return () => {
    palette.listeners.delete(listener);
    if (!palette.listeners.size) {
      palette.channel?.close();
      palette.channel = null;
    }
  };
}

function edit(key: string, hex: string, pinned: boolean) {
  const palette = paletteFor(key);
  const colors = palette.colors;
  if (!palette.loaded) return { colors, status: "loading" } as const;
  const color = normalizeHexColor(hex);
  if (!color) return { colors, status: "invalid" } as const;
  if (colors.includes(color) === pinned) return { colors, status: "exists" } as const;
  if (pinned && colors.length >= MAX_WORK_PINNED_SWATCHES) return { colors, status: "full" } as const;
  const change = { color, pinned };
  palette.edits.push(change);
  publish(palette, applyEdits(colors, [change]), palette.sessionOnly);
  void synchronize(key, palette);
  return { colors: palette.colors, status: "added" } as const;
}

export function useWorkPinnedSwatches(workId?: string | null) {
  const key = workId?.trim() || DEFAULT_WORK_ID;
  const subscribeWork = useCallback((notify: () => void) => subscribe(key, notify), [key]);
  const getSnapshot = useCallback(() => palettes.get(key)?.snapshot ?? EMPTY_SNAPSHOT, [key]);
  const snapshot = useSyncExternalStore(subscribeWork, getSnapshot, () => EMPTY_SNAPSHOT);
  const pin = useCallback((hex: string) => edit(key, hex, true), [key]);
  const unpin = useCallback((hex: string) => edit(key, hex, false).colors, [key]);
  const retry = useCallback(() => {
    const palette = paletteFor(key);
    void synchronize(key, palette);
  }, [key]);
  return {
    workId: key,
    colors: snapshot.colors,
    sessionOnly: snapshot.sessionOnly,
    loading: snapshot.loading,
    pin,
    unpin,
    retry,
  };
}
