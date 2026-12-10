import { parseStudioProceduralSvgRenderUri } from "@toonstudio/contracts/studio-procedural-svg";
import { sha256HexPortable } from "../studio-sha256";
import { reserveStudioRasterSourceBudget, studioRasterSourceResidentBudget,
  type StudioRasterSourceBudgetReservation, type StudioRasterSourceLease, type StudioRasterSourceLeaseOptions } from "./studio-raster-source-lease";

const MAX_SVG_BYTES = 256 * 1_024;
const MAX_PIXELS = 64 * 1_024 * 1_024;
const MAX_CACHE_BYTES = 2 * 1_024 * 1_024;
interface RenderedSource { readonly svg: string; readonly src: string; readonly width: number; readonly height: number; readonly bytes: number }
const cache = new Map<string, RenderedSource>();
let cacheBytes = 0;
function cancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("벡터 표시가 취소됐어요.", "AbortError");
}
async function render(uri: string): Promise<RenderedSource> {
  const source = parseStudioProceduralSvgRenderUri(uri);
  if (!source) throw new Error("벡터 편집 원본 주소가 손상됐어요.");
  const cached = cache.get(uri);
  if (cached) { cache.delete(uri); cache.set(uri, cached); return cached; }
  const { buildStudioProceduralSvgAsset } = await import("../lettering/studio-procedural-svg-render");
  const asset = await buildStudioProceduralSvgAsset(source);
  const bytes = new TextEncoder().encode(asset.svg).byteLength;
  if (!Number.isFinite(asset.width) || !Number.isFinite(asset.height) || asset.width <= 0 || asset.height <= 0
    || asset.width * asset.height > MAX_PIXELS || bytes > MAX_SVG_BYTES) throw new Error("생성한 벡터의 표시 크기가 안전 한도를 넘었어요.");
  const result = { svg: asset.svg, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(asset.svg)}`,
    width: Math.ceil(asset.width), height: Math.ceil(asset.height), bytes };
  // SVG 출력은 언제든 원본에서 다시 만들 수 있다. 미사용 출력은 제한된 LRU에서만 보관한다.
  while (cache.size >= 24 || cacheBytes + result.src.length * 2 > MAX_CACHE_BYTES) {
    const first = cache.entries().next().value;
    if (!first) break;
    cache.delete(first[0]); cacheBytes -= first[1].src.length * 2;
  }
  if (result.src.length * 2 <= MAX_CACHE_BYTES) { cache.set(uri, result); cacheBytes += result.src.length * 2; }
  return result;
}

/** 새 참여자와 내보내기가 같은 파라미터로 생성하고, 렌더가 끝날 때 메모리 예약을 해제한다. */
export async function acquireStudioProceduralSvgSource(uri: string, options: StudioRasterSourceLeaseOptions): Promise<StudioRasterSourceLease> {
  cancelled(options.signal);
  const asset = await render(uri);
  cancelled(options.signal);
  const pixels = asset.width * asset.height;
  for (const limit of [options.maxSourceBytes, options.maxPixels]) {
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit <= 0)) throw new Error("벡터 표시 한도가 잘못됐어요.");
  }
  if (asset.bytes > Math.min(options.maxSourceBytes ?? MAX_SVG_BYTES, MAX_SVG_BYTES)
    || pixels > Math.min(options.maxPixels ?? MAX_PIXELS, MAX_PIXELS)) throw new Error("벡터 표시 메모리 한도를 넘었어요.");
  const hash = sha256HexPortable(new TextEncoder().encode(asset.svg));
  const request = { consumer: options.consumer ?? "studio-procedural-svg", contentHash: `sha256:${hash}` as const,
    sourceBytes: asset.bytes, decodedPixels: pixels, decodedRgbaBytes: pixels * 4 };
  const budgets = options.budget && options.budget !== studioRasterSourceResidentBudget
    ? [studioRasterSourceResidentBudget, options.budget] : [studioRasterSourceResidentBudget];
  const reservations: StudioRasterSourceBudgetReservation[] = [];
  try {
    for (const budget of budgets) {
      const reservation = await reserveStudioRasterSourceBudget(budget, request, options.signal);
      if (!reservation) throw new Error("벡터 표시 메모리를 확보하지 못했어요.");
      reservations.push(reservation);
    }
    cancelled(options.signal);
  } catch (error) {
    for (const reservation of reservations) reservation.release();
    throw error;
  }
  let released = false;
  return { kind: "procedural-svg", src: asset.src, blob: new Blob([asset.svg], { type: "image/svg+xml" }), receipt: null,
    release() { if (released) return; released = true; for (const reservation of reservations) reservation.release(); } };
}
