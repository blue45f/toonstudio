import {
  createDefaultTdBodyBoneValues,
  evaluateTdBoneScaleMultipliers,
  TD_BONE_SLIDER_SPECS,
  TD_GAZE_GRID_3X3,
  TD_STYLE_PART_CATEGORIES,
  type TdBodyBoneValues,
  type TdCameraCompositionTransform,
  type TdFacialExpressionState,
  type TdStylePartSlotConfig,
} from "../scene-3d/studio-3d-character-studio-suite";
import { PRIMITIVE_DEFS, type BgPrimitive, type BgPrimitiveKind } from "../workspace/background-3d-metadata";
import {
  buildParametricCharacterModelingPrimitives,
  type ParametricCharacterModelingSpec,
} from "./studio-bg3d-kitbash-character-modeler";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";

/** 배치 전 설정이다. 배치한 결과의 저장·선택·실행 취소는 기존 장면 명령이 소유한다. */
export interface StudioCharacterCompositionDraft {
  readonly model: ParametricCharacterModelingSpec;
  readonly body: TdBodyBoneValues;
  readonly style: readonly TdStylePartSlotConfig[];
  readonly expression: TdFacialExpressionState;
}

export function createStudioCharacterCompositionDraft(): StudioCharacterCompositionDraft {
  return {
    model: {
      headRatio: 7.5, build: "balanced-webtoon", hair: "short-layered",
      outfit: "school-blazer", pose: "contrapposto-idle", handProp: "none",
    },
    body: createDefaultTdBodyBoneValues(),
    style: TD_STYLE_PART_CATEGORIES.map(({ type }) => ({
      partType: type, presetId: "custom-color", mainColorHex: type.startsWith("Hair") ? "#27272a" : "#334155",
      subColorHex: "#f8fafc", isKeepMainColor: true,
    })),
    expression: {
      isAsymmetric: false, leftEyebrowPreset: "neutral", leftEyebrowIntensity: 0,
      rightEyebrowPreset: "neutral", rightEyebrowIntensity: 0,
      leftEyePreset: "open", leftEyeIntensity: 0, rightEyePreset: "open", rightEyeIntensity: 0,
      mouthPreset: "open", mouthIntensity: 0, isDirectionLink: true,
      leftEyeGaze: "Center", rightEyeGaze: "Center",
    },
  };
}

const round = (value: number): number => Math.round(value * 10000) / 10000;
const intensity = (value: number): number => Number.isFinite(value) ? Math.max(0, Math.min(100, value)) / 100 : 0;

