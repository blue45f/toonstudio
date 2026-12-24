/**
 * 화면에서 한 번 푼 그림을 잠시 갖고 있는 작은 보관함.
 *
 * GPU 표면이 페이지를 그리는 동안에는 Konva 그림 노드가 없다. 내보내기나 지우개처럼 Konva로 돌아오는 순간
 * 노드가 새로 생기는데, 그때 그림을 다시 풀거나 필터를 다시 계산하면 그동안 그림이 화면에서 빠진다.
 * 개수와 픽셀 수로 묶고, 오래 쓰지 않은 것부터 버린다.
 */

export const STUDIO_RASTER_PICTURE_STORE_MAX_ENTRIES = 48;
/** 푼 그림의 한도, RGBA로 128 MiB. 메모리가 모자라면 브라우저가 풀린 픽셀을 스스로 비운다. */
export const STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS = 32 * 1024 * 1024;
/** 필터 결과 사본의 한도, 48 MiB. 캔버스 메모리는 브라우저가 비우지 못하고 휴대폰은 전체 한도가 작아 따로 묶는다. */
export const STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS = 12 * 1024 * 1024;

interface PictureEntry {
  readonly src: string;
  readonly picture: HTMLImageElement | HTMLCanvasElement;
  readonly pixels: number;
  readonly kind: "decoded" | "filtered";
}

const entries = new Map<string, PictureEntry>();
const limits: Readonly<Record<PictureEntry["kind"], number>> = {
  decoded: STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS,
  filtered: STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS,
};
const totals: Record<PictureEntry["kind"], number> = { decoded: 0, filtered: 0 };
let epoch = 0;

/** 임대로 받아 오는 원본은 주소의 수명이 따로 있어 보관하지 않는다. */
export function isStudioRasterSourceLeased(src: string): boolean {
  return src.startsWith("studio-opfs-cas:") || src.startsWith("bg3d-lt-artifact:") || src.startsWith("procedural-svg:");
}

// 원본 주소에는 이 머리말이 붙지 않으므로 푼 그림과 필터 결과의 열쇠가 겹치지 않는다.
const filteredKey = (look: string): string => `filtered|${look}`;

function drop(key: string): void {
  const entry = entries.get(key);
  if (!entry) return;
  entries.delete(key);
  totals[entry.kind] -= entry.pixels;
}

function put(key: string, entry: PictureEntry): boolean {
  drop(key);
  const limit = limits[entry.kind];
  if (!Number.isSafeInteger(entry.pixels) || entry.pixels <= 0 || entry.pixels > limit) return false;
  entries.set(key, entry);
  totals[entry.kind] += entry.pixels;
  // 화면의 노드가 아직 쓰고 있을 수 있으므로 지우지 않고 참조만 놓는다.
  for (const [oldest, { kind }] of entries) {
    const tooMany = entries.size > STUDIO_RASTER_PICTURE_STORE_MAX_ENTRIES;
    if (!tooMany && totals[entry.kind] <= limit) break;
    if (tooMany || kind === entry.kind) drop(oldest);
  }
  return true;
}

/** 다 풀린 그림만 받는다. 보관했으면 true이고, 그때는 부른 쪽이 그림의 src를 비우면 안 된다. */
export function rememberStudioDecodedPicture(src: string, image: HTMLImageElement): boolean {
  if (!src || isStudioRasterSourceLeased(src) || image.complete !== true) return false;
  return put(src, { src, picture: image, pixels: image.naturalWidth * image.naturalHeight, kind: "decoded" });
}

/** 렌더 중에 불러도 되도록 순서를 바꾸지 않는다. */
export function readStudioDecodedPicture(src: string): HTMLImageElement | undefined {
  return entries.get(src)?.picture as HTMLImageElement | undefined;
}

export function touchStudioDecodedPicture(src: string): void {
  const entry = entries.get(src);
  if (!entry) return;
  entries.delete(src);
  entries.set(src, entry);
}

export function forgetStudioDecodedPicture(src: string): void {
  drop(src);
}

/** 사라지는 노드의 정확한 필터 결과를 베껴 둔다. 원래 캔버스는 노드가 곧 비운다. */
export function rememberStudioFilteredPicture(src: string, look: string, canvas: HTMLCanvasElement): void {
  const pixels = canvas.width * canvas.height;
  if (!src || isStudioRasterSourceLeased(src) || pixels <= 0 || pixels > STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS) return;
  try {
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const context = copy.getContext("2d");
    if (!context) return;
    context.drawImage(canvas, 0, 0);
    put(filteredKey(look), { src, picture: copy, pixels, kind: "filtered" });
  } catch {
    // 메모리가 모자라 베끼지 못하면 다음 노드가 필터를 다시 계산한다.
  }
}

export function readStudioFilteredPicture(src: string, look: string): HTMLCanvasElement | undefined {
  const entry = entries.get(filteredKey(look));
  return entry?.src === src ? entry.picture as HTMLCanvasElement : undefined;
}

/** 캔버스 화면을 떠날 때 모두 놓는다. 그 전에 시작한 읽기가 늦게 끝나도 다시 담기지 않게 회차를 올린다. */
export function clearStudioRasterPictureStore(): void {
  entries.clear();
  totals.decoded = 0;
  totals.filtered = 0;
  epoch += 1;
}

export function studioRasterPictureStoreEpoch(): number {
  return epoch;
}

export function snapshotStudioRasterPictureStore(): {
  readonly entryCount: number; readonly pixels: number; readonly filteredPixels: number;
} {
  return { entryCount: entries.size, pixels: totals.decoded, filteredPixels: totals.filtered };
}
