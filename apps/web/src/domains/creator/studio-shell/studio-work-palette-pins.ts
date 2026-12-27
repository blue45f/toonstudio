import { useCallback, useSyncExternalStore } from "react";

import { normalizeHexColor } from "../color/color-utils";
import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";

export const MAX_WORK_PINNED_SWATCHES = 6;

const NAMESPACE = "toonstudio:work-palette-pins";
const DEFAULT_WORK_ID = "default-work";
const EMPTY_SWATCHES: readonly string[] = Object.freeze([]);

type Swatches = readonly string[];
type Edit = { color: string; pinned: boolean };

interface WorkPalette {
  colors: Swatches;
  edits: Edit[];
  listeners: Set<() => void>;
  syncing: boolean;
  refresh: boolean;
  channel: BroadcastChannel | null;
}

const palettes = new Map<string, WorkPalette>();
let runtime: Promise<typeof import("../workspace/local-database-runtime")> | undefined;

function paletteFor(key: string): WorkPalette {
  let palette = palettes.get(key);
  if (!palette) {
    palette = { colors: EMPTY_SWATCHES, edits: [], listeners: new Set(), syncing: false, refresh: false, channel: null };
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

// SQLite에 해당 작품의 행이 없을 때만 기존 고정색을 읽는다. 모두 해제한 행은 []로 남긴다.
function readStoredColors(key: string, raw: string | null): Swatches {
  if (raw !== null) return sanitizeSwatchList(JSON.parse(raw));
  try {
    const previous = window.localStorage.getItem(NAMESPACE);
    if (!previous) return EMPTY_SWATCHES;
    const values: unknown = JSON.parse(previous);
    if (!values || typeof values !== "object" || Array.isArray(values)) return EMPTY_SWATCHES;
    return sanitizeSwatchList(Object.getOwnPropertyDescriptor(values, key)?.value);
  } catch {
    return EMPTY_SWATCHES;
  }
}

function applyEdits(colors: Swatches, edits: readonly Edit[]): Swatches {
  const next = new Set(colors);
  for (const { color, pinned } of edits) {
    if (pinned) next.add(color);
    else next.delete(color);
  }
  return Object.freeze([...next]);
}

function publish(palette: WorkPalette, next: Swatches) {
  if (palette.colors.join() === next.join()) return;
  palette.colors = next;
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
  try {
    runtime ??= import("../workspace/local-database-runtime");
    const { acquireStudioLocalDatabase } = await runtime;
    const db = requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
    for (let attempt = 0; attempt < 3; attempt++) {
      palette.refresh = false;
      const raw = await db.kvGet(NAMESPACE, key);
      // 복원 도중 들어온 고정·해제만 다시 적용해 다른 탭에서 추가한 색도 보존한다.
      const stored = readStoredColors(key, raw);
      if (superseded) {
        palette.edits.splice(0, superseded);
        superseded = 0;
      }
      const count = palette.edits.length;
      const next = applyEdits(stored, palette.edits);
      // 복원이 끝나기 전에 마지막 칸이 다른 탭에서 채워졌다면 기존 여섯 색을 덮어쓰지 않는다.
      if (next.length > MAX_WORK_PINNED_SWATCHES) {
        palette.edits.splice(0, count);
        publish(palette, stored);
        return;
      }
      if (count > 0) {
        if (!await db.kvCompareAndSet(NAMESPACE, key, raw, JSON.stringify(next))) continue;
        palette.edits.splice(0, count);
        announce(key, palette);
      }
      if (!palette.edits.length) publish(palette, next);
      break;
    }
  } catch {
    // OPFS 접근 또는 쓰기에 실패해도 빈 목록을 포함한 이 탭의 편집을 유지한다.
    runtime = undefined;
  } finally {
    palette.syncing = false;
    if (palette.refresh) void synchronize(key, palette);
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
    if (!palette.edits.length) void synchronize(key, palette);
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
  const color = normalizeHexColor(hex);
  if (!color) return { colors, status: "invalid" } as const;
  if (colors.includes(color) === pinned) return { colors, status: "exists" } as const;
  if (pinned && colors.length >= MAX_WORK_PINNED_SWATCHES) return { colors, status: "full" } as const;
  const change = { color, pinned };
  palette.edits.push(change);
  publish(palette, applyEdits(colors, [change]));
  void synchronize(key, palette);
  return { colors: palette.colors, status: "added" } as const;
}

export function useWorkPinnedSwatches(workId?: string | null) {
  const key = workId?.trim() || DEFAULT_WORK_ID;
  const subscribeWork = useCallback((notify: () => void) => subscribe(key, notify), [key]);
  const getSnapshot = useCallback(() => palettes.get(key)?.colors ?? EMPTY_SWATCHES, [key]);
  const colors = useSyncExternalStore(subscribeWork, getSnapshot, () => EMPTY_SWATCHES);
  const pin = useCallback((hex: string) => edit(key, hex, true), [key]);
  const unpin = useCallback((hex: string) => edit(key, hex, false).colors, [key]);
  return { workId: key, colors, pin, unpin };
}
