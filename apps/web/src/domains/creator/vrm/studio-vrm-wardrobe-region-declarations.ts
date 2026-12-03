/**
 * 절차형 의상 조각의 색 영역 선언(G09).
 *
 * `buildGarmentParts` 가 만든 조각마다 `colorRegion` 을 붙인다. 재단 함수는 조각을 같은 순서 · 같은 도형으로
 * 만들므로, 도형 종류 · 부착 본 · 몸 위아래 위치 · 디자인 기본색으로 영역을 정하는 규칙이 아이템마다 결정적이다.
 * 공통 규칙으로 정할 수 없는 조각(라펠과 주머니처럼 같은 상자 조각)은 아이템별 규칙이 먼저 정한다.
 *
 * three 를 가져오지 않는다. 시험이 모든 아이템의 모든 조각에 영역이 붙는지 확인한다.
 */
import type { GarmentColorRegionId } from "../contracts/character-document-v3/character-garment-look";
import type { GarmentPart, WardrobeBone } from "./studio-vrm-wardrobe";

const ARM_BONES: ReadonlySet<WardrobeBone> = new Set(["leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm"]);
const LEG_BONES: ReadonlySet<WardrobeBone> = new Set(["leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg"]);
const FOOT_BONES: ReadonlySet<WardrobeBone> = new Set(["leftFoot", "rightFoot"]);
const SHOE_ITEMS: ReadonlySet<string> = new Set(["sneakers", "boots", "longboots", "heels", "loafers", "sandals", "clogs"]);

type Up = readonly [number, number, number];

/** 조각이 spine 본 기준으로 몸통 위쪽(가슴)에 있는지. 본 로컬 위 방향(`up`)과의 내적으로 잰다. */
function isUpper(part: GarmentPart, up: Up): boolean {
  return part.offset[0] * up[0] + part.offset[1] * up[1] + part.offset[2] * up[2] > 0;
}

type RegionRule = (part: GarmentPart, up: Up) => GarmentColorRegionId | undefined;

/** 공통 규칙이 정하지 못하거나 다르게 읽어야 하는 조각만 아이템별로 덮는다. */
const ITEM_RULES: Readonly<Record<string, RegionRule>> = {
  labcoat: (part, up) => part.shape.kind === "box" && part.bone === "spine" ? (isUpper(part, up) ? "collar" : "pocket") : undefined,
  cardigan: (part, up) => {
    if (part.shape.kind === "box" && part.bone === "spine") return isUpper(part, up) ? "trim" : "pocket";
    if (part.shape.kind === "torus" && part.bone === "hips") return "hem";
    return undefined;
  },
  tshirt: (part) => {
    if (part.shape.kind === "box" && part.bone === "spine") return "pocket";
    if (part.shape.kind === "torus" && part.bone === "hips") return "hem";
    return undefined;
  },
  scrubs: (part) => {
    // V넥 중심선만 디자인 색을 가진 상자다. 나머지 상자는 가슴 · 옆 주머니다.
    if (part.shape.kind === "box" && part.bone === "spine") return part.color ? "trim" : "pocket";
    if (part.shape.kind === "torus" && part.bone === "hips") return "hem";
    return undefined;
  },
  shirt: (part) => part.shape.kind === "box" && part.bone === "spine" ? "trim" : undefined,
  sailor: (part) => {
    if (part.shape.kind === "box" && part.bone === "spine") return part.color === "#d8475e" ? "bow" : "collar";
    if (part.shape.kind === "sphere" && part.bone === "spine") return "bow";
    return undefined;
  },
  tank: (part) => {
    if (part.shape.kind === "torus" && part.bone === "spine") return part.shape.arc !== undefined ? "strap" : "collar";
    if (part.shape.kind === "torus" && part.bone === "hips") return "hem";
    return undefined;
  },
  dress: (part) => part.shape.kind === "torus" && part.bone === "hips" && part.skinMode !== "lower-body-drape" ? "belt" : undefined,
};

function shoeRegion(part: GarmentPart): GarmentColorRegionId {
  if (LEG_BONES.has(part.bone)) return "shaft";
  switch (part.shape.kind) {
    case "box": return "sole";
    case "sphere": return "toe";
    case "torus": return "strap";
    // 열린 원통은 발등 · 발목을 감싸는 몸판, 막힌 원통은 굽이다.
    case "cylinder": return part.shape.open ? "body" : "heel";
    default: return "body";
  }
}

function commonRegion(part: GarmentPart): GarmentColorRegionId {
  const shape = part.shape;
  switch (shape.kind) {
    case "lathe":
      // 블레이저 안단은 노치에서 깃과 라펠로 접혀 앞에 보인다 — 깃 영역이다.
      if (shape.tailoring === "blazer-facing") return "collar";
      if (shape.tailoring === "blazer-buttons") return "button";
      return "body";
    case "cylinder":
      if (ARM_BONES.has(part.bone)) return "sleeve";
      return "body";
    case "torus":
      if (part.bone === "spine") return "collar";
      if (part.bone === "hips") return part.skinMode === "lower-body-drape" ? "hem" : "belt";
      if (FOOT_BONES.has(part.bone)) return "strap";
      return "cuff";
    case "sphere":
      if (ARM_BONES.has(part.bone)) return "shoulder";
      if (part.bone === "spine") return shape.r >= 0.04 ? "hood" : "button";
      return "trim";
    case "box":
      // 골반의 아주 좁은 상자는 앞여밈(지퍼 덮개), 나머지는 주머니다.
      if (part.bone === "hips") return shape.w <= 0.02 ? "trim" : "pocket";
      return "trim";
    default:
      return "body";
  }
}

/** 한 조각의 색 영역. 아이템 규칙 → 신발 규칙 → 공통 규칙 순서다. */
export function garmentPartColorRegion(itemId: string, part: GarmentPart, up: Up = [0, 1, 0]): GarmentColorRegionId {
  if (SHOE_ITEMS.has(itemId)) return shoeRegion(part);
  return ITEM_RULES[itemId]?.(part, up) ?? commonRegion(part);
}

/** 조각 목록에 색 영역을 선언한다. 이미 선언된 조각은 그대로 둔다. */
export function declareGarmentColorRegions(itemId: string, parts: GarmentPart[], up: Up): GarmentPart[] {
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!;
    if (!part.colorRegion) parts[index] = { ...part, colorRegion: garmentPartColorRegion(itemId, part, up) };
  }
  return parts;
}
