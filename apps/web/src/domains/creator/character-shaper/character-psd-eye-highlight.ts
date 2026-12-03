/**
 * PSD 「눈 하이라이트」 레이어(G10) — 잘라 낸 래스터 하나. 렌더러 · DOM 을 가져오지 않는 순수 모듈이라 작업자도 쓴다.
 *
 * 하이라이트는 두 눈의 작은 영역에만 있다. 그래서 전체 크기 패스(최대 2048² RGBA)로 보내지 않고 덮인 픽셀의 경계
 * 상자만 잘라 보낸다. 패스 상한(`CHARACTER_PSD_MAX_PASSES`)은 그대로이고, 바이트는 패스와 같은 입력 예산
 * (`CHARACTER_PSD_MAX_INPUT_BYTES`) 안에서 센다. PSD 레이어도 같은 경계로 쓴다(포토샵 · CSP 는 잘린 레이어를 그대로 읽는다).
 */
export const CHARACTER_PSD_EYE_HIGHLIGHT_LAYER_NAME = "눈 하이라이트";

export interface CharacterPsdCroppedLayer {
  /** 프레임 안에서 잘라 낸 사각형(px). */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** 사각형의 straight-alpha RGBA8(행 우선, 위가 첫 행). */
  readonly rgba: Uint8ClampedArray;
}

/** 알파가 0 이 아닌 픽셀의 경계 상자로 자른다. 덮인 픽셀이 없으면 null. */
export function cropCharacterPsdLayer(rgba: Uint8ClampedArray, width: number, height: number): CharacterPsdCroppedLayer | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  const cropWidth = maxX - minX + 1;
  const cropHeight = maxY - minY + 1;
  const cropped = new Uint8ClampedArray(cropWidth * cropHeight * 4);
  for (let row = 0; row < cropHeight; row += 1) {
    const from = ((minY + row) * width + minX) * 4;
    cropped.set(rgba.subarray(from, from + cropWidth * 4), row * cropWidth * 4);
  }
  return { left: minX, top: minY, width: cropWidth, height: cropHeight, rgba: cropped };
}

function count(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

/** 프레임(`frameWidth` × `frameHeight`) 안의 올바른 잘린 레이어인지. 픽셀은 훑지 않는다. */
export function isCharacterPsdCroppedLayer(value: unknown, frameWidth: number, frameHeight: number): value is CharacterPsdCroppedLayer {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const layer = value as Record<string, unknown>;
  const keys = Object.keys(layer);
  if (keys.length !== 5 || !["left", "top", "width", "height", "rgba"].every((key) => keys.includes(key))) return false;
  if (!count(layer.left, 0, frameWidth - 1) || !count(layer.top, 0, frameHeight - 1)) return false;
  if (!count(layer.width, 1, frameWidth - layer.left) || !count(layer.height, 1, frameHeight - layer.top)) return false;
  return layer.rgba instanceof Uint8ClampedArray && layer.rgba.buffer instanceof ArrayBuffer
    && layer.rgba.byteLength === layer.width * layer.height * 4;
}
