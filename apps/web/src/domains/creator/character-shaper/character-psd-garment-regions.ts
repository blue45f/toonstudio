/**
 * PSD 밑색의 의상 부위 마스크(G09) — 순수 모듈(장면 · 렌더러 · DOM 없음, 작업자에서도 쓴다).
 *
 * 캡처는 부위(영역)마다 가림을 반영한 마스크를 그린 뒤, 픽셀마다 알파가 가장 큰 영역 번호를 R 채널에 담은 패스
 * 하나(`garment-regions`)로 합친다. 범례(번호 → 부모 마스크 · 이름)는 요청에 따로 싣는다. 조립은 「상의」 ·
 * 「하의」 · 「신발」 밑색 레이어를 그 부위 레이어들과 나머지로 **나눌 뿐** 픽셀을 새로 만들지 않는다. 그래서
 * 나눈 레이어를 다시 합치면 나누기 전 레이어와 픽셀 단위로 같다.
 */
export const CHARACTER_PSD_GARMENT_REGION_MASKS = ["mask-top", "mask-bottom", "mask-shoes"] as const;
export type CharacterPsdGarmentRegionMask = (typeof CHARACTER_PSD_GARMENT_REGION_MASKS)[number];

/** 한 PSD 에 넣는 의상 부위 수 상한. 레이어 이름 · 렌더 횟수 예산을 지킨다. */
export const CHARACTER_PSD_MAX_GARMENT_REGIONS = 16;

export interface CharacterGarmentRegionLegendEntry {
  /** 1부터. 0 은 "부위 없음"이다. */
  readonly index: number;
  readonly mask: CharacterPsdGarmentRegionMask;
  readonly label: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isCharacterGarmentRegionLegend(value: unknown): value is readonly CharacterGarmentRegionLegendEntry[] {
  if (!Array.isArray(value) || value.length > CHARACTER_PSD_MAX_GARMENT_REGIONS) return false;
  const seen = new Set<number>();
  return value.every((entry: unknown) => {
    if (!isRecord(entry) || Object.keys(entry).length !== 3 || typeof entry.index !== "number" || !Number.isSafeInteger(entry.index)
      || entry.index < 1 || entry.index > CHARACTER_PSD_MAX_GARMENT_REGIONS || seen.has(entry.index)
      || !(CHARACTER_PSD_GARMENT_REGION_MASKS as readonly unknown[]).includes(entry.mask)
      || typeof entry.label !== "string" || entry.label.length < 1 || entry.label.length > 80) return false;
    seen.add(entry.index);
    return true;
  });
}

/** 영역별 알파 마스크들을 번호 패스 하나로 합친다(픽셀마다 알파가 가장 큰 영역, 같으면 앞 번호). */
export function combineCharacterGarmentRegionMasks(masks: readonly Uint8ClampedArray[], pixelCount: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixelCount * 4);
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    let best = 0;
    let bestAlpha = 0;
    for (let index = 0; index < masks.length; index += 1) {
      const alpha = masks[index]![pixel * 4 + 3]!;
      if (alpha > bestAlpha) { bestAlpha = alpha; best = index + 1; }
    }
    if (best > 0) {
      out[pixel * 4] = best;
      out[pixel * 4 + 3] = 255;
    }
  }
  return out;
}

export interface CharacterGarmentRegionSplit {
  readonly regions: readonly { readonly label: string; readonly pixels: Uint8ClampedArray }[];
  /** 어느 부위에도 들지 않은 나머지(빈 배열이면 없다). */
  readonly remainder: Uint8ClampedArray | null;
}

/**
 * 부모 밑색 레이어(`part`)를 부위별로 나눈다. 부위가 둘 미만이면 나누지 않는다(null) — 레이어 하나를 둘로 쪼개는
 * 것은 정보가 없다.
 */
export function splitCharacterGarmentRegions(
  part: Uint8ClampedArray,
  regionPass: Uint8ClampedArray,
  legend: readonly CharacterGarmentRegionLegendEntry[],
  mask: CharacterPsdGarmentRegionMask,
): CharacterGarmentRegionSplit | null {
  const own = legend.filter((entry) => entry.mask === mask);
  if (own.length < 2 || regionPass.length !== part.length) return null;
  const byIndex = new Map(own.map((entry) => [entry.index, new Uint8ClampedArray(part.length)]));
  const remainder = new Uint8ClampedArray(part.length);
  let remainderPixels = 0;
  for (let i = 0; i < part.length; i += 4) {
    if (part[i + 3] === 0) continue;
    const target = byIndex.get(regionPass[i + 3]! > 0 ? regionPass[i]! : 0);
    if (target) target.set(part.subarray(i, i + 4), i);
    else { remainder.set(part.subarray(i, i + 4), i); remainderPixels += 1; }
  }
  const regions = own.flatMap((entry) => {
    const pixels = byIndex.get(entry.index)!;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! > 0) return [{ label: entry.label, pixels }];
    return [];
  });
  if (regions.length < 2) return null;
  return { regions, remainder: remainderPixels > 0 ? remainder : null };
}