/** 기존 킷배시 생성기의 신체 부위를 변형한다. 리그·VRM 블렌드셰이프 편집과는 별개다. */
export function buildStudioCharacterComposition(draft: StudioCharacterCompositionDraft): readonly BgPrimitive[] {
  const base = buildParametricCharacterModelingPrimitives(draft.model);
  const m = evaluateTdBoneScaleMultipliers(draft.body);
  const color = (part: TdStylePartSlotConfig["partType"], fallback: string): string => {
    const value = draft.style.find((slot) => slot.partType === part)?.mainColorHex;
    return value && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  };
  const calfDelta = base.totalHeightMeters * 0.47 * 0.42 * (m.calfLength - 1);
  const thighDelta = base.totalHeightMeters * 0.47 * 0.44 * (m.thighLength - 1);
  const torsoDelta = base.totalHeightMeters * 0.30 * (m.torsoLength - 1);
  const neckDelta = base.totalHeightMeters * 0.05 * (m.neckLength - 1);
  const legDelta = calfDelta + thighDelta;
  const head = base.primitives.find((part) => part.name === "Stylized_Head_Cranium");
  const headY = head?.position[1] ?? base.totalHeightMeters;
  const headZ = head?.position[2] ?? 0;
  const result = base.primitives.map((part): BgPrimitive => {
    const name = part.name ?? "";
    const scale: [number, number, number] = [...part.scale];
    const position: [number, number, number] = [...part.position];
    let partColor = part.color;
    const resize = (x: number, y: number, z: number) => {
      scale[0] *= x; scale[1] *= y; scale[2] *= z;
    };
    if (name.startsWith("Shoe_Foot")) {
      resize(1, m.footThickness, m.footLength);
      position[1] = scale[1] / 2;
      position[0] *= m.pelvisWidth;
      partColor = color("Shoes", partColor);
    } else if (name.startsWith("Lower_Leg")) {
      resize(m.calfThickness, m.calfLength, m.calfThickness);
      position[1] += calfDelta / 2;
      position[0] *= m.pelvisWidth;
      partColor = color("Bottom", partColor);
    } else if (name.startsWith("Knee_Joint")) {
      position[1] += calfDelta; position[0] *= m.pelvisWidth;
      partColor = color("Bottom", partColor);
    } else if (name.startsWith("Upper_Thigh")) {
      resize(m.thighThickness, m.thighLength, m.thighThickness);
      position[1] += calfDelta + thighDelta / 2;
      position[0] *= m.pelvisWidth;
      partColor = color("Bottom", partColor);
    } else if (name === "Anatomy_Pelvis_Block") {
      resize(m.pelvisWidth, 1, m.hipSize); position[1] += legDelta;
      partColor = color("Bottom", partColor);
    } else if (name === "Anatomy_Waist_Core" || name === "Anatomy_Ribcage_Chest") {
      const chest = name === "Anatomy_Ribcage_Chest";
      resize(m.torsoThickness * (chest ? m.shoulderWidth : 1), m.torsoLength, m.torsoThickness * (chest ? m.bustSize : 1));
      position[1] += legDelta + torsoDelta * (chest ? 0.76 : 0.34);
      partColor = color("Top", partColor);
    } else if (name === "Anatomy_Neck_Cylinder") {
      resize(m.neckThickness, m.neckLength, m.neckThickness);
      position[1] += legDelta + torsoDelta + neckDelta / 2;
    } else if (name.startsWith("Stylized_Head") || name.startsWith("Stylized_Jaw") || name.startsWith("Hair_") || name.startsWith("Cloak_Hood")) {
      resize(m.headSize, m.headSize, m.headSize);
      position[1] = headY + (position[1] - headY) * m.headSize + legDelta + torsoDelta + neckDelta;
      position[0] *= m.headSize;
      position[2] = headZ + (position[2] - headZ) * m.headSize;
      if (name.startsWith("Hair_")) partColor = color(name === "Hair_Crown_Volume" ? "HairFront" : "HairBack", partColor);
    } else if (name.startsWith("Upper_Arm") || name.startsWith("Forearm") || name.startsWith("Stylized_Hand") || name.startsWith("Deltoid_Shoulder")) {
      position[0] *= m.shoulderWidth;
      position[1] += legDelta + torsoDelta * 0.76;
      const upperDelta = base.totalHeightMeters * 0.34 * 0.42 * (m.upperArmLength - 1);
      const lowerDelta = base.totalHeightMeters * 0.34 * 0.38 * (m.lowerArmLength - 1);
      if (name.startsWith("Upper_Arm")) {
        resize(m.upperArmThickness, m.upperArmLength, m.upperArmThickness);
        position[1] -= upperDelta / 2; partColor = color("Top", partColor);
      } else if (name.startsWith("Forearm")) {
        resize(m.lowerArmThickness, m.lowerArmLength, m.lowerArmThickness);
        position[1] -= upperDelta + lowerDelta / 2;
      } else if (name.startsWith("Stylized_Hand")) {
        resize(m.handSize, m.handSize, m.handSize);
        position[1] -= upperDelta + lowerDelta;
      }
    } else {
      position[1] += legDelta + torsoDelta * 0.5;
      if (name.startsWith("Noir_") || name.startsWith("Knight_")) partColor = color("SetOutfit", partColor);
    }
    return { ...part, position: [round(position[0]), round(position[1]), round(position[2])], scale: [round(scale[0]), round(scale[1]), round(scale[2])], rotation: [...part.rotation], color: partColor };
  });

  // 손가락과 얼굴도 장면 노드로 저장해 기존 선택·이동·실행 취소를 사용한다.
  for (const hand of result.filter((part) => part.name?.startsWith("Stylized_Hand"))) {
    for (let index = 0; index < 5; index += 1) {
      result.push({
        id: `${hand.id}-finger-${index}`, name: `${hand.name} · ${index + 1}`, kind: "capsule",
        position: [round(hand.position[0] + (index - 2) * 0.016 * m.handSize), round(hand.position[1] - 0.065 * m.handSize), hand.position[2]],
        rotation: [0, 0, 0], scale: [round(0.014 * m.fingerThickness * m.handSize), round(0.06 * m.handSize), round(0.014 * m.fingerThickness * m.handSize)],
        color: hand.color,
      });
    }
  }
  const centerY = headY + legDelta + torsoDelta + neckDelta;
  const faceZ = headZ + 0.112 * m.headSize;
  for (const side of [-1, 1] as const) {
    const left = side < 0;
    const eyeValue = intensity(left || !draft.expression.isAsymmetric ? draft.expression.leftEyeIntensity : draft.expression.rightEyeIntensity);
    const browValue = intensity(left || !draft.expression.isAsymmetric ? draft.expression.leftEyebrowIntensity : draft.expression.rightEyebrowIntensity);
    const gazeId = left || draft.expression.isDirectionLink ? draft.expression.leftEyeGaze : draft.expression.rightEyeGaze;
    const gaze = TD_GAZE_GRID_3X3.find(({ direction }) => direction === gazeId);
    const x = side * 0.045 * m.headSize;
    result.push({
      id: `character-eye-${side}`, name: left ? "왼눈" : "오른눈", kind: "sphere",
      position: [round(x + (gaze?.yawDeg ?? 0) * 0.00045 * m.headSize), round(centerY + (gaze?.pitchDeg ?? 0) * 0.00045 * m.headSize), round(faceZ)],
      rotation: [0, 0, 0], scale: [round(0.032 * m.headSize), round((0.032 - eyeValue * 0.029) * m.headSize), round(0.012 * m.headSize)], color: "#0f172a",
    }, {
      id: `character-brow-${side}`, name: left ? "왼눈썹" : "오른눈썹", kind: "box",
      position: [round(x), round(centerY + (0.04 + browValue * 0.02) * m.headSize), round(faceZ)],
      rotation: [0, 0, side * browValue * 0.45], scale: [round(0.045 * m.headSize), round(0.008 * m.headSize), round(0.009 * m.headSize)], color: color("HairSide", "#27272a"),
    });
  }
  result.push({
    id: "character-mouth", name: "입", kind: "sphere",
    position: [0, round(centerY - 0.055 * m.headSize), round(faceZ)], rotation: [0, 0, 0],
    scale: [round(0.045 * m.headSize), round((0.006 + intensity(draft.expression.mouthIntensity) * 0.035) * m.headSize), round(0.01 * m.headSize)], color: "#7f1d1d",
  });
  return result;
}

