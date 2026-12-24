/**
 * 미리보기에 놓을 페이지 그림의 보관대.
 *
 * 한 번에 한 장만 그린다. 가까이 있는 페이지 가운데 화면 가운데에 가장 가까운 것부터 그리고, 그림이 달라지지 않은 페이지는
 * 다시 그리지 않는다. 미리보기를 닫았다 바로 다시 열거나 다른 미리보기로 옮겨도 그려 둔 그림을 쓴다.
 */
import type { StudioCaptureMissingImages } from "../../workspace/capture-missing-images";
import type { DrawnStudioPagePicture } from "./draw-studio-page-picture";
import type { StudioPagePictureSource } from "./StudioPagePictureStage";

export type StudioPagePictureStatus =
  /** 아직 그리지 않았거나 그리는 중. 이전 원고의 그림은 돌려주지 않는다. */
  | "waiting"
  | "ready"
  /** 그리지 못했다. 제때 끝나지 않았거나 캔버스가 다루지 못하는 재료가 있다. */
  | "failed";

export interface StudioPagePicture {
  readonly status: StudioPagePictureStatus;
  readonly url: string | null;
  /** 받지 못해 빼고 그린 그림의 수. */
  readonly missingImages: number;
}

export interface StudioPagePictureSlot {
  readonly source: StudioPagePictureSource;
  /** 화면 가운데에서 떨어진 거리(px). 그릴 차례가 될 때마다 새로 잰다. */
  readonly distance: () => number;
}

interface Shelved extends StudioPagePicture {
  readonly source: StudioPagePictureSource;
  readonly bytes: number;
}

type Draw = (source: StudioPagePictureSource, signal: AbortSignal, missing: StudioCaptureMissingImages) => Promise<DrawnStudioPagePicture>;

const NOT_DRAWN: StudioPagePicture = { status: "waiting", url: null, missingImages: 0 };
/** 그려 둔 그림이 이보다 커지면 보이지 않는 페이지의 것부터 버린다. */
const KEPT_BYTES = 96 * 1024 * 1024;
/** 미리보기를 모두 닫은 뒤 이만큼 지나면 비운다. */
const KEPT_MS = 3 * 60_000;

/** 색보정은 그림 위에 얹으므로 달라져도 다시 그리지 않는다. */
const DRAWN_PAGE_KEYS = ["bg", "canvasW", "canvasH", "groups", "paperSurface", "paperGrainVisible", "hideMaster"] as const;

function isSameList(before: readonly unknown[] | null | undefined, after: readonly unknown[] | null | undefined, isSame: (a: unknown, b: unknown) => boolean): boolean {
  if (before === after) return true;
  if (!before || !after || before.length !== after.length) return false;
  return before.every((value, index) => isSame(value, after[index]));
}

/** 미리보기는 요소를 새 객체로 옮겨 담아 넘긴다. 담긴 값이 그대로면 같은 요소로 본다. */
function isSameElement(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  const [a, b] = [before as Record<string, unknown>, after as Record<string, unknown>];
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** 내보내기 창의 그림은 독자 미리보기의 것과 따로 둔다. 함께 두면 서로 지우고 끝없이 다시 그린다. */
const placeOf = ({ authority, page, use }: StudioPagePictureSource): string => JSON.stringify([authority, use, page.id]);

export function isSameStudioPagePicture(before: StudioPagePictureSource, after: StudioPagePictureSource): boolean {
  if (before === after) return true;
  return before.authority === after.authority && before.theme === after.theme && before.isTransparent === after.isTransparent && before.frameWidth === after.frameWidth
    && DRAWN_PAGE_KEYS.every((key) => before.page[key] === after.page[key])
    && isSameList(before.page.bgGrad, after.page.bgGrad, Object.is)
    && isSameList(before.masterElements, after.masterElements, isSameElement)
    && isSameList(before.page.elements, after.page.elements, isSameElement);
}

/** 스크롤과 누르기가 먼저 돌도록, 다음 장을 그리기 전에 브라우저에 차례를 넘긴다. */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === "function") requestIdleCallback(() => resolve(), { timeout: 200 });
    else setTimeout(resolve, 0);
  });
}

