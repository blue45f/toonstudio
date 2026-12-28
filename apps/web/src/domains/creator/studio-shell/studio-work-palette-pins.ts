import { useCallback, useSyncExternalStore } from "react";

import { normalizeHexColor } from "../color/color-utils";
import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import {
  readStudioLocalDatabaseReadyGeneration, subscribeStudioLocalDatabaseReady,
  type StudioLocalDatabaseReadyGeneration,
} from "../workspace/local-database-readiness";

export const MAX_WORK_PINNED_SWATCHES = 6;

const NAMESPACE = "toonstudio:work-palette-pins";
const DEFAULT_WORK_ID = "default-work";
const EMPTY_SWATCHES: readonly string[] = Object.freeze([]);
const AUTO_SAVE_RETRY_DELAYS_MS = [2_000, 5_000, 15_000] as const;

type Swatches = readonly string[];
type Edit = { color: string; pinned: boolean };
type Snapshot = {
  readonly colors: Swatches;
  readonly sessionOnly: boolean;
  readonly loading: boolean;
  readonly confirmedColors: Swatches;
  readonly pendingColors: Swatches;
};

interface WorkPalette {
  colors: Swatches;
  confirmedColors: Swatches;
  sessionOnly: boolean;
  loaded: boolean;
  snapshot: Snapshot;
  edits: Edit[];
  listeners: Set<() => void>;
  syncing: boolean;
  refresh: boolean;
  retryTimer: ReturnType<typeof setTimeout> | null;
  autoRetryAttempt: number;
  unsubscribeReady: (() => void) | null;
  readyDuringSync: StudioLocalDatabaseReadyGeneration | null;
  channel: BroadcastChannel | null;
}

const palettes = new Map<string, WorkPalette>();
const EMPTY_SNAPSHOT: Snapshot = Object.freeze({ colors: EMPTY_SWATCHES, sessionOnly: false, loading: true, confirmedColors: EMPTY_SWATCHES, pendingColors: EMPTY_SWATCHES });
let runtime: Promise<typeof import("../workspace/local-database-runtime")> | undefined;

