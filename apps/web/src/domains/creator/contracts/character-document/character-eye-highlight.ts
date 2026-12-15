/**
 * 눈 하이라이트(캐치라이트) 계약(G10) — three · VRM 을 가져오지 않는 순수 데이터 모델.
 *
 * 캐릭터 문서 V3 의 `look.eyeHighlight`(추가형 선택 필드)와 셰이퍼 호스트 이력 바인딩이 같은 값을 쓴다. 값이 없는
 * 예전 문서는 하이라이트를 그리지 않으므로 지금과 똑같이 보인다. 정규화는 관대하다 — 모르는 모양 · 위치 기준은
 * 기본값으로, 범위를 벗어난 수치는 경계로 자른다. 형식이 아예 틀리면 값이 없는 것으로 읽어 문서를 버리지 않는다.
 *
 * 좌우(`left` · `right`)는 캐릭터 자신의 기준이다. 렌더러는 두 눈의 값을 그대로 쓴다. `linked` · `mirror` 는 편집
 * 방식(두 눈을 함께 고치는지, 함께 고칠 때 두 번째 눈을 좌우로 뒤집는지)이라 편집기가 커밋할 때 두 눈 값을 함께 쓴다.
 */

/** 위치 기준. 눈에 고정 · 화면 기준 · 조명 기준 · 공간 기준. */
export const CHARACTER_EYE_HIGHLIGHT_MODES = ["eye", "screen", "light", "world"] as const;
export type CharacterEyeHighlightMode = (typeof CHARACTER_EYE_HIGHLIGHT_MODES)[number];

/** 하이라이트 모양. 아바타 포지 동공 하이라이트 5종(`VROID_EYE_HIGHLIGHT_STYLES`)과 같은 식별자다. */
export const CHARACTER_EYE_HIGHLIGHT_SHAPES = [
  "classic-round",
  "romance-double-sparkle",
  "starlight-ring",
  "heart-glint",
  "sharp-slit",
] as const;
export type CharacterEyeHighlightShape = (typeof CHARACTER_EYE_HIGHLIGHT_SHAPES)[number];

export const CHARACTER_EYE_HIGHLIGHT_LIMITS = Object.freeze({
  size: { min: 0.25, max: 3, step: 0.05 },
  opacity: { min: 0, max: 1, step: 0.05 },
  offset: { min: -1, max: 1, step: 0.01 },
  rotation: { min: -180, max: 180, step: 1 },
});

/** 한 눈의 하이라이트. 위치는 눈동자 반지름 단위, 오른쪽 · 위가 + 다. */
export interface CharacterEyeHighlightSpotV3 {
  readonly shape: CharacterEyeHighlightShape;
  /** 모양 크기 배율(1 = 모양의 기본 크기). */
  readonly size: number;
  readonly opacity: number;
  readonly offsetX: number;
  readonly offsetY: number;
  /** 화면 평면에서의 회전(도, 반시계 +). */
  readonly rotation: number;
  /** 모양을 좌우로 뒤집는다(대칭 배치에서 두 번째 눈). */
  readonly flip: boolean;
}

export interface CharacterEyeHighlightLookV3 {
  readonly enabled: boolean;
  readonly mode: CharacterEyeHighlightMode;
  /** 두 눈을 함께 편집한다. 켜져 있으면 편집기는 오른눈 값을 고치고 왼눈을 그 값(과 `mirror`)으로 맞춘다. */
  readonly linked: boolean;
  /** 함께 편집할 때 왼눈을 오른눈의 좌우 대칭으로 둔다(가로 위치 · 회전 · 모양). */
  readonly mirror: boolean;
  /** 모델에 따로 그려진 하이라이트 재질을 숨긴다. */
  readonly hideModelHighlight: boolean;
  readonly left: CharacterEyeHighlightSpotV3;
  readonly right: CharacterEyeHighlightSpotV3;
}

export type CharacterEyeSide = "left" | "right";

export const DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT: CharacterEyeHighlightSpotV3 = Object.freeze({
  shape: "classic-round",
  size: 1,
  opacity: 0.9,
  offsetX: -0.3,
  offsetY: 0.35,
  rotation: 0,
  flip: false,
});

