/**
 * 의상 부위별 색 · 무늬 계약(G09) — three · VRM 을 가져오지 않는 순수 데이터 모델.
 *
 * 절차형 의상의 각 조각은 색 영역(`GarmentColorRegionId`) 하나에 속한다. 영역마다 색과 무늬를 따로 줄 수 있고,
 * 저장하지 않은 영역은 옷 색(`WardrobeEquip.color`)이나 조각의 디자인 기본색을 따른다. 그래서 영역 값이 없는
 * 예전 문서(단일 색)는 지금과 똑같이 보인다.
 *
 * 모델 원본 의상은 재질(프리미티브) 하나가 영역 하나다. 키는 `<메시 키>#m<재질 번호>` 이고 사용자가 이름을 바꿀 수 있다.
 *
 * 이 모듈은 워드로브 상태(`studio-vrm-wardrobe`)와 캐릭터 문서 V3 의 `look.garments` 가 함께 쓴다. 정규화는
 * 관대하다 — 모르는 영역 · 잘못된 색 · 범위를 벗어난 수치는 버리거나 경계로 자른다.
 */

export const GARMENT_COLOR_REGION_IDS = [
  "body", "sleeve", "collar", "cuff", "hem", "button", "trim", "lining", "pocket",
  "belt", "hood", "bow", "shoulder", "sole", "toe", "heel", "strap", "shaft",
] as const;
export type GarmentColorRegionId = (typeof GARMENT_COLOR_REGION_IDS)[number];

export const GARMENT_PATTERN_KINDS = ["stripes", "check", "tartan", "dots", "houndstooth", "image"] as const;
export type GarmentPatternKind = (typeof GARMENT_PATTERN_KINDS)[number];
export type GarmentPatternProjection = "auto" | "uv" | "triplanar";
export type GarmentPatternImageMode = "tile" | "decal";

export interface GarmentPatternImage {
  /** 내려받은 사용자 이미지를 작게 줄인 data URL(PNG · JPEG · WebP). */
  readonly dataUrl: string;
  readonly mode: GarmentPatternImageMode;
}

export interface GarmentPattern {
  readonly kind: GarmentPatternKind;
  /** 바탕은 영역 색이다. 무늬 색 1~2개(체크 · 타탄은 2개까지). */
  readonly colors: readonly string[];
  /** 무늬 크기 배율(클수록 무늬가 크다). */
  readonly scale: number;
  /** 무늬 회전(도). */
  readonly rotation: number;
  /** 무늬 시작 위치(타일 비율 0~1). */
  readonly offset: readonly [number, number];
  readonly projection: GarmentPatternProjection;
  /** 줄 · 칸 굵기 비(0.1~0.9). 줄무늬 · 체크 · 도트에 쓴다. */
  readonly density: number;
  readonly image?: GarmentPatternImage;
}

export interface GarmentRegionStyle {
  readonly color?: string;
  readonly pattern?: GarmentPattern;
}

export type GarmentRegionStyles = Readonly<Partial<Record<GarmentColorRegionId, GarmentRegionStyle>>>;

export interface CostumeRegionStyle {
  readonly color?: string;
  /** 사용자가 붙인 영역 이름. 없으면 재질 이름을 쓴다. */
  readonly label?: string;
}

export type CostumeRegionStyles = Readonly<Record<string, CostumeRegionStyle>>;

export const GARMENT_LOOK_SLOTS = ["outer", "top", "bottom", "shoes"] as const;
export type GarmentLookSlot = (typeof GARMENT_LOOK_SLOTS)[number];

/** 대표 카드와 팔레트에 없는 값만 실제 입은 옷에 묶어 둔다. */
export interface CharacterGarmentSlot {
  readonly itemId: string;
  readonly regions: GarmentRegionStyles;
  /** 겉옷 밑의 상의가 별도로 입혀졌을 때만 기록한다. */
  readonly innerColor?: string;
  /** 옷을 벗을 때 되살릴 모델 원본 상의·하의 색. */
  readonly originalColor?: string;
  readonly tailoring?: { readonly fit: number; readonly fitMode: "auto" | "manual"; readonly fabricId: string };
}

/** 캐릭터 문서 V3 `look.garments`. 같은 옷(`itemId`)에만 부위와 맞춤 값을 적용한다. */
export interface CharacterGarmentLookV3 {
  readonly slots: Readonly<Partial<Record<GarmentLookSlot, CharacterGarmentSlot>>>;
  readonly costume: CostumeRegionStyles;
}

