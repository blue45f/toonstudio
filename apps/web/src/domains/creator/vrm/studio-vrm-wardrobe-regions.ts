/**
 * 의상 부위별 색 · 무늬(G09) — 영역 목록, 실효 색 계산, 영역 편집(같은 색 영역 함께 바꾸기 포함).
 *
 * three 를 가져오지 않는다. 런타임 재질 적용은 `studio-vrm-garment-region-material.ts` 가 한다.
 *
 * 하위 호환: 영역 값이 없는 장착(v1 · 단일 색 문서)은 모든 영역이 옷 색을 따른다. 조각에 디자인 기본색(단추 금색,
 * 셔츠 앞여밈 회색 등)이 있으면 그 색을 따른다 — 예전 문서가 예전과 똑같이 보이게 하는 규칙이다.
 */
import {
  GARMENT_COLOR_REGION_IDS,
  normalizeGarmentHex,
  sanitizeGarmentPattern,
  sanitizeGarmentRegionStyles,
  type GarmentColorRegionId,
  type GarmentPattern,
  type GarmentRegionStyle,
} from "../contracts/character-document-v3/character-garment-look";

import { buildGarmentParts, FALLBACK_WARDROBE_METRICS, WARDROBE_SLOTS, wardrobeItemById } from "./studio-vrm-wardrobe";

import type { GarmentPart, WardrobeEquip, WardrobeSlot, WardrobeState } from "./studio-vrm-wardrobe";

export const GARMENT_REGION_LABELS: Readonly<Record<GarmentColorRegionId, string>> = Object.freeze({
  body: "몸판",
  sleeve: "소매",
  collar: "깃",
  cuff: "소맷단·밑단",
  hem: "밑단",
  button: "단추",
  trim: "장식선",
  lining: "안단",
  pocket: "주머니",
  belt: "허리띠",
  hood: "후드",
  bow: "리본",
  shoulder: "어깨 장식",
  sole: "밑창",
  toe: "앞코",
  heel: "굽",
  strap: "끈",
  shaft: "부츠목",
});

export interface WardrobeItemRegion {
  readonly region: GarmentColorRegionId;
  /** 이 영역 조각의 디자인 기본색. 없으면 옷 색을 따른다. */
  readonly designColor: string | null;
  readonly partCount: number;
}

const regionCache = new Map<string, readonly WardrobeItemRegion[]>();

/**
 * 아이템이 실제로 그리는 영역 목록(영역 id 순서). 천 물리 치마(XPBD)는 천 한 장으로 그리므로 몸판 하나다.
 * 재단 치수와 상관없이 영역 구성은 같으므로 기본 치수로 한 번 만들어 둔다.
 */
export function listWardrobeItemRegions(itemId: string): readonly WardrobeItemRegion[] {
  const cached = regionCache.get(itemId);
  if (cached) return cached;
  const def = wardrobeItemById(itemId);
  if (!def) return [];
  const parts: readonly GarmentPart[] = def.geometrySource === "xpbd-skirt-v1"
    ? [{ bone: "hips", shape: { kind: "sphere", r: 1 }, offset: [0, 0, 0], colorRegion: "body" }]
    : buildGarmentParts(itemId, FALLBACK_WARDROBE_METRICS, 1);
  const byRegion = new Map<GarmentColorRegionId, { designColor: string | null; partCount: number }>();
  for (const part of parts) {
    const region = part.colorRegion ?? "body";
    const entry = byRegion.get(region) ?? { designColor: normalizeGarmentHex(part.color), partCount: 0 };
    entry.partCount += 1;
    byRegion.set(region, entry);
  }
  const list = GARMENT_COLOR_REGION_IDS
    .filter((region) => byRegion.has(region))
    .map((region) => Object.freeze({ region, ...byRegion.get(region)! }));
  regionCache.set(itemId, Object.freeze(list));
  return list;
}

/** 조각 하나의 실효 색: 영역 색 → 조각 디자인색 → 옷 색. */
export function resolveGarmentPartColor(
  equip: Pick<WardrobeEquip, "color" | "regions">,
  part: Pick<GarmentPart, "color" | "colorRegion"> | null,
): string {
  const region = part?.colorRegion;
  return (region ? equip.regions?.[region]?.color : undefined) ?? normalizeGarmentHex(part?.color) ?? equip.color;
}