function paletteFor(key: string): WorkPalette {
  let palette = palettes.get(key);
  if (!palette) {
    palette = {
      colors: EMPTY_SWATCHES,
      confirmedColors: EMPTY_SWATCHES,
      sessionOnly: false,
      loaded: false,
      snapshot: EMPTY_SNAPSHOT,
      edits: [],
      listeners: new Set(),
      syncing: false,
      refresh: false,
      retryTimer: null,
      autoRetryAttempt: 0,
      unsubscribeReady: null,
      readyDuringSync: null,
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
  if (palette.colors.join() !== next.join()) palette.colors = next;
  palette.sessionOnly = sessionOnly;
  palette.loaded = loaded;
  const pendingColors = [...new Set(palette.edits.map(edit => edit.color))];
  const previous = palette.snapshot;
  if (
    previous.colors === palette.colors && previous.sessionOnly === sessionOnly && previous.loading === !loaded
    && previous.confirmedColors === palette.confirmedColors && previous.pendingColors.join() === pendingColors.join()
  ) return;
  palette.snapshot = Object.freeze({
    colors: palette.colors, sessionOnly, loading: !loaded,
    confirmedColors: palette.confirmedColors, pendingColors: Object.freeze(pendingColors),
  });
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

function clearAutoSaveRetry(palette: WorkPalette) {
  if (palette.retryTimer !== null) clearTimeout(palette.retryTimer);
  palette.retryTimer = null;
}

/** Open failure waits for actual readiness; only transient writes on an already-open DB use backoff. */
function scheduleAutoSaveRetry(key: string, palette: WorkPalette) {
  if (!palette.sessionOnly || !palette.edits.length || !palette.listeners.size || palette.retryTimer !== null
    || !readStudioLocalDatabaseReadyGeneration()) return;
  const delay = AUTO_SAVE_RETRY_DELAYS_MS[palette.autoRetryAttempt];
  if (delay === undefined) return;
  palette.retryTimer = setTimeout(() => {
    palette.retryTimer = null;
    const ready = readStudioLocalDatabaseReadyGeneration();
    if (!ready || !palette.sessionOnly || !palette.edits.length || !palette.listeners.size || palette.syncing) return;
    palette.autoRetryAttempt += 1;
    void synchronize(key, palette, 0, ready);
  }, delay);
}

async function synchronize(
  key: string, palette: WorkPalette, superseded = 0, ready?: StudioLocalDatabaseReadyGeneration,
) {
  if (palette.syncing) {
    palette.refresh = true;
    return;
  }
  clearAutoSaveRetry(palette);
  palette.syncing = true;
  let dbRuntime: Awaited<typeof import("../workspace/local-database-runtime")> | undefined;
  let completed = false;
  let usedGeneration: StudioLocalDatabaseReadyGeneration | null = null;
  try {
    palette.refresh = false;
    let database: StudioLocalDatabaseReadyGeneration["database"];
    if (ready) {
      if (!ready.isCurrent()) return;
      database = ready.database;
      usedGeneration = ready;
    } else {
      runtime ??= import("../workspace/local-database-runtime");
      dbRuntime = await runtime;
      if (typeof dbRuntime.retryFailedStudioLocalDatabaseOpen === "function") {
        await dbRuntime.retryFailedStudioLocalDatabaseOpen().catch(() => false);
      }
      database = await dbRuntime.acquireStudioLocalDatabase();
      const current = readStudioLocalDatabaseReadyGeneration();
      if (current?.database === database) usedGeneration = current;
    }
    if (!usedGeneration?.isCurrent()) {
      publish(palette, palette.colors, true, true);
      return;
    }
    const db = requireStudioAtomicKeyValueDatabase(database);
    let saved = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      palette.refresh = false;
      const raw = await db.kvGet(NAMESPACE, key);
      if (!usedGeneration.isCurrent()) {
        publish(palette, palette.colors, true, true);
        return;
      }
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
        const wrote = await db.kvCompareAndSet(NAMESPACE, key, raw, JSON.stringify(next));
        if (!usedGeneration.isCurrent()) {
          // A new generation will compare the pending edits against its actual stored value.
          publish(palette, palette.colors, true, true);
          return;
        }
        if (!wrote) continue;
      }
      palette.edits.splice(0, count);
      if (palette.confirmedColors.join() !== next.join()) palette.confirmedColors = next;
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
    if (!ready) {
      if (typeof dbRuntime?.retryFailedStudioLocalDatabaseOpen === "function") {
        await dbRuntime.retryFailedStudioLocalDatabaseOpen().catch(() => false);
      }
      runtime = undefined;
    }
    publish(palette, palette.colors, true, true);
  } finally {
    palette.syncing = false;
    publish(palette, palette.colors);
    const recovered = palette.readyDuringSync;
    palette.readyDuringSync = null;
    if (completed) palette.autoRetryAttempt = 0;
    if (completed && (palette.edits.length > 0 || (palette.refresh && palette.listeners.size > 0))) {
      if (!ready) {
        void synchronize(key, palette);
      } else {
        const current = readStudioLocalDatabaseReadyGeneration();
        if (current) void synchronize(key, palette, 0, current);
        else {
          palette.refresh = false;
          if (palette.edits.length) publish(palette, palette.colors, true, true);
        }
      }
    } else {
      palette.refresh = false;
      if (!completed && recovered && recovered !== usedGeneration && recovered.isCurrent()
        && palette.sessionOnly && palette.edits.length && palette.listeners.size) {
        void synchronize(key, palette, 0, recovered);
      } else if (!completed) scheduleAutoSaveRetry(key, palette);
    }
  }
}

function subscribe(key: string, listener: () => void) {
  const palette = paletteFor(key);
  palette.listeners.add(listener);
  if (palette.listeners.size === 1) {
    palette.autoRetryAttempt = 0;
    palette.unsubscribeReady = subscribeStudioLocalDatabaseReady(generation => {
      if (!generation.isCurrent() || !palette.edits.length || !palette.listeners.size) return;
      if (!palette.syncing && !palette.sessionOnly) return;
      palette.autoRetryAttempt = 0;
      if (palette.syncing) palette.readyDuringSync = generation;
      else void synchronize(key, palette, 0, generation);
    });
    const channel = openChannel(key);
    palette.channel = channel;
    if (channel) channel.onmessage = event => {
      if (event.data !== "changed" || palette.channel !== channel) return;
      // 다른 탭의 저장이 확정되면 실패했던 메모리 사본을 새 원본으로 갱신한다.
      void synchronize(key, palette, palette.syncing ? 0 : palette.edits.length);
    };
    const ready = readStudioLocalDatabaseReadyGeneration();
    if (ready && palette.sessionOnly && palette.edits.length) void synchronize(key, palette, 0, ready);
    else void synchronize(key, palette);
  }
  return () => {
    palette.listeners.delete(listener);
    if (!palette.listeners.size) {
      clearAutoSaveRetry(palette);
      palette.unsubscribeReady?.();
      palette.unsubscribeReady = null;
      palette.readyDuringSync = null;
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
    palette.autoRetryAttempt = 0;
    void synchronize(key, palette);
  }, [key]);
  return {
    workId: key,
    colors: snapshot.colors,
    sessionOnly: snapshot.sessionOnly,
    loading: snapshot.loading,
    confirmedColors: snapshot.confirmedColors,
    pendingColors: snapshot.pendingColors,
    pin,
    unpin,
    retry,
  };
}