export const GARMENT_PATTERN_LIMITS = Object.freeze({
  scale: { min: 0.25, max: 4, fallback: 1 },
  rotation: { min: -180, max: 180, fallback: 0 },
  density: { min: 0.1, max: 0.9, fallback: 0.5 },
  imageDataUrlMaxLength: 131_072,
  costumeRegionLabelMaxLength: 40,
  costumeRegionMax: 64,
});

const HEX6 = /^#[0-9a-f]{6}$/iu;
const IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u;
const COSTUME_REGION_KEY = /^[\s\S]{1,200}#m\d{1,3}$/u;
const ITEM_ID = /^[a-z0-9_-]{1,64}$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeGarmentHex(value: unknown): string | null {
  return typeof value === "string" && HEX6.test(value.trim()) ? value.trim().toLowerCase() : null;
}

function clampNumber(value: unknown, limit: { readonly min: number; readonly max: number; readonly fallback: number }): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : limit.fallback;
  // 소수 셋째 자리로 맞춰 부동소수 잔차가 문서 차이로 보이지 않게 한다.
  return Math.round(Math.min(limit.max, Math.max(limit.min, n)) * 1000) / 1000;
}

function wrapUnit(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  const wrapped = n - Math.floor(n);
  return Math.round(wrapped * 1000) / 1000 % 1;
}

export function isGarmentColorRegionId(value: unknown): value is GarmentColorRegionId {
  return typeof value === "string" && (GARMENT_COLOR_REGION_IDS as readonly string[]).includes(value);
}

export function sanitizeGarmentPattern(raw: unknown): GarmentPattern | null {
  if (!isRecord(raw) || typeof raw.kind !== "string" || !(GARMENT_PATTERN_KINDS as readonly string[]).includes(raw.kind)) return null;
  const kind = raw.kind as GarmentPatternKind;
  const colors = (Array.isArray(raw.colors) ? raw.colors : [])
    .map(normalizeGarmentHex).filter((color): color is string => color !== null).slice(0, 2);
  let image: GarmentPatternImage | undefined;
  if (kind === "image") {
    const source = isRecord(raw.image) ? raw.image : null;
    const dataUrl = typeof source?.dataUrl === "string" ? source.dataUrl : "";
    if (dataUrl.length > GARMENT_PATTERN_LIMITS.imageDataUrlMaxLength || !IMAGE_DATA_URL.test(dataUrl)) return null;
    image = { dataUrl, mode: source?.mode === "decal" ? "decal" : "tile" };
  } else if (colors.length === 0) {
    // 무늬 색이 하나도 없으면 바탕과 구분되지 않는다 — 무늬가 없는 것과 같다.
    return null;
  }
  const offset = Array.isArray(raw.offset) ? raw.offset : [];
  const projection = raw.projection === "uv" || raw.projection === "triplanar" ? raw.projection : "auto";
  return {
    kind,
    colors: kind === "image" ? [] : colors,
    scale: clampNumber(raw.scale, GARMENT_PATTERN_LIMITS.scale),
    rotation: clampNumber(raw.rotation, GARMENT_PATTERN_LIMITS.rotation),
    offset: [wrapUnit(offset[0]), wrapUnit(offset[1])],
    projection,
    density: clampNumber(raw.density, GARMENT_PATTERN_LIMITS.density),
    ...(image ? { image } : {}),
  };
}

export function sanitizeGarmentRegionStyle(raw: unknown): GarmentRegionStyle | null {
  if (!isRecord(raw)) return null;
  const color = normalizeGarmentHex(raw.color);
  const pattern = sanitizeGarmentPattern(raw.pattern);
  if (!color && !pattern) return null;
  return { ...(color ? { color } : {}), ...(pattern ? { pattern } : {}) };
}

/**
 * 영역 맵을 정규화한다. 남는 영역이 없으면 `undefined`(= 모든 영역이 옷 색을 따른다).
 * `images: false` 는 사용자 이미지 무늬를 뺀다 — 장면 문서의 정규 데이터는 data URL · 1,024자 넘는 문자열을 받지 않으므로
 * (그런 값이 하나라도 있으면 워드로브 전체가 버려진다) 이미지는 캐릭터 저작 문서 · 프로젝트 파일에만 둔다.
 */
