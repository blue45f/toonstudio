/**
 * 3D 펜선 획의 파츠 범위(G12) — 획을 그릴 때 맞은 메시 · 삼각형이 캐릭터의 어느 파츠 위인지 적는다.
 *
 * 묶음 프리셋은 이 범위로 「이 파츠에 그린 펜선」을 고르고, 프리셋을 적용할 때도 이 범위로 교체할 펜선을 고른다.
 * 범위가 없는 예전 획은 「범위 없음」으로 읽는다. 어느 파츠 위인지 모르므로 교체로 지우지 않는다.
 *
 * 순수 계약이다(three · React 없음). 브라우저 Worker 에서도 가져올 수 있다.
 */

/** 얼굴 영역. `face` 는 다른 영역에 들지 않는 얼굴 피부(윤곽 · 턱 등)다. */
const CHARACTER_INK_FACE_REGIONS = [
  "eyes",
  "eye-creases",
  "brows",
  "nose",
  "mouth",
  "cheeks",
  "forehead",
  "ears",
  "face",
] as const;
export type CharacterInkFaceRegion = (typeof CHARACTER_INK_FACE_REGIONS)[number];

const CHARACTER_INK_GARMENT_SLOTS = ["top", "bottom", "shoes"] as const;
export type CharacterInkGarmentSlot = (typeof CHARACTER_INK_GARMENT_SLOTS)[number];

/** 캐릭터 자신의 왼쪽 · 오른쪽(보는 사람 기준이 아니다). */
export type CharacterInkSide = "left" | "right";

export type CharacterSurfaceInkPartScope =
  | { readonly kind: "face"; readonly region: CharacterInkFaceRegion; readonly side?: CharacterInkSide }
  | { readonly kind: "hair" }
  | { readonly kind: "garment"; readonly slot: CharacterInkGarmentSlot }
  | { readonly kind: "accessory"; readonly instanceId: string }
  | { readonly kind: "body" };

/** 좌우가 있는 얼굴 영역. 좌우를 섞어 그린 획은 side 없이 둔다. */
const CHARACTER_INK_SIDED_FACE_REGIONS: ReadonlySet<CharacterInkFaceRegion> = new Set([
  "eyes",
  "eye-creases",
  "brows",
  "cheeks",
  "ears",
]);

function isFaceRegion(value: unknown): value is CharacterInkFaceRegion {
  return CHARACTER_INK_FACE_REGIONS.some((region) => region === value);
}

function isGarmentSlot(value: unknown): value is CharacterInkGarmentSlot {
  return CHARACTER_INK_GARMENT_SLOTS.some((slot) => slot === value);
}
const MAX_INSTANCE_ID = 160;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 파츠 키. 묶음 프리셋의 체크리스트 · 교체 범위 비교에 쓴다. 좌우는 키에 넣지 않는다(「눈」은 양쪽 눈이다).
 * 예: `face:eyes`, `hair`, `garment:top`, `accessory:<인스턴스>`, `body`.
 */
export function characterInkPartKey(scope: CharacterSurfaceInkPartScope): string {
  switch (scope.kind) {
    case "face": return `face:${scope.region}`;
    case "garment": return `garment:${scope.slot}`;
    case "accessory": return `accessory:${scope.instanceId}`;
    default: return scope.kind;
  }
}

/**
 * 저장된 값을 범위로 읽는다. 형식이 맞지 않으면 undefined(범위 없음)를 돌려준다. 범위는 보조 정보라
 * 잘못된 범위 하나 때문에 펜선 문서 전체를 버리지 않는다.
 */
export function sanitizeCharacterSurfaceInkPartScope(value: unknown): CharacterSurfaceInkPartScope | undefined {
  if (!isRecord(value)) return undefined;
  switch (value.kind) {
    case "face": {
      const region = value.region;
      if (!isFaceRegion(region)) return undefined;
      const side = value.side === "left" || value.side === "right" ? value.side : undefined;
      return Object.freeze(side && CHARACTER_INK_SIDED_FACE_REGIONS.has(region)
        ? { kind: "face" as const, region, side }
        : { kind: "face" as const, region });
    }
    case "hair":
      return Object.freeze({ kind: "hair" as const });
    case "body":
      return Object.freeze({ kind: "body" as const });
    case "garment": {
      const slot = value.slot;
      return isGarmentSlot(slot) ? Object.freeze({ kind: "garment" as const, slot }) : undefined;
    }
    case "accessory": {
      const id = typeof value.instanceId === "string" ? value.instanceId.trim() : "";
      return id.length > 0 && id.length <= MAX_INSTANCE_ID
        ? Object.freeze({ kind: "accessory" as const, instanceId: id })
        : undefined;
    }
    default:
      return undefined;
  }
}
