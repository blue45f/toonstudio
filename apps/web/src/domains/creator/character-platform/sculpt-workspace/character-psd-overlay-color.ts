/** Calibrate independent overlay RGB against successive captured appearance stages.
 * Raw coverage, crop and layer opacity are retained; the best representable byte-space
 * Normal colour is clamped, so a linear-light WebGL blend need not be exactly reproducible.
 */
import { isCharacterPsdCroppedLayer, type CharacterPsdCroppedLayer } from "./character-psd-eye-highlight";

function validateFrames(
  width: number, height: number, before: Uint8ClampedArray, after: Uint8ClampedArray,
): void {
  const bytes = width * height * 4;
  if (!Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(height) || height <= 0
    || !Number.isSafeInteger(bytes) || !(before instanceof Uint8ClampedArray)
    || !(after instanceof Uint8ClampedArray) || before.length !== bytes || after.length !== bytes) {
    throw new RangeError("오버레이 참조 프레임 크기가 올바르지 않아요.");
  }
}

function calibrateCrop<T extends CharacterPsdCroppedLayer>(
  layer: T, width: number, height: number, before: Uint8ClampedArray, after: Uint8ClampedArray,
  solve: (rawAlpha: number, pixel: number, channel: number) => number | undefined,
): T {
  validateFrames(width, height, before, after);
  const { left, top, width: cropWidth, height: cropHeight, rgba } = layer;
  if (!isCharacterPsdCroppedLayer({ left, top, width: cropWidth, height: cropHeight, rgba }, width, height)) {
    throw new RangeError("오버레이의 잘린 영역이 참조 프레임 범위를 벗어나요.");
  }
  const calibrated = new Uint8ClampedArray(rgba);
  for (let y = 0; y < cropHeight; y += 1) {
    for (let x = 0; x < cropWidth; x += 1) {
      const offset = (y * cropWidth + x) * 4;
      const alpha = rgba[offset + 3] / 255;
      if (alpha === 0) continue;
      const pixel = ((top + y) * width + left + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const value = solve(alpha, pixel, channel);
        if (value !== undefined) calibrated[offset + channel] = value;
      }
    }
  }
  return { ...layer, rgba: calibrated };
}

/** Eye lives inside the masked character group: the silhouette owns alpha separately.
 * Match straight target RGB over the clean shaded body's straight RGB, not its premul colour.
 * A transparent body or target has no observable straight colour; leave the raw sample alone.
 */
export function compensateCharacterEyeRgb<T extends CharacterPsdCroppedLayer>(
  layer: T, shaded: Uint8ClampedArray, eyeReference: Uint8ClampedArray, width: number, height: number,
): T {
  return calibrateCrop(layer, width, height, shaded, eyeReference, (alpha, pixel, channel) => {
    if (alpha === 1 || !shaded[pixel + 3] || !eyeReference[pixel + 3]) return undefined;
    return (eyeReference[pixel + channel] - shaded[pixel + channel] * (1 - alpha)) / alpha;
  });
}

/** Pen lives above the masked body/outline. Each stage pair must differ only by this pen
 * layer; no residual from earlier corrected layers is assigned to it. For split pen layers,
 * raw coverage is multiplied by the original layer opacity only in the solve, never in bytes.
 * Pass opacity zero for a hidden layer to keep its raw bytes. Full-frame passes can be supplied as a full crop.
 */
export function compensateCharacterPenRgb<T extends CharacterPsdCroppedLayer>(
  layer: T, before: Uint8ClampedArray, after: Uint8ClampedArray, width: number, height: number, opacity: number,
): T {
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
    throw new RangeError("펜선 레이어 불투명도가 올바르지 않아요.");
  }
  return calibrateCrop(layer, width, height, before, after, (rawAlpha, pixel, channel) => {
    if (opacity === 0 || (opacity === 1 && rawAlpha === 1)) return undefined;
    const alpha = rawAlpha * opacity;
    const previous = before[pixel + channel] * before[pixel + 3] / 255;
    const target = after[pixel + channel] * after[pixel + 3] / 255;
    return (target - previous * (1 - alpha)) / alpha;
  });
}