/** 처음 켤 때의 값. 화면 기준은 고개를 돌려도 컷마다 같은 자리라 웹툰 컷 작업의 기본으로 둔다. */
export const DEFAULT_CHARACTER_EYE_HIGHLIGHT: CharacterEyeHighlightLookV3 = Object.freeze({
  enabled: true,
  mode: "screen",
  linked: true,
  mirror: false,
  hideModelHighlight: false,
  left: DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT,
  right: DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  // 1e-4 단위로 반올림해 슬라이더 부동소수 잔차가 문서 지문을 흔들지 않게 한다. −0 은 JSON 왕복에서 0 이 되므로 0 으로 둔다.
  return Math.round(Math.min(max, Math.max(min, value)) * 10_000) / 10_000 || 0;
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? value as T : fallback;
}

export function sanitizeCharacterEyeHighlightSpot(value: unknown): CharacterEyeHighlightSpotV3 {
  const raw = isRecord(value) ? value : {};
  const base = DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT;
  const { size, opacity, offset, rotation } = CHARACTER_EYE_HIGHLIGHT_LIMITS;
  return Object.freeze({
    shape: pick(raw.shape, CHARACTER_EYE_HIGHLIGHT_SHAPES, base.shape),
    size: clampNumber(raw.size, size.min, size.max, base.size),
    opacity: clampNumber(raw.opacity, opacity.min, opacity.max, base.opacity),
    offsetX: clampNumber(raw.offsetX, offset.min, offset.max, base.offsetX),
    offsetY: clampNumber(raw.offsetY, offset.min, offset.max, base.offsetY),
    rotation: clampNumber(raw.rotation, rotation.min, rotation.max, base.rotation),
    flip: raw.flip === true,
  });
}

/** 저장된 값을 읽는다. 객체가 아니면 값이 없는 것(하이라이트 없음)으로 본다. */
export function sanitizeCharacterEyeHighlightLook(value: unknown): CharacterEyeHighlightLookV3 | undefined {
  if (!isRecord(value)) return undefined;
  const base = DEFAULT_CHARACTER_EYE_HIGHLIGHT;
  return Object.freeze({
    enabled: value.enabled !== false,
    mode: pick(value.mode, CHARACTER_EYE_HIGHLIGHT_MODES, base.mode),
    linked: value.linked !== false,
    mirror: value.mirror === true,
    hideModelHighlight: value.hideModelHighlight === true,
    left: sanitizeCharacterEyeHighlightSpot(value.left),
    right: sanitizeCharacterEyeHighlightSpot(value.right),
  });
}

/** 좌우 대칭 사본: 가로 위치 · 회전 부호를 바꾸고 모양을 뒤집는다. 두 번 적용하면 원래 값이다. */
export function mirrorCharacterEyeHighlightSpot(spot: CharacterEyeHighlightSpotV3): CharacterEyeHighlightSpotV3 {
  return sanitizeCharacterEyeHighlightSpot({ ...spot, offsetX: -spot.offsetX, rotation: -spot.rotation, flip: !spot.flip });
}

/**
 * 편집 한 번의 결과. 함께 편집이면 오른눈에 고친 값을 쓰고 왼눈을 그 값(대칭이면 대칭 사본)으로 맞춘다.
 * 따로 편집이면 고른 눈만 바꾼다. `look` 의 다른 필드는 `patch` 그대로 합친다.
 */
export function editCharacterEyeHighlight(
  current: CharacterEyeHighlightLookV3,
  edit: {
    readonly look?: Partial<Omit<CharacterEyeHighlightLookV3, "left" | "right">>;
    readonly spot?: Partial<CharacterEyeHighlightSpotV3>;
    readonly side?: CharacterEyeSide;
  },
): CharacterEyeHighlightLookV3 {
  const merged = { ...current, ...edit.look };
  if (!merged.linked) {
    const side = edit.side ?? "right";
    const target = sanitizeCharacterEyeHighlightSpot({ ...merged[side], ...edit.spot });
    return sanitizeCharacterEyeHighlightLook({ ...merged, [side]: target })!;
  }
  const right = sanitizeCharacterEyeHighlightSpot({ ...merged.right, ...edit.spot });
  return sanitizeCharacterEyeHighlightLook({ ...merged, right, left: merged.mirror ? mirrorCharacterEyeHighlightSpot(right) : right })!;
}

/** 지문 · 의존성 비교용 안정 키. 값이 없으면 빈 문자열. */
export function characterEyeHighlightLookKey(look: CharacterEyeHighlightLookV3 | undefined): string {
  if (!look) return "";
  const spot = (value: CharacterEyeHighlightSpotV3) =>
    [value.shape, value.size, value.opacity, value.offsetX, value.offsetY, value.rotation, value.flip];
  return JSON.stringify([look.enabled, look.mode, look.linked, look.mirror, look.hideModelHighlight, spot(look.left), spot(look.right)]);
}