export function createStudioCharacterPrimitive(kind: BgPrimitiveKind): BgPrimitive {
  const def = PRIMITIVE_DEFS[kind];
  return { id: `character-prop-${kind}`, kind, name: def.label, position: [...def.position], rotation: [...def.rotation], scale: [...def.scale], color: def.color };
}

export function resolveStudioCharacterCamera(transform: TdCameraCompositionTransform, base?: StudioBg3dCameraSettings): StudioBg3dCameraSettings {
  return {
    ...base, position: [...transform.cameraPositionWorld], target: [...transform.lookAtTargetWorld],
    fovDegrees: transform.fovDeg, projection: "perspective", zoom: 1, lensShift: [0, 0], up: [0, 1, 0],
  };
}

const MODEL_CHOICES = {
  build: ["balanced-webtoon", "slender-romance", "heroic-muscular", "compact-chibi"],
  hair: ["short-layered", "long-flowing", "high-ponytail", "hooded-cloak"],
  outfit: ["noir-longcoat", "school-blazer", "knight-pauldrons", "street-hoodie"],
  pose: ["contrapposto-idle", "sword-guard", "action-dash", "heroic-landing", "desk-seated"],
  handProp: ["none", "rune-greatsword", "arcane-staff", "smartphone", "grimoire-book"],
} as const;

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const bounded = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

