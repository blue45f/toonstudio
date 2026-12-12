import { CREATIVE_INPUT_LIMITS, creativeBlobDataUrl, decodeCreativeImage } from "../../generative/creative-tools/creative-input";
import { comicReference, validateComicImageSize } from "../comic-image-io";

export type Point = { lat: number; lon: number };
export interface LocationPhoto {
  name: string;
  place: string;
  point: Point | null;
  file: File;
  thumbnail: string;
}

export function coordinates(value: string): Point | null {
  const pair = /^([+-]?\d{1,3}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)$/u.exec(value.trim());
  if (!pair) return null;
  const lat = Number(pair[1]), lon = Number(pair[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

export function tourCoordinates(description: string): string {
  const pair = description.split(" · ").find(part => part.startsWith("좌표 "))?.slice(3) ?? "";
  return coordinates(pair) ? pair : "";
}

const normalized = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
export function matchingPhotos(photos: readonly LocationPhoto[], filter: string) {
  const query = normalized(filter);
  return photos.filter(({ name, place, point }) =>
    normalized([place, name, point ? point.lat + "," + point.lon : ""].join(" ")).includes(query));
}

// 겹치는 지점은 한 칸에 묶는다. 지도 타일·위치 조회 없이 검색된 사진의 상대적인 동서남북을 표시한다.
export function locationGrid(photos: readonly LocationPhoto[]) {
  const located = photos.flatMap((photo, index) => photo.point ? [{ index, ...photo.point }] : []);
  if (!located.length) return null;
  const latitudes = located.map(p => p.lat), longitudes = located.map(p => p.lon);
  const south = Math.min(...latitudes), north = Math.max(...latitudes);
  const west = Math.min(...longitudes), east = Math.max(...longitudes);
  const cells = new Map<number, number[]>();
  for (const { index, lat, lon } of located) {
    const col = west === east ? 1 : Math.round(3 * (lon - west) / (east - west));
    const row = north === south ? 1 : Math.round(2 * (north - lat) / (north - south));
    const id = row * 4 + col;
    cells.set(id, [...(cells.get(id) ?? []), index]);
  }
  return { south, north, west, east, cells };
}

/** 브라우저가 방향을 적용한 픽셀만 넘긴다. 원본 이름·위치·기타 EXIF는 사본에 싣지 않는다. */
export async function prepareLocationPhoto(file: File, signal: AbortSignal) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > CREATIVE_INPUT_LIMITS.imageBytes)
    throw new RangeError("photo");
  const source = comicReference(await creativeBlobDataUrl(file, signal));
  const image = await decodeCreativeImage(source, signal);
  const canvas = document.createElement("canvas");
  try {
    signal.throwIfAborted();
    if (image.naturalWidth !== 2 * image.naturalHeight) throw new RangeError("ratio");
    canvas.width = Math.min(2048, image.naturalWidth);
    canvas.height = canvas.width / 2;
    validateComicImageSize(canvas.width, canvas.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/png"));
    signal.throwIfAborted();
    if (!png || png.type !== "image/png" || !png.size || png.size > CREATIVE_INPUT_LIMITS.imageBytes) throw new RangeError("copy");
    canvas.width = 240; canvas.height = 120;
    ctx.drawImage(image, 0, 0, 240, 120);
    return {
      thumbnail: canvas.toDataURL("image/jpeg", 0.8),
      file: new File([png], "panorama.png", { type: png.type, lastModified: 0 }),
    };
  } finally {
    image.removeAttribute("src");
    canvas.width = canvas.height = 0;
  }
}
