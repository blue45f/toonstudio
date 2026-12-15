/**
 * 셰이퍼 「부위별 색 · 무늬」 목록의 보기 모델(G09). 뷰포트 없이 목록만으로 부위를 고를 수 있게 모든 영역을 한
 * 줄씩 만든다. React · three 를 가져오지 않는다(이미지 파일 읽기만 브라우저 API 를 쓴다).
 */
import { GARMENT_PATTERN_LIMITS, type GarmentColorRegionId, type GarmentPattern } from "../../contracts/character-document/character-garment-look";
import { hexToRgb } from "../../vrm/studio-vrm-costume";
import { costumeRegionColor, costumeRegionLabel } from "../../vrm/studio-vrm-costume-regions";
import { wardrobeItemById, WARDROBE_SLOT_LABELS } from "../../vrm/studio-vrm-wardrobe";
import { GARMENT_REGION_LABELS, listWardrobeItemRegions, wardrobeRegionColor } from "../../vrm/studio-vrm-wardrobe-regions";

import type { CostumeState } from "../../vrm/studio-vrm-costume";
import type { StudioVrmCostumeRegionEntry } from "../../vrm/studio-vrm-costume-runtime";
import type { WardrobeSlot, WardrobeState } from "../../vrm/studio-vrm-wardrobe";

export type GarmentRegionRowTarget =
  | { readonly kind: "wardrobe"; readonly slot: WardrobeSlot; readonly region: GarmentColorRegionId }
  | { readonly kind: "costume"; readonly key: string };

export interface GarmentRegionRow {
  /** 목록 · 선택 상태의 안정 id. */
  readonly id: string;
  readonly target: GarmentRegionRowTarget;
  readonly label: string;
  readonly color: string;
  readonly pattern: GarmentPattern | null;
  /** 사용자가 이 영역의 색 · 무늬 · 이름을 바꿨는지. */
  readonly customized: boolean;
}

export interface GarmentRegionGroup {
  readonly id: string;
  readonly title: string;
  readonly rows: readonly GarmentRegionRow[];
}

export function garmentRegionRowId(target: GarmentRegionRowTarget): string {
  return target.kind === "wardrobe" ? `wardrobe:${target.slot}:${target.region}` : `costume:${target.key}`;
}

export function buildGarmentRegionGroups(input: {
  readonly wardrobeSlots: readonly WardrobeSlot[];
  readonly wardrobe: WardrobeState;
  readonly costumeRegions: readonly StudioVrmCostumeRegionEntry[];
  readonly costume: CostumeState;
}): GarmentRegionGroup[] {
  const groups: GarmentRegionGroup[] = [];
  for (const slot of input.wardrobeSlots) {
    const equip = input.wardrobe[slot];
    if (!equip) continue;
    const item = wardrobeItemById(equip.itemId);
    const rows = listWardrobeItemRegions(equip.itemId).map((entry): GarmentRegionRow => {
      const target = { kind: "wardrobe", slot, region: entry.region } as const;
      const style = equip.regions?.[entry.region];
      return {
        id: garmentRegionRowId(target), target, label: GARMENT_REGION_LABELS[entry.region],
        color: wardrobeRegionColor(equip, entry.region), pattern: style?.pattern ?? null, customized: Boolean(style),
      };
    });
    if (rows.length > 0) groups.push({ id: `wardrobe:${slot}`, title: `${WARDROBE_SLOT_LABELS[slot]} · ${item?.label ?? equip.itemId}`, rows });
  }
  const hidden = new Set(input.costume.hidden);
  const costumeRows = input.costumeRegions
    .filter((region) => !hidden.has(region.meshKey))
    .map((region): GarmentRegionRow => {
      const target = { kind: "costume", key: region.key } as const;
      return {
        id: garmentRegionRowId(target), target, label: costumeRegionLabel(input.costume, region),
        color: costumeRegionColor(input.costume, region), pattern: null, customized: Boolean(input.costume.regions?.[region.key]),
      };
    });
  if (costumeRows.length > 0) groups.push({ id: "costume", title: "모델 원본 의상", rows: costumeRows });
  return groups;
}

/** 받침이 있으면 「을」, 없으면 「를」. 한글로 끝나지 않으면 「을(를)」. */
export function koreanObjectParticle(word: string): string {
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  if (!last || code < 0 || code > 11171) return "을(를)";
  return code % 28 === 0 ? "를" : "을";
}

/* ── 견본 대비 ───────────────────────────────────────────────────────── */

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG 2.x 대비율. */
export function garmentContrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const RING_DARK = "#111827";
const RING_LIGHT = "#f8fafc";

/**
 * 견본 테두리 색. 견본 색과 대비가 큰 쪽(짙은 회색 · 흰색)을 골라 비텍스트 대비 3:1(WCAG 1.4.11)을 넘긴다 —
 * 패널과 같은 색의 견본도 테두리로 경계가 보인다.
 */
export function garmentSwatchRingColor(hex: string): string {
  return garmentContrastRatio(hex, RING_DARK) >= garmentContrastRatio(hex, RING_LIGHT) ? RING_DARK : RING_LIGHT;
}

/* ── 사용자 이미지 ───────────────────────────────────────────────────── */

export const GARMENT_PATTERN_IMAGE_MAX_EDGE = 128;

/**
 * 고른 이미지 파일을 무늬용 data URL 로 줄인다(긴 변 128px, PNG → 크면 JPEG). 상한을 넘으면 한국어 오류를 던진다.
 * 이미지는 기기 안에서만 줄이고 서버로 보내지 않는다.
 */
export async function readGarmentPatternImageFile(file: File): Promise<string> {
  if (!/^image\/(?:png|jpeg|webp)$/u.test(file.type)) throw new Error("PNG · JPEG · WebP 이미지만 무늬로 쓸 수 있어요.");
  if (file.size > 8 * 1024 * 1024) throw new Error("8MB 보다 작은 이미지를 골라 주세요.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, GARMENT_PATTERN_IMAGE_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("이미지를 줄일 캔버스를 만들지 못했어요.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL("image/png");
    const dataUrl = png.length <= GARMENT_PATTERN_LIMITS.imageDataUrlMaxLength ? png : canvas.toDataURL("image/jpeg", 0.85);
    if (dataUrl.length > GARMENT_PATTERN_LIMITS.imageDataUrlMaxLength) throw new Error("이미지가 너무 복잡해 무늬로 저장할 수 없어요. 더 단순한 이미지를 골라 주세요.");
    return dataUrl;
  } finally {
    bitmap.close();
  }
}