function choice<T extends string>(value: unknown, choices: readonly T[]): T | null {
  return choices.find((item) => item === value) ?? null;
}

/** 저장한 설정도 입력으로 검증한다. 손상된 값으로 장면 변환을 실행하지 않는다. */
export function parseStudioCharacterCompositionDraft(value: unknown): StudioCharacterCompositionDraft | null {
  if (!record(value) || !record(value.model) || !record(value.body) || !record(value.expression) || !Array.isArray(value.style)) return null;
  const model = value.model, rawBody = value.body, expression = value.expression;
  const build = choice(model.build, MODEL_CHOICES.build), hair = choice(model.hair, MODEL_CHOICES.hair);
  const outfit = choice(model.outfit, MODEL_CHOICES.outfit), pose = choice(model.pose, MODEL_CHOICES.pose);
  const handProp = choice(model.handProp, MODEL_CHOICES.handProp);
  if (!bounded(model.headRatio, 4.5, 8.5) || !build || !hair || !outfit || !pose || !handProp) return null;
  const body = { ...createDefaultTdBodyBoneValues() };
  for (const { key } of TD_BONE_SLIDER_SPECS) {
    const current = rawBody[key];
    if (!bounded(current, -100, 100)) return null;
    body[key] = current;
  }
  if (value.style.length !== TD_STYLE_PART_CATEGORIES.length) return null;
  const style: TdStylePartSlotConfig[] = [];
  for (const { type } of TD_STYLE_PART_CATEGORIES) {
    const matching = value.style.filter((slot) => record(slot) && slot.partType === type);
    const slot: unknown = matching[0];
    if (matching.length !== 1 || !record(slot) || typeof slot.presetId !== "string" || slot.presetId.length > 100 || typeof slot.isKeepMainColor !== "boolean") return null;
    if (typeof slot.mainColorHex !== "string" || !/^#[0-9a-f]{6}$/i.test(slot.mainColorHex) || typeof slot.subColorHex !== "string" || !/^#[0-9a-f]{6}$/i.test(slot.subColorHex)) return null;
    style.push({ partType: type, presetId: slot.presetId, mainColorHex: slot.mainColorHex, subColorHex: slot.subColorHex, isKeepMainColor: slot.isKeepMainColor });
  }
  if (typeof expression.isAsymmetric !== "boolean" || typeof expression.isDirectionLink !== "boolean") return null;
  const parsedExpression = { ...createStudioCharacterCompositionDraft().expression };
  for (const key of ["leftEyebrowIntensity", "rightEyebrowIntensity", "leftEyeIntensity", "rightEyeIntensity", "mouthIntensity"] as const) {
    const current = expression[key];
    if (!bounded(current, 0, 100)) return null;
    parsedExpression[key] = current;
  }
  for (const key of ["leftEyebrowPreset", "rightEyebrowPreset", "leftEyePreset", "rightEyePreset", "mouthPreset"] as const) {
    const current = expression[key];
    if (typeof current !== "string" || current.length > 100) return null;
    parsedExpression[key] = current;
  }
  const directions = TD_GAZE_GRID_3X3.map(({ direction }) => direction);
  const leftEyeGaze = choice(expression.leftEyeGaze, directions), rightEyeGaze = choice(expression.rightEyeGaze, directions);
  if (!leftEyeGaze || !rightEyeGaze) return null;
  return {
    model: { headRatio: model.headRatio, build, hair, outfit, pose, handProp }, body, style,
    expression: { ...parsedExpression, isAsymmetric: expression.isAsymmetric, isDirectionLink: expression.isDirectionLink, leftEyeGaze, rightEyeGaze },
  };
}