export function sanitizeGarmentRegionStyles(raw: unknown, options: { readonly images?: boolean } = {}): GarmentRegionStyles | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Partial<Record<GarmentColorRegionId, GarmentRegionStyle>> = {};
  for (const id of GARMENT_COLOR_REGION_IDS) {
    const style = sanitizeGarmentRegionStyle(raw[id]);
    if (!style) continue;
    if (options.images === false && style.pattern?.kind === "image") {
      if (style.color) out[id] = { color: style.color };
      continue;
    }
    out[id] = style;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 장면 문서 · 공유 · 포즈 라이브러리로 내보낼 장착: 이미지 무늬를 뺀다(위 `images: false` 참고). */
export function withoutGarmentImagePatterns<T extends { readonly regions?: GarmentRegionStyles }>(
  equip: T,
): Omit<T, "regions"> & { readonly regions?: GarmentRegionStyles } {
  const regions = sanitizeGarmentRegionStyles(equip.regions, { images: false });
  const { regions: _previous, ...rest } = equip;
  return regions ? { ...rest, regions } : rest;
}

export function costumeRegionKey(meshKey: string, materialIndex: number): string {
  return `${meshKey}#m${Math.max(0, Math.floor(materialIndex))}`;
}

/**
 * 원본 의상 영역 맵. 배열 형식(`[{ key, color?, label? }]`)도 받는다 — 장면 문서의 정규 데이터는 객체 키에 `#` 같은 문자를
 * 받지 않으므로 직렬화는 배열로 한다(`costumeRegionStylesToList`).
 */
export function sanitizeCostumeRegionStyles(raw: unknown): CostumeRegionStyles | undefined {
  const entries: [string, unknown][] = Array.isArray(raw)
    ? raw.flatMap((item): [string, unknown][] => (isRecord(item) && typeof item.key === "string" ? [[item.key, item]] : []))
    : isRecord(raw) ? Object.entries(raw) : [];
  const out: Record<string, CostumeRegionStyle> = {};
  for (const [key, value] of entries) {
    if (Object.keys(out).length >= GARMENT_PATTERN_LIMITS.costumeRegionMax) break;
    if (!COSTUME_REGION_KEY.test(key) || !isRecord(value)) continue;
    const color = normalizeGarmentHex(value.color);
    const label = typeof value.label === "string"
      ? value.label.replace(/\s+/gu, " ").trim().slice(0, GARMENT_PATTERN_LIMITS.costumeRegionLabelMaxLength)
      : "";
    if (!color && !label) continue;
    out[key] = { ...(color ? { color } : {}), ...(label ? { label } : {}) };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function costumeRegionStylesToList(styles: CostumeRegionStyles | undefined): { readonly key: string; readonly color?: string; readonly label?: string }[] {
  const sanitized = sanitizeCostumeRegionStyles(styles);
  return sanitized ? Object.entries(sanitized).map(([key, style]) => ({ key, ...style })) : [];
}

export function sanitizeCharacterGarmentLook(raw: unknown): CharacterGarmentLookV3 | undefined {
  if (!isRecord(raw)) return undefined;
  const slotsRaw = isRecord(raw.slots) ? raw.slots : {};
  const slots: Partial<Record<GarmentLookSlot, CharacterGarmentSlot>> = {};
  for (const slot of GARMENT_LOOK_SLOTS) {
    const entry = slotsRaw[slot];
    if (!isRecord(entry) || typeof entry.itemId !== "string" || !ITEM_ID.test(entry.itemId)) continue;
    const regions = sanitizeGarmentRegionStyles(entry.regions);
    const innerColor = slot === "top" ? normalizeGarmentHex(entry.innerColor) : null;
    const originalColor = slot !== "shoes" && !innerColor ? normalizeGarmentHex(entry.originalColor) : null;
    const sizing = entry.tailoring;
    const tailoring: CharacterGarmentSlot["tailoring"] = isRecord(sizing)
      && typeof sizing.fit === "number" && sizing.fit >= 0.8 && sizing.fit <= 1.4
      && (sizing.fitMode === "auto" || sizing.fitMode === "manual")
      && typeof sizing.fabricId === "string" && ITEM_ID.test(sizing.fabricId)
      ? { fit: sizing.fit, fitMode: sizing.fitMode, fabricId: sizing.fabricId } : undefined;
    if (regions || innerColor || originalColor || tailoring) slots[slot] = {
      itemId: entry.itemId, regions: regions ?? {},
      ...(innerColor ? { innerColor } : {}), ...(originalColor ? { originalColor } : {}), ...(tailoring ? { tailoring } : {}),
    };
  }
  const costume = sanitizeCostumeRegionStyles(raw.costume) ?? {};
  if (Object.keys(slots).length === 0 && Object.keys(costume).length === 0) return undefined;
  return { slots, costume };
}

/** 문서 비교용 안정 문자열. 키 순서가 달라도 같은 값이면 같은 문자열이다. */
export function characterGarmentLookKey(look: CharacterGarmentLookV3 | undefined): string {
  const normalized = sanitizeCharacterGarmentLook(look);
  if (!normalized) return "";
  const sortDeep = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sortDeep);
    if (!isRecord(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortDeep(value[key])]));
  };
  return JSON.stringify(sortDeep(normalized));
}