export function resolveGarmentPartPattern(
  equip: Pick<WardrobeEquip, "regions">,
  part: Pick<GarmentPart, "colorRegion"> | null,
): GarmentPattern | null {
  const region = part?.colorRegion ?? "body";
  return equip.regions?.[region]?.pattern ?? null;
}

/** 영역의 실효 색(목록 표시 · 같은 색 비교용). */
export function wardrobeRegionColor(equip: WardrobeEquip, region: GarmentColorRegionId): string {
  const item = listWardrobeItemRegions(equip.itemId).find((entry) => entry.region === region);
  return equip.regions?.[region]?.color ?? item?.designColor ?? equip.color;
}

/** 이 아이템이 그리는 모든 영역의 실효 색. 영역 값이 없는 v1 장착은 디자인색 조각 밖의 모든 영역이 옷 색이다. */
export function wardrobeRegionColors(equip: WardrobeEquip): Readonly<Partial<Record<GarmentColorRegionId, string>>> {
  return Object.fromEntries(listWardrobeItemRegions(equip.itemId).map((entry) => [entry.region, wardrobeRegionColor(equip, entry.region)]));
}

export interface WardrobeRegionTarget {
  readonly slot: WardrobeSlot;
  readonly region: GarmentColorRegionId;
}

export interface WardrobeRegionPatch {
  /** `null` = 영역 색 지우기(옷 색 · 디자인색을 다시 따른다). */
  readonly color?: string | null;
  /** `null` = 무늬 지우기. */
  readonly pattern?: GarmentPattern | null;
}

function withRegionStyle(equip: WardrobeEquip, region: GarmentColorRegionId, patch: WardrobeRegionPatch): WardrobeEquip {
  const current: GarmentRegionStyle = equip.regions?.[region] ?? {};
  const next: { color?: string; pattern?: GarmentPattern } = { ...current };
  if (patch.color !== undefined) {
    const color = patch.color === null ? null : normalizeGarmentHex(patch.color);
    if (color) next.color = color;
    else delete next.color;
  }
  if (patch.pattern !== undefined) {
    const pattern = patch.pattern === null ? null : sanitizeGarmentPattern(patch.pattern);
    if (pattern) next.pattern = pattern;
    else delete next.pattern;
  }
  const regions = sanitizeGarmentRegionStyles({ ...equip.regions, [region]: next });
  const { regions: _previous, ...rest } = equip;
  return regions ? { ...rest, regions } : rest;
}

/**
 * 영역 하나의 색 · 무늬를 바꾼다. `matchSameColor` 이면 바꾸기 전 그 영역과 같은 실효 색을 가진 모든 입은 옷의
 * 모든 영역(다른 슬롯 포함)도 같은 색으로 바꾼다. 무늬는 고른 영역에만 적용한다.
 */
export function applyWardrobeRegionStyle(
  state: WardrobeState,
  target: WardrobeRegionTarget,
  patch: WardrobeRegionPatch,
  options: { readonly matchSameColor?: boolean } = {},
): WardrobeState {
  const equip = state[target.slot];
  if (!equip || !listWardrobeItemRegions(equip.itemId).some((entry) => entry.region === target.region)) return state;
  const next: WardrobeState = { ...state, [target.slot]: withRegionStyle(equip, target.region, patch) };
  const color = patch.color ? normalizeGarmentHex(patch.color) : null;
  if (!options.matchSameColor || !color) return next;
  const before = wardrobeRegionColor(equip, target.region);
  for (const slot of WARDROBE_SLOTS) {
    let current = next[slot];
    if (!current) continue;
    const source = state[slot]!;
    for (const entry of listWardrobeItemRegions(current.itemId)) {
      if (slot === target.slot && entry.region === target.region) continue;
      if (wardrobeRegionColor(source, entry.region) !== before) continue;
      current = withRegionStyle(current, entry.region, { color });
    }
    next[slot] = current;
  }
  return next;
}

/** 영역 하나를 기본(옷 색 · 디자인색, 무늬 없음)으로 되돌린다. */
export function resetWardrobeRegion(state: WardrobeState, target: WardrobeRegionTarget): WardrobeState {
  return applyWardrobeRegionStyle(state, target, { color: null, pattern: null });
}

/** 영역 값을 가진 슬롯 목록(문서 투영 · 비교용). */
export function wardrobeSlotsWithRegions(state: WardrobeState): readonly WardrobeSlot[] {
  return WARDROBE_SLOTS.filter((slot) => Boolean(state[slot]?.regions));
}
