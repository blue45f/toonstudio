import {
  assertIllustrationRaster,
  throwIfIllustrationAborted,
  type IllustrationRaster,
} from "./illustration-raster";

/** 모든 출력 레이어의 합. 원본 4MP는 네 장, 2MP는 여덟 장으로 나눌 수 있다. */
export const ILLUSTRATION_MAX_SEPARATED_PIXELS = 16_777_216;

export interface IllustrationPixelLayer extends IllustrationRaster {
  readonly name: string;
  readonly blendMode: "normal" | "multiply" | "screen";
}

export function assertIllustrationSeparationBudget(source: IllustrationRaster, count: number): void {
  assertIllustrationRaster(source);
  if (!Number.isSafeInteger(count) || count < 1 || count > 8
    || source.width * source.height * count > ILLUSTRATION_MAX_SEPARATED_PIXELS) {
    throw new RangeError("분리할 레이어의 전체 픽셀이 안전 한도를 넘었어요. 선택 영역을 줄여 주세요.");
  }
}

function luminance(data: Uint8ClampedArray, offset: number): number {
  return data[offset] * 0.2126 + data[offset + 1] * 0.7152 + data[offset + 2] * 0.0722;
}

/**
 * 전경을 위에, 배경을 아래에 놓았을 때 원래 알파가 되도록 배경 알파를 역산한다.
 * 입력 마스크는 모델이 반환한 전경 알파이며 원본 알파를 넘지 못한다.
 * 가려진 배경을 상상해서 채우는 인페인팅은 하지 않는다.
 */
export function splitIllustrationForeground(
  source: IllustrationRaster,
  foregroundAlpha: Uint8ClampedArray,
  signal?: AbortSignal,
): { readonly foreground: IllustrationRaster; readonly background: IllustrationRaster } {
  throwIfIllustrationAborted(signal);
  assertIllustrationRaster(source);
  const pixels = source.width * source.height;
  if (!(foregroundAlpha instanceof Uint8ClampedArray) || foregroundAlpha.length !== pixels) {
    throw new RangeError("전경 마스크 크기가 원본과 달라요.");
  }
  const foreground = new Uint8ClampedArray(source.data);
  const background = new Uint8ClampedArray(source.data);
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    if (pixel % source.width === 0) throwIfIllustrationAborted(signal);
    const offset = pixel * 4 + 3;
    const original = source.data[offset];
    const front = Math.min(original, foregroundAlpha[pixel]);
    foreground[offset] = front;
    background[offset] = front === 255 ? 0 : Math.round((original - front) * 255 / (255 - front));
  }
  throwIfIllustrationAborted(signal);
  return {
    foreground: { width: source.width, height: source.height, data: foreground },
    background: { width: source.width, height: source.height, data: background },
  };
}

/** 가장 밝은 인접 픽셀은 어두운 경계 아래 밑색의 근사치로만 쓴다. */
function brighterNeighbor(source: IllustrationRaster, x: number, y: number, ownLuma: number): number {
  let best = (y * source.width + x) * 4;
  let maximum = ownLuma;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= source.width || ny >= source.height) continue;
    const candidate = (ny * source.width + nx) * 4;
    if (source.data[candidate + 3] === 0) continue;
    const light = luminance(source.data, candidate);
    if (light > maximum) { maximum = light; best = candidate; }
  }
  return best;
}

