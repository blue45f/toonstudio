/**
 * 화면에서 푼 그림을 잠시 갖고 있는 보관함.
 * GPU 표면이 페이지를 그리는 동안에는 Konva 그림 노드가 없다. 내보내기나 지우개로 노드가 새로 생길 때
 * 다시 풀거나 필터를 다시 계산하면 그동안 그림이 빠진다. 개수, 픽셀, 글자 수로 묶고 오래된 것부터 버린다.
 */

export const STUDIO_RASTER_PICTURE_STORE_MAX_ENTRIES = 48;
/** 노드에서 떨어진 읽기만 센다. */
export const STUDIO_RASTER_PENDING_STORE_MAX_ENTRIES = 8;
/** 완료된 원본/필터 및 떨어진 읽기가 공유하는 32 Mi자 한도. 기존 두 16 Mi자 한도의 합을 늘리지 않는다. */
export const STUDIO_RASTER_PICTURE_STORE_MAX_CHARS = 32 * 1024 * 1024;
/** GPU가 맡는 긴 주소도 이 예산으로 묶는다. 더 길면 기존 Konva 경로를 유지한다. */
export const STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS = STUDIO_RASTER_PICTURE_STORE_MAX_CHARS;
/** 푼 그림의 한도, RGBA로 128 MiB. 모자라면 브라우저가 스스로 비운다. */
export const STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS = 32 * 1024 * 1024;
/** 필터 결과 사본의 한도, 48 MiB. 브라우저가 비우지 못해 따로 묶는다. */
export const STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS = 12 * 1024 * 1024;

interface PictureEntry {
  readonly src: string;
  /** 필터와 크기. 푼 그림은 빈 문자열이다. */
  readonly look: string;
  readonly picture: HTMLImageElement | HTMLCanvasElement;
  readonly pixels: number;
  readonly kind: "decoded" | "filtered";
}

/** 원본 → 필터 → 그림. 원본을 그대로 열쇠로 써 베끼지 않고, 함께 써도 한 번만 센다. */
const bySrc = new Map<string, Map<string, PictureEntry>>();
/** 오래 쓰지 않은 것이 앞에 온다. */
const entries = new Set<PictureEntry>();
const limits: Readonly<Record<PictureEntry["kind"], number>> = {
  decoded: STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS,
  filtered: STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS,
};
const totals: Record<PictureEntry["kind"], number> = { decoded: 0, filtered: 0 };
let epoch = 0;
let chars = 0;
let pendingChars = 0;
const pending = new Map<() => void, number>();

function releasePendingPicture(cancel: () => void): void {
  const size = pending.get(cancel);
  if (size === undefined) return;
  pending.delete(cancel);
  pendingChars -= size;
}

function trimPendingPictures(): void {
  while (pending.size > STUDIO_RASTER_PENDING_STORE_MAX_ENTRIES || chars + pendingChars > STUDIO_RASTER_PICTURE_STORE_MAX_CHARS) {
    const oldest = pending.keys().next().value;
    if (!oldest) break;
    releasePendingPicture(oldest);
    oldest();
  }
}

/** 돌아올 가능성이 있는 최근 읽기만 유지한다. 완료된 정확한 그림을 밀어내지 않는다. */
export function retainStudioPendingPicture(src: string, cancel: () => void): () => void {
  if (!isStudioRasterPictureReusable(src)) { cancel(); return () => {}; }
  releasePendingPicture(cancel);
  pending.set(cancel, src.length);
  pendingChars += src.length;
  trimPendingPictures();
  return () => { releasePendingPicture(cancel); };
}

/** 임대로 받아 오는 원본. */
export function isStudioRasterSourceLeased(src: string): boolean {
  return src.startsWith("studio-opfs-cas:") || src.startsWith("bg3d-lt-artifact:") || src.startsWith("procedural-svg:");
}

/** 외부/Blob 주소는 현재 권한과 내용을 다시 검증한다. OPFS·절차적 벡터 원본은 활성 예산 임대를 유지해야 한다. */
export function isStudioRasterPictureReusable(src: string): boolean {
  return /^data:image\//i.test(src) && src.length <= STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS;
}

