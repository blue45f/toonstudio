import { STUDIO_BRUSH_SIZE_RANGE } from "./studio-brush-size-range";

/** 그리드의 정수 크기로 다시 적용할 수 있는 값만 보관한다. */
export function canPinBrushSize(size: unknown): size is number {
  return typeof size === "number" && Number.isInteger(size)
    && size >= STUDIO_BRUSH_SIZE_RANGE.min && size <= STUDIO_BRUSH_SIZE_RANGE.max;
}

function readPinList(raw: string | null): readonly number[] {
  if (raw === null) return [];
  const sizes: unknown = JSON.parse(raw);
  if (!Array.isArray(sizes) || !sizes.every(canPinBrushSize)) {
    throw new Error("저장된 브러시 크기를 읽을 수 없어요.");
  }
  return [...new Set(sizes)];
}

function setPinned(sizes: readonly number[], size: number, pinned: boolean): readonly number[] {
  const rest = sizes.filter(value => value !== size);
  return pinned ? [size, ...rest] : rest;
}

export interface BrushSizePins {
  readonly sizes: readonly number[];
  readonly status: "loading" | "ready" | "saving" | "unavailable" | "session";
}

interface PinStorage {
  read(): Promise<string | null>;
  replace(expected: string | null, next: string | null): Promise<boolean>;
}

/** 처음 읽는 중에도 선택할 수 있다. 오래된 목록 전체를 덮지 않고 사용자가 바꾼 굵기만 반영한다. */
export function createBrushSizePins(open: () => Promise<PinStorage>) {
  const listeners = new Set<() => void>();
  const changes = new Map<number, boolean>();
  let current: BrushSizePins = { sizes: [], status: "loading" };
  let syncing = false;

  function publish(sizes: readonly number[], status: BrushSizePins["status"]) {
    current = { sizes, status };
    listeners.forEach(notify => notify());
  }

  async function sync() {
    if (syncing) return;
    syncing = true;
    try {
      const storage = await open();
      let raw = await storage.read();
      let sizes = readPinList(raw);
      while (changes.size) {
        for (const [size, pinned] of changes) sizes = setPinned(sizes, size, pinned);
        changes.clear();
        publish(sizes, "saving");
        const next = sizes.length ? JSON.stringify(sizes) : null;
        if (next !== raw && !await storage.replace(raw, next)) {
          throw new Error("다른 화면에서 고정한 크기가 바뀌었어요.");
        }
        raw = next;
      }
      publish(sizes, "ready");
    } catch {
      // 읽지 못한 원본이나 다른 창의 변경을 덮어쓰지 않는다.
      changes.clear();
      publish(current.sizes, current.status === "loading" ? "unavailable" : "session");
    } finally {
      syncing = false;
    }
  }

  return {
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    snapshot: () => current,
    load() {
      if (current.status === "loading") void sync();
    },
    toggle(size: number) {
      if (!canPinBrushSize(size)) return;
      const pinned = !current.sizes.includes(size);
      const next = setPinned(current.sizes, size, pinned);
      if (current.status === "unavailable" || current.status === "session") {
        publish(next, "session");
        return;
      }
      changes.delete(size);
      changes.set(size, pinned);
      publish(next, "saving");
      void sync();
    },
  };
}