function separateTones(source: IllustrationRaster, prefix: string, signal?: AbortSignal): IllustrationPixelLayer[] {
  const base = new Uint8ClampedArray(source.data);
  const ink = new Uint8ClampedArray(base.length);
  const shadow = new Uint8ClampedArray(base.length);
  const highlight = new Uint8ClampedArray(base.length);
  for (let y = 0; y < source.height; y += 1) {
    throwIfIllustrationAborted(signal);
    for (let x = 0; x < source.width; x += 1) {
      const offset = (y * source.width + x) * 4;
      // 반투명 경계 위에 다른 알파를 더하면 원본이 진해진다. 경계는 밑색에 그대로 보존한다.
      if (source.data[offset + 3] !== 255) continue;
      const light = luminance(source.data, offset);
      const neighbor = light < 80 ? brighterNeighbor(source, x, y, light) : offset;
      if (neighbor !== offset && luminance(source.data, neighbor) - light > 32) {
        ink.set(source.data.subarray(offset, offset + 4), offset);
        for (let channel = 0; channel < 3; channel += 1) base[offset + channel] = source.data[neighbor + channel];
        continue;
      }
      const level = Math.round(light / 42.5) * 42.5;
      const minimum = Math.min(source.data[offset], source.data[offset + 1], source.data[offset + 2]);
      const maximum = Math.max(source.data[offset], source.data[offset + 1], source.data[offset + 2]);
      const darker = light < level;
      const amount = darker
        ? Math.min(0.45, (level - light) / Math.max(1, level), (255 - maximum) / 255)
        : Math.min(0.45, (light - level) / Math.max(1, 255 - level), minimum / 255);
      const alpha = Math.max(0, Math.floor(amount * 255));
      if (alpha === 0) continue;
      const overlay = darker ? shadow : highlight;
      const color = darker ? 0 : 255;
      overlay[offset] = color;
      overlay[offset + 1] = color;
      overlay[offset + 2] = color;
      overlay[offset + 3] = alpha;
      for (let channel = 0; channel < 3; channel += 1) {
        // O = B·(1−a) + C·a를 B에 대해 풀어, 합성 RGB 오차를 정수 반올림 이내로 제한한다.
        base[offset + channel] = Math.round((source.data[offset + channel] * 255 - color * alpha) / (255 - alpha));
      }
    }
  }
  const layer = (name: string, data: Uint8ClampedArray): IllustrationPixelLayer => ({
    name: prefix + name, width: source.width, height: source.height, data, blendMode: "normal",
  });
  return [layer("선화", ink), layer("하이라이트", highlight), layer("음영", shadow), layer("밑색", base)];
}

/** 위→아래 네 장 또는 전경/배경 여덟 장. 원본 PSD의 의미 레이어 복원은 아니다. */
export function separateIllustrationLayers(
  source: IllustrationRaster,
  options: { readonly foregroundAlpha?: Uint8ClampedArray; readonly signal?: AbortSignal } = {},
): readonly IllustrationPixelLayer[] {
  throwIfIllustrationAborted(options.signal);
  assertIllustrationSeparationBudget(source, options.foregroundAlpha ? 8 : 4);
  if (!options.foregroundAlpha) return separateTones(source, "", options.signal);
  const split = splitIllustrationForeground(source, options.foregroundAlpha, options.signal);
  const result = [
    ...separateTones(split.foreground, "전경 · ", options.signal),
    ...separateTones(split.background, "배경 · ", options.signal),
  ];
  throwIfIllustrationAborted(options.signal);
  return result;
}

/** 실제 source-over 합성. 중간 픽셀을 정수로 반올림하지 않아 알파 경계의 검증에도 쓴다. */
export function compositeIllustrationPixelLayers(
  layers: readonly IllustrationPixelLayer[],
  signal?: AbortSignal,
): IllustrationRaster {
  throwIfIllustrationAborted(signal);
  const first = layers[0];
  if (!first) throw new RangeError("합성할 레이어가 없어요.");
  assertIllustrationSeparationBudget(first, layers.length);
  for (const layer of layers) {
    assertIllustrationRaster(layer);
    if (layer.width !== first.width || layer.height !== first.height) throw new RangeError("레이어 크기가 서로 달라요.");
    if (!["normal", "multiply", "screen"].includes(layer.blendMode)) throw new RangeError("지원하지 않는 혼합 모드예요.");
  }
  const output = new Uint8ClampedArray(first.data.length);
  for (let pixel = 0; pixel < first.width * first.height; pixel += 1) {
    if (pixel % first.width === 0) throwIfIllustrationAborted(signal);
    const offset = pixel * 4;
    let alpha = 0;
    const premultiplied = [0, 0, 0];
    for (let index = layers.length - 1; index >= 0; index -= 1) {
      const layer = layers[index];
      const sourceAlpha = layer.data[offset + 3] / 255;
      if (sourceAlpha === 0) continue;
      for (let channel = 0; channel < 3; channel += 1) {
        const sourceColor = layer.data[offset + channel] / 255;
        const backColor = alpha > 0 ? premultiplied[channel] / alpha : 0;
        const blend = layer.blendMode === "multiply" ? backColor * sourceColor
          : layer.blendMode === "screen" ? backColor + sourceColor - backColor * sourceColor : sourceColor;
        premultiplied[channel] = (1 - sourceAlpha) * premultiplied[channel]
          + sourceAlpha * ((1 - alpha) * sourceColor + alpha * blend);
      }
      alpha = sourceAlpha + alpha * (1 - sourceAlpha);
    }
    output[offset + 3] = Math.round(alpha * 255);
    if (alpha > 0) for (let channel = 0; channel < 3; channel += 1) {
      output[offset + channel] = Math.round(premultiplied[channel] * 255 / alpha);
    }
  }
  throwIfIllustrationAborted(signal);
  return { width: first.width, height: first.height, data: output };
}