function drop(entry: PictureEntry): void {
  if (!entries.delete(entry)) return;
  const looks = bySrc.get(entry.src);
  looks?.delete(entry.look);
  totals[entry.kind] -= entry.pixels;
  chars -= entry.look.length;
  if (looks?.size) return;
  bySrc.delete(entry.src);
  chars -= entry.src.length;
}

function put(entry: PictureEntry): boolean {
  const { src, look, pixels, kind } = entry;
  const old = bySrc.get(src)?.get(look);
  if (old) drop(old);
  if (!Number.isSafeInteger(pixels) || pixels <= 0 || pixels > limits[kind]
    || src.length + look.length > STUDIO_RASTER_PICTURE_STORE_MAX_CHARS) return false;
  const looks = bySrc.get(src) ?? new Map<string, PictureEntry>();
  if (!looks.size) {
    bySrc.set(src, looks);
    chars += src.length;
  }
  looks.set(look, entry);
  entries.add(entry);
  totals[kind] += pixels;
  chars += look.length;
  trimPendingPictures();
  // 노드가 아직 쓰고 있을 수 있어 참조만 놓는다. 방금 넣은 것은 맨 뒤라 남는다.
  for (const oldest of entries) {
    const tooMany = entries.size > STUDIO_RASTER_PICTURE_STORE_MAX_ENTRIES || chars > STUDIO_RASTER_PICTURE_STORE_MAX_CHARS;
    if (!tooMany && totals[kind] <= limits[kind]) break;
    if (tooMany || oldest.kind === kind) drop(oldest);
  }
  return true;
}

/** 다 풀린 그림만 받는다. 보관했으면 true이고, 그때는 부른 쪽이 그림의 src를 비우면 안 된다. */
export function rememberStudioDecodedPicture(src: string, image: HTMLImageElement): boolean {
  if (!isStudioRasterPictureReusable(src) || image.complete !== true) return false;
  return put({ src, look: "", picture: image, pixels: image.naturalWidth * image.naturalHeight, kind: "decoded" });
}

export function readStudioDecodedPicture(src: string): HTMLImageElement | undefined {
  return bySrc.get(src)?.get("")?.picture as HTMLImageElement | undefined;
}

export function touchStudioDecodedPicture(src: string): void {
  const entry = bySrc.get(src)?.get("");
  if (entry && entries.delete(entry)) entries.add(entry);
}

export function forgetStudioDecodedPicture(src: string): void {
  bySrc.get(src)?.forEach(drop);
}

/** 사라지는 노드의 정확한 결과를 베껴 둔다. 원래 캔버스는 노드가 곧 비운다. */
export function rememberStudioFilteredPicture(src: string, look: string, canvas: HTMLCanvasElement): void {
  const pixels = canvas.width * canvas.height;
  if (!look || !isStudioRasterPictureReusable(src) || pixels <= 0 || pixels > STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS
    || src.length + look.length > STUDIO_RASTER_PICTURE_STORE_MAX_CHARS) return;
  try {
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const context = copy.getContext("2d");
    if (!context) return;
    context.drawImage(canvas, 0, 0);
    put({ src, look, picture: copy, pixels, kind: "filtered" });
  } catch {
    // 메모리가 모자라면 다음 노드가 다시 계산한다.
  }
}

export function readStudioFilteredPicture(src: string, look: string): HTMLCanvasElement | undefined {
  return look ? bySrc.get(src)?.get(look)?.picture as HTMLCanvasElement | undefined : undefined;
}

/** 캔버스 화면을 떠날 때 모두 놓는다. 회차를 올려 늦게 끝난 읽기도 담기지 않게 한다. */
export function clearStudioRasterPictureStore(): void {
  epoch += 1;
  for (const cancel of pending.keys()) cancel();
  pending.clear();
  pendingChars = 0;
  bySrc.clear();
  entries.clear();
  totals.decoded = 0;
  totals.filtered = 0;
  chars = 0;
}

export function studioRasterPictureStoreEpoch(): number {
  return epoch;
}

export function snapshotStudioRasterPictureStore(): {
  readonly entryCount: number; readonly pixels: number; readonly filteredPixels: number; readonly chars: number; readonly pendingChars: number;
} {
  return { entryCount: entries.size, pixels: totals.decoded, filteredPixels: totals.filtered, chars, pendingChars };
}
