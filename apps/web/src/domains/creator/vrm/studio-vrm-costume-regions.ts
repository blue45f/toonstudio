/**
 * 모델 원본 의상의 재질 영역 편집(G09) — 순수 함수. 런타임 적용은 `applyStudioVrmCostumeState` 가 한다.
 *
 * 영역의 실효 색 = 영역 색 → 메시 색(`recolor`) → 재질 원래 색. "같은 색 영역 함께 바꾸기"는 이 실효 색이 같은
 * 영역을 모두 바꾼다.
 */
import { normalizeGarmentHex, sanitizeCostumeRegionStyles } from "../contracts/character-document-v3/character-garment-look";

import type { CostumeState } from "./studio-vrm-costume";

export interface CostumeRegionRef {
  readonly key: string;
  readonly meshKey: string;
  readonly baseHex: string;
}

export function costumeRegionColor(state: CostumeState, region: CostumeRegionRef): string {
  return state.regions?.[region.key]?.color ?? state.recolor[region.meshKey] ?? region.baseHex;
}

export function costumeRegionLabel(state: CostumeState, region: CostumeRegionRef & { readonly defaultLabel: string }): string {
  return state.regions?.[region.key]?.label ?? region.defaultLabel;
}

export interface CostumeRegionPatch {
  /** `null` = 영역 색 지우기. */
  readonly color?: string | null;
  /** 빈 문자열 · `null` = 재질 이름으로 되돌리기. */
  readonly label?: string | null;
}

function patchOne(regions: Record<string, { color?: string; label?: string }>, key: string, patch: CostumeRegionPatch): void {
  const next = { ...regions[key] };
  if (patch.color !== undefined) {
    const color = patch.color === null ? null : normalizeGarmentHex(patch.color);
    if (color) next.color = color;
    else delete next.color;
  }
  if (patch.label !== undefined) {
    const label = patch.label?.trim() ?? "";
    if (label) next.label = label;
    else delete next.label;
  }
  regions[key] = next;
}

export function applyCostumeRegionStyle(
  state: CostumeState,
  all: readonly CostumeRegionRef[],
  key: string,
  patch: CostumeRegionPatch,
  options: { readonly matchSameColor?: boolean } = {},
): CostumeState {
  const target = all.find((region) => region.key === key);
  if (!target) return state;
  const regions: Record<string, { color?: string; label?: string }> = { ...state.regions };
  patchOne(regions, key, patch);
  const color = patch.color ? normalizeGarmentHex(patch.color) : null;
  if (options.matchSameColor && color) {
    const before = costumeRegionColor(state, target);
    for (const region of all) {
      if (region.key !== key && costumeRegionColor(state, region) === before) patchOne(regions, region.key, { color });
    }
  }
  const sanitized = sanitizeCostumeRegionStyles(regions);
  const { regions: _previous, ...rest } = state;
  return sanitized ? { ...rest, regions: sanitized } : rest;
}