export function createStudioPagePictureShelf(draw: Draw, turn: () => Promise<void> = nextTurn) {
  /** 오래 쓰지 않은 것이 앞이다. */
  const shelved = new Map<string, Shelved>();
  const slots = new Set<StudioPagePictureSlot>();
  const listeners = new Set<() => void>();
  /** 이번에 연 동안 오지 않은 그림. 페이지마다 다시 기다리지 않는다. */
  const missing: StudioCaptureMissingImages = new Map();
  let missingAuthority: string | undefined;
  let working: { readonly source: StudioPagePictureSource; readonly stop: AbortController } | null = null;
  let emptying: ReturnType<typeof setTimeout> | undefined;

  const announce = () => { for (const listener of listeners) listener(); };
  const isShown = (place: string) => [...slots].some(({ source }) => placeOf(source) === place);
  const put = (source: StudioPagePictureSource, drawn: DrawnStudioPagePicture | null) => {
    const place = placeOf(source);
    const before = shelved.get(place);
    const url = drawn && URL.createObjectURL(drawn.picture);
    if (before?.url) URL.revokeObjectURL(before.url);
    shelved.delete(place);
    shelved.set(place, {
      source, status: drawn ? "ready" : "failed", url, missingImages: drawn?.missingImages ?? 0,
      bytes: drawn?.picture.size ?? 0,
    });
  };
  const drop = (place: string) => {
    const picture = shelved.get(place);
    if (picture?.url) URL.revokeObjectURL(picture.url);
    shelved.delete(place);
  };
  const trim = (): boolean => {
    let changed = false;
    let bytes = [...shelved.values()].reduce((sum, picture) => sum + picture.bytes, 0);
    for (const [place, picture] of shelved) {
      if (bytes <= KEPT_BYTES) return changed;
      if (isShown(place)) continue;
      bytes -= picture.bytes;
      drop(place);
      changed = true;
    }
    return changed;
  };

  const isDue = ({ source }: StudioPagePictureSlot) => {
    const picture = shelved.get(placeOf(source));
    return !picture || !isSameStudioPagePicture(picture.source, source);
  };

  async function work(): Promise<void> {
    if (working) return;
    const next = [...slots].filter(isDue).map((slot) => ({ slot, distance: slot.distance() }))
      .reduce<{ slot: StudioPagePictureSlot; distance: number } | null>((nearest, one) => (!nearest || one.distance < nearest.distance ? one : nearest), null);
    if (!next) return;
    const { source } = next.slot;
    const stop = new AbortController();
    working = { source, stop };
    // 고친 원고는 오지 않던 그림도 다시 기다린다. 그림을 바꿨거나 연결이 돌아왔을 수 있다.
    if (missingAuthority !== source.authority || shelved.has(placeOf(source))) missing.clear();
    missingAuthority = source.authority;
    try {
      await turn();
      stop.signal.throwIfAborted();
      // 그리다 말면 기다리던 그림까지 오지 않은 것으로 적힌다. 끝까지 그렸을 때만 기록을 남긴다.
      const found: StudioCaptureMissingImages = new Map(missing);
      const drawn = await draw(source, stop.signal, found);
      stop.signal.throwIfAborted();
      for (const [key, isMissing] of found) missing.set(key, isMissing);
      put(source, drawn);
      trim();
    } catch {
      // 닫거나 멀어지거나 원고가 바뀌어 그만둔 것은 실패가 아니다. 아직 필요하면 다시 그린다.
      if (!stop.signal.aborted) put(source, null);
    } finally {
      working = null;
      announce();
    }
    void work();
  }

  return {
    /** 이 자리에 놓을 그림이 필요하다고 알린다. 돌려준 함수를 부르면 자리를 거둔다. */
    want(slot: StudioPagePictureSlot): () => void {
      clearTimeout(emptying);
      slots.add(slot);
      const place = placeOf(slot.source);
      const kept = shelved.get(place);
      if (kept) {
        shelved.delete(place);
        shelved.set(place, kept);
      }
      void work();
      return () => {
        slots.delete(slot);
        // 화면이 다시 그려지면 자리를 거두고 곧바로 다시 놓는다. 그리던 그림이 아직 필요한지, 정말 닫았는지는 그 뒤에 본다.
        queueMicrotask(() => {
          const current = working;
          if (current && ![...slots].some(({ source }) => placeOf(source) === placeOf(current.source) && isSameStudioPagePicture(current.source, source))) current.stop.abort();
          if (trim()) announce();
          if (slots.size > 0) return;
          clearTimeout(emptying);
          // 그리지 못했거나 그림이 빠진 페이지는 다시 열 때 한 번 더 그려 본다.
          for (const [place, { status, missingImages }] of shelved) if (status === "failed" || missingImages > 0) drop(place);
          missing.clear();
          emptying = setTimeout(() => { for (const place of [...shelved.keys()]) drop(place); }, KEPT_MS);
        });
      };
    },
    read(source: StudioPagePictureSource): StudioPagePicture {
      const picture = shelved.get(placeOf(source));
      if (!picture) return NOT_DRAWN;
      return isSameStudioPagePicture(picture.source, source) ? picture : NOT_DRAWN;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type StudioPagePictureShelf = ReturnType<typeof createStudioPagePictureShelf>;

/** 그리는 코드는 캔버스의 문서 층을 데려온다. 첫 장을 그릴 때 불러온다. */
export const studioPagePictureShelf: StudioPagePictureShelf = createStudioPagePictureShelf(
  async (source, signal, missing) => (await import("./draw-studio-page-picture")).drawStudioPagePicture(source, signal, missing),
);
