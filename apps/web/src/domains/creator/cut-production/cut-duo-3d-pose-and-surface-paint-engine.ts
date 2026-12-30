import {
  applyHandCurlPreset, computeMannequinWorldJoints, convertMannequinPreviewToWebtoonLayers, createMannequinCamera,
  createMannequinLight, createMannequinRig, MANNEQUIN_JOINT_IDS, resolveMannequinCameraFovDeg, snapMannequinRigToGround,
  type MannequinCameraPreviewResult, type MannequinCameraState, type MannequinHandPresetId, type MannequinJointAngles,
  type MannequinJointId, type MannequinJointRotation, type MannequinLightState, type MannequinRigState, type MannequinVec3,
} from "./cut-inline-mannequin-3d-studio-engine";
import {
  assertCutDimensions, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, parseHexRgb,
  type CutBlendMode, type CutCharacterPalette, type CutProductionLayer, type CutProductionLayerRole,
  type CutPsdFolderName, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export const DUO_INTERACTION_PRESET_IDS = ["sword-clash", "embrace", "back-to-back", "collar-grab", "hand-hold", "confrontation"] as const;
export type DuoInteractionPresetId = (typeof DUO_INTERACTION_PRESET_IDS)[number];
export const DUO_INTERACTION_LABELS: Readonly<Record<DuoInteractionPresetId, string>> = Object.freeze({
  "sword-clash": "검격 대치", embrace: "포옹", "back-to-back": "등 맞대기", "collar-grab": "멱살 잡기", "hand-hold": "손 맞잡기", confrontation: "정면 대립",
});

export interface DuoInteractionScene {
  readonly presetId: DuoInteractionPresetId; readonly labelKo: string;
  readonly rigA: MannequinRigState; readonly rigB: MannequinRigState;
  readonly contactAnchor: MannequinVec3; readonly recommendedCamera: MannequinCameraState; readonly summaryKo: string;
}
export interface CreateDuoInteractionSceneInput {
  readonly presetId: DuoInteractionPresetId; readonly heightDiffCm?: number;
  readonly paletteA?: Partial<CutCharacterPalette>; readonly paletteB?: Partial<CutCharacterPalette>;
}
export interface MannequinSurfaceMark {
  readonly id: string; readonly target: "A" | "B"; readonly zone: "head" | "torso";
  readonly u0: number; readonly v0: number; readonly u1: number; readonly v1: number;
  readonly colorHex: string; readonly widthPx: number;
}
export const DEFAULT_FACE_SURFACE_GUIDES: readonly MannequinSurfaceMark[] = Object.freeze([
  Object.freeze({ id: "guide-a-head-center", target: "A", zone: "head", u0: 0, v0: -0.68, u1: 0, v1: 0.5, colorHex: "#2E7BE8", widthPx: 1.5 }),
  Object.freeze({ id: "guide-a-head-eyeline", target: "A", zone: "head", u0: -0.62, v0: 0.06, u1: 0.62, v1: 0.06, colorHex: "#2E7BE8", widthPx: 1.5 }),
  Object.freeze({ id: "guide-a-torso-emblem-h", target: "A", zone: "torso", u0: -0.42, v0: 0.24, u1: 0.42, v1: 0.24, colorHex: "#E05263", widthPx: 1.6 }),
  Object.freeze({ id: "guide-a-torso-emblem-v", target: "A", zone: "torso", u0: 0, v0: -0.32, u1: 0, v1: 0.48, colorHex: "#E05263", widthPx: 1.6 }),
  Object.freeze({ id: "guide-b-head-center", target: "B", zone: "head", u0: 0, v0: -0.68, u1: 0, v1: 0.5, colorHex: "#D6457A", widthPx: 1.5 }),
  Object.freeze({ id: "guide-b-head-eyeline", target: "B", zone: "head", u0: -0.62, v0: 0.06, u1: 0.62, v1: 0.06, colorHex: "#D6457A", widthPx: 1.5 }),
  Object.freeze({ id: "guide-b-torso-emblem-h", target: "B", zone: "torso", u0: -0.42, v0: 0.24, u1: 0.42, v1: 0.24, colorHex: "#2B9E8F", widthPx: 1.6 }),
  Object.freeze({ id: "guide-b-torso-emblem-v", target: "B", zone: "torso", u0: 0, v0: -0.32, u1: 0, v1: 0.48, colorHex: "#2B9E8F", widthPx: 1.6 }),
]);
export interface RenderDuo3dSceneInput {
  readonly scene: DuoInteractionScene; readonly camera?: MannequinCameraState; readonly light?: MannequinLightState;
  readonly width: number; readonly height: number;
  readonly surfaceMarks?: readonly MannequinSurfaceMark[]; readonly showSurfaceGuides?: boolean;
}
export interface Duo3dRenderResult {
  readonly compositeRgba: CutRgbaBuffer; readonly castShadowLayer: CutProductionLayer;
  readonly surfaceGuideLayer: CutProductionLayer; readonly flatLayers: readonly CutProductionLayer[];
  readonly shadowPixelCount: number; readonly guidePixelCount: number; readonly summaryKo: string;
}

type Mat3 = readonly [number, number, number, number, number, number, number, number, number];
type JointPatch = Partial<Record<MannequinJointId, Partial<MannequinJointRotation>>>;
interface DuoPoseSpec { readonly offset: MannequinVec3; readonly joints: JointPatch; readonly handL: MannequinHandPresetId; readonly handR: MannequinHandPresetId; readonly expressionId: string; }
interface DuoPresetSpec { readonly a: DuoPoseSpec; readonly b: DuoPoseSpec; readonly anchorJoints: readonly [MannequinJointId, MannequinJointId]; readonly anchorYOffset: number; readonly camera: Partial<MannequinCameraState>; }
interface DuoCapsule { readonly a: MannequinVec3; readonly b: MannequinVec3; readonly rA: number; readonly rB: number; readonly mid: MannequinVec3; readonly boundR: number; readonly matId: number; readonly owner: 1 | 2; }
interface RigBundle {
  readonly owner: 1 | 2; readonly world: Record<MannequinJointId, MannequinVec3>; readonly capsules: readonly DuoCapsule[];
  readonly boundCenter: MannequinVec3; readonly boundRadius: number; readonly matColors: Readonly<Record<number, CutRgb>>;
  readonly headCenter: MannequinVec3; readonly headRadius: number; readonly headBasis: Mat3;
  readonly pelvis: MannequinVec3; readonly spine: MannequinVec3; readonly pelvisRadius: number; readonly chestRadius: number; readonly spineBasis: Mat3;
}

const [DEG2RAD, BASE_HEIGHT_CM] = [Math.PI / 180, 174];
const DEFAULT_PAL_A: Partial<CutCharacterPalette> = Object.freeze({ hair: "#272536", skin: "#F6D8C6", primaryOutfit: "#355C8C", secondaryOutfit: "#232B3B", accent: "#D96B6B", inkColor: "#1E1C24" });
const DEFAULT_PAL_B: Partial<CutCharacterPalette> = Object.freeze({ hair: "#4A2C2A", skin: "#F2CEB8", primaryOutfit: "#8C4256", secondaryOutfit: "#2E2530", accent: "#E0A44B", inkColor: "#1E1C24" });
const [FALLBACK_RGB, SHADOW_CHAR_RGB, SHADOW_GROUND_RGB] = [Object.freeze<CutRgb>({ r: 62, g: 93, b: 130 }), Object.freeze<CutRgb>({ r: 84, g: 98, b: 146 }), Object.freeze<CutRgb>({ r: 72, g: 84, b: 128 })];
const DEFAULT_KEY_DIR: MannequinVec3 = Object.freeze({ x: -0.82, y: 0.48, z: 0.22 });

const clampRange = (v: number, min: number, max: number, fb = min): number => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb);
const add3 = (a: MannequinVec3, b: MannequinVec3): MannequinVec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub3 = (a: MannequinVec3, b: MannequinVec3): MannequinVec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale3 = (v: MannequinVec3, s: number): MannequinVec3 => ({ x: v.x * s, y: v.y * s, z: v.z * s });
const mid3 = (a: MannequinVec3, b: MannequinVec3): MannequinVec3 => ({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, z: (a.z + b.z) * 0.5 });
const dot3 = (a: MannequinVec3, b: MannequinVec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross3 = (a: MannequinVec3, b: MannequinVec3): MannequinVec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm3 = (v: MannequinVec3): MannequinVec3 => { const l = Math.hypot(v.x, v.y, v.z); return l > 1e-9 ? { x: v.x / l, y: v.y / l, z: v.z / l } : { x: 0, y: 0, z: 1 }; };
const cleanVec = (v: MannequinVec3): MannequinVec3 => ({ x: Number(v.x.toFixed(4)), y: Number(v.y.toFixed(4)), z: Number(v.z.toFixed(4)) });
const setPx = (d: Uint8ClampedArray, o: number, r: number, g: number, b: number, a: number): void => { d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a; };
const blendOver = (d: Uint8ClampedArray, o: number, r: number, g: number, b: number, a: number): void => {
  const [sa, da] = [clamp01(a / 255), clamp01((d[o + 3] ?? 0) / 255)];
  const outA = sa + da * (1 - sa);
  if (outA <= 1e-5) return;
  setPx(d, o, Math.round((r * sa + (d[o] ?? 0) * da * (1 - sa)) / outA), Math.round((g * sa + (d[o + 1] ?? 0) * da * (1 - sa)) / outA), Math.round((b * sa + (d[o + 2] ?? 0) * da * (1 - sa)) / outA), Math.round(outA * 255));
};
const mat3Euler = (rot: MannequinJointRotation): Mat3 => {
  const [px, py, pz] = [clampRange(rot.pitchDeg, -180, 180, 0) * DEG2RAD, clampRange(rot.yawDeg, -180, 180, 0) * DEG2RAD, clampRange(rot.rollDeg, -180, 180, 0) * DEG2RAD];
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(px), Math.sin(px), Math.cos(py), Math.sin(py), Math.cos(pz), Math.sin(pz)];
  return [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx, cx * sz, cx * cz, -sx, -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx];
};
const mat3Mul = (a: Mat3, b: Mat3): Mat3 => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const mat3Vec = (m: Mat3, v: MannequinVec3): MannequinVec3 => ({ x: m[0] * v.x + m[1] * v.y + m[2] * v.z, y: m[3] * v.x + m[4] * v.y + m[5] * v.z, z: m[6] * v.x + m[7] * v.y + m[8] * v.z });
const makeLayer = (id: string, name: string, role: CutProductionLayerRole, folder: CutPsdFolderName, rgba: CutRgbaBuffer, blendMode: CutBlendMode = "normal", opacity = 1): CutProductionLayer =>
  ({ id, name, role, folder, rgba, blendMode, opacity, clipBelow: false, visible: true, source: { isServerAi: false } });
const pose = (x: number, z: number, handL: MannequinHandPresetId, handR: MannequinHandPresetId, expressionId: string, joints: JointPatch): DuoPoseSpec =>
  ({ offset: { x, y: 0, z }, handL, handR, expressionId, joints });

const DUO_PRESET_SPECS: Readonly<Record<DuoInteractionPresetId, DuoPresetSpec>> = Object.freeze({
  "sword-clash": {
    a: pose(-0.35, 0.06, "grip", "grip", "fierce", { spine: { pitchDeg: 12, yawDeg: 52 }, head: { yawDeg: 6 }, shoulderR: { pitchDeg: -104, rollDeg: 22 }, elbowR: { pitchDeg: -34 }, shoulderL: { pitchDeg: -82, rollDeg: -22 }, elbowL: { pitchDeg: -44 }, hipL: { pitchDeg: -22, yawDeg: 45 }, kneeL: { pitchDeg: 28 }, hipR: { pitchDeg: 16, yawDeg: 45 }, kneeR: { pitchDeg: 14 } }),
    b: pose(0.35, -0.06, "grip", "grip", "determined", { spine: { pitchDeg: 10, yawDeg: -52 }, head: { yawDeg: -6 }, shoulderR: { pitchDeg: -116, rollDeg: 16 }, elbowR: { pitchDeg: -38 }, shoulderL: { pitchDeg: -72, rollDeg: -18 }, elbowL: { pitchDeg: -48 }, hipR: { pitchDeg: -24, yawDeg: -45 }, kneeR: { pitchDeg: 30 }, hipL: { pitchDeg: 14, yawDeg: -45 }, kneeL: { pitchDeg: 12 } }),
    anchorJoints: ["wristR", "wristR"], anchorYOffset: 0.08, camera: { lensId: "wide", anglePreset: "low", yawDeg: 8, pitchDeg: -3, dolly: 2.9 },
  },
  embrace: {
    a: pose(-0.17, 0.05, "open", "open", "warm", { spine: { pitchDeg: 6, yawDeg: 54 }, head: { yawDeg: -10, rollDeg: 6 }, shoulderL: { pitchDeg: -68, rollDeg: -28 }, elbowL: { pitchDeg: -56 }, shoulderR: { pitchDeg: -62, rollDeg: 26 }, elbowR: { pitchDeg: -52 }, hipL: { yawDeg: 36 }, hipR: { yawDeg: 36 } }),
    b: pose(0.17, -0.05, "open", "open", "warm", { spine: { pitchDeg: 5, yawDeg: -54 }, head: { yawDeg: 10, rollDeg: -6 }, shoulderR: { pitchDeg: -64, rollDeg: 28 }, elbowR: { pitchDeg: -54 }, shoulderL: { pitchDeg: -70, rollDeg: -26 }, elbowL: { pitchDeg: -50 }, hipL: { yawDeg: -36 }, hipR: { yawDeg: -36 } }),
    anchorJoints: ["spine", "spine"], anchorYOffset: 0.04, camera: { lensId: "standard", anglePreset: "eye", yawDeg: 10, pitchDeg: 8, dolly: 3.15 },
  },
  "back-to-back": {
    a: pose(-0.19, 0.05, "fist", "fist", "alert", { spine: { pitchDeg: -4, yawDeg: -48 }, head: { yawDeg: -12 }, shoulderL: { pitchDeg: -42, rollDeg: 8 }, elbowL: { pitchDeg: -64 }, shoulderR: { pitchDeg: -28, rollDeg: -8 }, elbowR: { pitchDeg: -44 }, hipL: { pitchDeg: -10, yawDeg: -40 }, kneeL: { pitchDeg: 14 }, hipR: { yawDeg: -40 } }),
    b: pose(0.19, -0.05, "fist", "fist", "alert", { spine: { pitchDeg: -4, yawDeg: 48 }, head: { yawDeg: 12 }, shoulderR: { pitchDeg: -44, rollDeg: -8 }, elbowR: { pitchDeg: -62 }, shoulderL: { pitchDeg: -26, rollDeg: 8 }, elbowL: { pitchDeg: -42 }, hipR: { pitchDeg: -10, yawDeg: 40 }, kneeR: { pitchDeg: 14 }, hipL: { yawDeg: 40 } }),
    anchorJoints: ["spine", "spine"], anchorYOffset: 0.02, camera: { lensId: "standard", anglePreset: "eye", yawDeg: 6, pitchDeg: 8, dolly: 3.2 },
  },
  "collar-grab": {
    a: pose(-0.26, 0.05, "fist", "grip", "angry", { spine: { pitchDeg: 15, yawDeg: 54 }, head: { pitchDeg: 6, yawDeg: 4 }, shoulderR: { pitchDeg: -84, rollDeg: 14 }, elbowR: { pitchDeg: -18 }, shoulderL: { pitchDeg: 24, rollDeg: 12 }, elbowL: { pitchDeg: -56 }, hipL: { pitchDeg: -16, yawDeg: 46 }, kneeL: { pitchDeg: 20 }, hipR: { pitchDeg: 14, yawDeg: 46 } }),
    b: pose(0.26, -0.05, "grip", "grip", "shocked", { spine: { pitchDeg: -10, yawDeg: -54 }, head: { pitchDeg: -8, yawDeg: -4 }, shoulderL: { pitchDeg: -68, rollDeg: -20 }, elbowL: { pitchDeg: -48 }, shoulderR: { pitchDeg: -72, rollDeg: 18 }, elbowR: { pitchDeg: -44 }, hipR: { pitchDeg: -10, yawDeg: -46 }, kneeR: { pitchDeg: 18 }, hipL: { pitchDeg: 12, yawDeg: -46 } }),
    anchorJoints: ["wristR", "neck"], anchorYOffset: 0, camera: { lensId: "standard", anglePreset: "low", yawDeg: 12, pitchDeg: -2, dolly: 3.15 },
  },
  "hand-hold": {
    a: pose(-0.3, 0.05, "open", "grip", "soft", { spine: { pitchDeg: 4, yawDeg: 34 }, head: { yawDeg: 14 }, shoulderR: { pitchDeg: -54, rollDeg: 24 }, elbowR: { pitchDeg: -24 }, shoulderL: { pitchDeg: -10, rollDeg: 10 }, hipL: { yawDeg: 24 }, hipR: { yawDeg: 24 } }),
    b: pose(0.3, -0.05, "grip", "open", "soft", { spine: { pitchDeg: 4, yawDeg: -34 }, head: { yawDeg: -14 }, shoulderL: { pitchDeg: -54, rollDeg: -24 }, elbowL: { pitchDeg: -24 }, shoulderR: { pitchDeg: -10, rollDeg: -10 }, hipL: { yawDeg: -24 }, hipR: { yawDeg: -24 } }),
    anchorJoints: ["wristR", "wristL"], anchorYOffset: 0, camera: { lensId: "standard", anglePreset: "eye", yawDeg: 4, pitchDeg: 8, dolly: 3.2 },
  },
  confrontation: {
    a: pose(-0.34, 0.06, "fist", "fist", "stern", { spine: { pitchDeg: 6, yawDeg: 58 }, head: { yawDeg: 8 }, shoulderL: { pitchDeg: -16, rollDeg: 12 }, elbowL: { pitchDeg: -28 }, shoulderR: { pitchDeg: -18, rollDeg: -12 }, elbowR: { pitchDeg: -32 }, hipL: { pitchDeg: -12, yawDeg: 48 }, kneeL: { pitchDeg: 14 }, hipR: { pitchDeg: 10, yawDeg: 48 } }),
    b: pose(0.34, -0.06, "fist", "fist", "stern", { spine: { pitchDeg: 6, yawDeg: -58 }, head: { yawDeg: -8 }, shoulderR: { pitchDeg: -16, rollDeg: -12 }, elbowR: { pitchDeg: -28 }, shoulderL: { pitchDeg: -20, rollDeg: 12 }, elbowL: { pitchDeg: -34 }, hipR: { pitchDeg: -12, yawDeg: -48 }, kneeR: { pitchDeg: 14 }, hipL: { pitchDeg: 10, yawDeg: -48 } }),
    anchorJoints: ["head", "head"], anchorYOffset: 0, camera: { lensId: "standard", anglePreset: "eye", yawDeg: 8, pitchDeg: 7, dolly: 3.25 },
  },
});

function buildPosedRig(id: string, heightCm: number, palette: Partial<CutCharacterPalette>, spec: DuoPoseSpec, gazePitchDeg: number): MannequinRigState {
  const rig = applyHandCurlPreset(applyHandCurlPreset(createMannequinRig({ id, proportions: { heightCm }, palette, expressionId: spec.expressionId }), "left", spec.handL), "right", spec.handR);
  const joints = {} as Record<MannequinJointId, MannequinJointRotation>;
  for (const jId of MANNEQUIN_JOINT_IDS) {
    const p = spec.joints[jId];
    joints[jId] = { pitchDeg: clampRange((p?.pitchDeg ?? 0) + (jId === "head" ? gazePitchDeg : 0), -180, 180, 0), yawDeg: clampRange(p?.yawDeg ?? 0, -180, 180, 0), rollDeg: clampRange(p?.rollDeg ?? 0, -180, 180, 0) };
  }
  return snapMannequinRigToGround({ ...rig, joints: joints as MannequinJointAngles, rootOffset: { ...spec.offset } });
}

export function createDuoInteractionScene(input: CreateDuoInteractionSceneInput): DuoInteractionScene {
  const spec = DUO_PRESET_SPECS[input.presetId];
  const diffCm = clampRange(input.heightDiffCm ?? 0, -35, 35, 0);
  const [heightA, heightB, gaze] = [Number((BASE_HEIGHT_CM + diffCm * 0.5).toFixed(2)), Number((BASE_HEIGHT_CM - diffCm * 0.5).toFixed(2)), input.presetId === "back-to-back" ? 0 : diffCm * 0.25];
  const [rigA, rigB] = [buildPosedRig("duo-rig-a", heightA, { ...DEFAULT_PAL_A, ...input.paletteA }, spec.a, gaze), buildPosedRig("duo-rig-b", heightB, { ...DEFAULT_PAL_B, ...input.paletteB }, spec.b, -gaze)];
  const [worldA, worldB] = [computeMannequinWorldJoints(rigA), computeMannequinWorldJoints(rigB)];
  const [jA, jB] = spec.anchorJoints;
  const contactAnchor = cleanVec(add3(mid3(worldA[jA], worldB[jB]), { x: 0, y: spec.anchorYOffset, z: 0 }));
  const targetPoint = cleanVec({ x: (worldA.spine.x + worldB.spine.x) * 0.5, y: (worldA.hipL.y + worldB.hipL.y) * 0.5, z: (worldA.spine.z + worldB.spine.z) * 0.5 });
  const labelKo = DUO_INTERACTION_LABELS[input.presetId];
  return {
    presetId: input.presetId, labelKo, rigA, rigB, contactAnchor,
    recommendedCamera: createMannequinCamera({ ...spec.camera, targetPoint }),
    summaryKo: `${labelKo} 2인 구도 · A ${heightA}cm / B ${heightB}cm 바닥 접지 완료`,
  };
}

const makeCapsule = (a: MannequinVec3, b: MannequinVec3, rA: number, rB: number, matId: number, owner: 1 | 2): DuoCapsule =>
  ({ a, b, rA, rB, mid: mid3(a, b), boundR: Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * 0.5 + Math.max(rA, rB), matId, owner });

function buildRigBundle(rig: MannequinRigState, owner: 1 | 2): RigBundle {
  const [world, cp, p, h] = [computeMannequinWorldJoints(rig), (v: number): number => clampRange(v, 0.5, 2.2, 1), rig.proportions, clampRange(rig.proportions.heightCm, 90, 240, BASE_HEIGHT_CM) / 100];
  const [pelvis, pelvisRadius, chestRadius, headRadius] = [mid3(world.hipL, world.hipR), 0.072 * h * cp(p.pelvicWidth) * cp(p.hipScale), 0.082 * h * cp(p.torsoWidth) * cp(p.chestScale), 0.064 * h * cp(p.headScale)];
  const spineBasis = mat3Euler(rig.joints.spine);
  const headBasis = mat3Mul(mat3Mul(spineBasis, mat3Euler(rig.joints.neck)), mat3Euler(rig.joints.head));
  const [hRight, hUp, hFront] = [norm3(mat3Vec(headBasis, { x: 1, y: 0, z: 0 })), norm3(mat3Vec(headBasis, { x: 0, y: 1, z: 0 })), norm3(mat3Vec(headBasis, { x: 0, y: 0, z: 1 }))];
  const [headCenter, backLen, sideLen] = [add3(world.head, scale3(hUp, 0.006 * h)), rig.hair.hairBack.includes("long") ? 0.24 * h : rig.hair.hairBack.includes("bob") ? 0.12 * h : 0.05 * h, rig.hair.hairSide.includes("hime") || rig.hair.hairSide.includes("wavy") ? 0.13 * h : 0.07 * h];
  const capsules: DuoCapsule[] = [
    makeCapsule(pelvis, world.spine, pelvisRadius, chestRadius, 3, owner),
    makeCapsule(world.clavicleL, world.clavicleR, 0.045 * h * cp(p.torsoWidth), 0.045 * h * cp(p.torsoWidth), 3, owner),
    makeCapsule(world.spine, world.neck, 0.032 * h * cp(p.neckWidth), 0.028 * h * cp(p.neckWidth), 1, owner),
    makeCapsule(world.head, add3(world.head, scale3(hUp, 0.012 * h)), headRadius, headRadius * 0.96, 1, owner),
    makeCapsule(add3(world.head, add3(scale3(hUp, headRadius * 0.8), scale3(hFront, headRadius * 0.2))), add3(world.head, add3(scale3(hUp, headRadius * 0.68), scale3(hFront, headRadius * 0.42))), headRadius * 0.68, headRadius * 0.56, 2, owner),
    makeCapsule(add3(world.head, add3(scale3(hUp, headRadius * 0.45), scale3(hFront, -headRadius * 0.36))), add3(world.head, add3(scale3(hUp, -backLen), scale3(hFront, -headRadius * 0.48))), headRadius * 0.9, headRadius * 0.84, 2, owner),
  ];
  for (const s of [1, -1] as const) {
    const [sh, el, wr, hi, kn, an, to, hand] = s === 1
      ? [world.shoulderL, world.elbowL, world.wristL, world.hipL, world.kneeL, world.ankleL, world.toeL, rig.hands.left]
      : [world.shoulderR, world.elbowR, world.wristR, world.hipR, world.kneeR, world.ankleR, world.toeR, rig.hands.right];
    const avg = (hand.thumb + hand.index + hand.middle + hand.ring + hand.pinky) / 5;
    const [hLen, hRad, hDir] = [(0.048 - avg * 0.018) * h * cp(p.handScale), (0.024 + avg * 0.012) * h * cp(p.handScale) * (0.75 + 0.25 * cp(p.fingerWidth)), norm3(mat3Vec(mat3Euler(rig.joints[s === 1 ? "wristL" : "wristR"]), sub3(wr, el)))];
    capsules.push(
      makeCapsule(add3(world.head, add3(scale3(hRight, s * headRadius * 0.88), scale3(hUp, headRadius * 0.14))), add3(world.head, add3(scale3(hRight, s * headRadius * 0.9), scale3(hUp, -sideLen))), headRadius * 0.25, headRadius * 0.2, 2, owner),
      makeCapsule(sh, el, 0.036 * h * cp(p.upperArmWidth), 0.03 * h * cp(p.upperArmWidth), 3, owner), makeCapsule(el, wr, 0.029 * h * cp(p.lowerArmWidth), 0.022 * h * cp(p.lowerArmWidth), 3, owner),
      makeCapsule(wr, add3(wr, scale3(hDir, hLen)), hRad, hRad * 0.88, 1, owner), makeCapsule(hi, kn, 0.052 * h * cp(p.thighWidth) * cp(p.hipScale), 0.038 * h * cp(p.thighWidth), 4, owner),
      makeCapsule(kn, an, 0.037 * h * cp(p.calfWidth), 0.026 * h * cp(p.calfWidth), 4, owner), makeCapsule(an, to, 0.028 * h, 0.024 * h * (0.85 + 0.15 * cp(p.footLength)), 5, owner),
    );
  }
  const boundCenter = { x: world.spine.x, y: h * 0.5, z: world.spine.z };
  let boundRadius = 0.2;
  for (const c of capsules) boundRadius = Math.max(boundRadius, Math.hypot(c.mid.x - boundCenter.x, c.mid.y - boundCenter.y, c.mid.z - boundCenter.z) + c.boundR);
  const matColors: Record<number, CutRgb> = {
    1: parseHexRgb(rig.palette.skin, { r: 246, g: 216, b: 198 }), 2: parseHexRgb(rig.hair.hairMainHex || rig.palette.hair, { r: 46, g: 42, b: 56 }),
    3: parseHexRgb(rig.palette.primaryOutfit, FALLBACK_RGB), 4: parseHexRgb(rig.palette.secondaryOutfit, { r: 41, g: 50, b: 66 }), 5: parseHexRgb(rig.palette.accent, { r: 217, g: 107, b: 107 }),
  };
  return { owner, world, capsules, boundCenter, boundRadius, matColors, headCenter, headRadius, headBasis, pelvis, spine: world.spine, pelvisRadius, chestRadius, spineBasis };
}

function rayHitsSphere(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cy: number, cz: number, r: number, tMax: number): boolean {
  const [mx, my, mz] = [ox - cx, oy - cy, oz - cz];
  const [b, c] = [mx * dx + my * dy + mz * dz, mx * mx + my * my + mz * mz - r * r];
  if (c <= 0) return true;
  if (b > 0) return false;
  const disc = b * b - c;
  return disc >= 0 && -b - Math.sqrt(disc) <= tMax;
}

function isOccludedByBundle(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, bundle: RigBundle, tMin: number, tMax: number): boolean {
  if (!rayHitsSphere(ox, oy, oz, dx, dy, dz, bundle.boundCenter.x, bundle.boundCenter.y, bundle.boundCenter.z, bundle.boundRadius, tMax)) return false;
  for (const cap of bundle.capsules) {
    if (!rayHitsSphere(ox, oy, oz, dx, dy, dz, cap.mid.x, cap.mid.y, cap.mid.z, cap.boundR, tMax)) continue;
    const [vx, vy, vz, wx, wy, wz] = [cap.b.x - cap.a.x, cap.b.y - cap.a.y, cap.b.z - cap.a.z, ox - cap.a.x, oy - cap.a.y, oz - cap.a.z];
    const [b, c, d, e] = [dx * vx + dy * vy + dz * vz, vx * vx + vy * vy + vz * vz, dx * wx + dy * wy + dz * wz, vx * wx + vy * wy + vz * wz];
    const den = c - b * b;
    let s = den > 1e-8 ? clamp01((e - b * d) / den) : (c > 1e-8 ? clamp01((e + b * tMin) / c) : 0);
    const t = Math.max(tMin, Math.min(tMax, b * s - d));
    if (c > 1e-8 && (t === tMin || t === tMax)) s = clamp01((e + b * t) / c);
    const [px, py, pz, r] = [ox + dx * t - (cap.a.x + vx * s), oy + dy * t - (cap.a.y + vy * s), oz + dz * t - (cap.a.z + vz * s), cap.rA + (cap.rB - cap.rA) * s];
    if (px * px + py * py + pz * pz <= r * r) return true;
  }
  return false;
}

function evalLightSample(p: MannequinVec3, n: MannequinVec3, light: MannequinLightState): { readonly shade: number; readonly dir: MannequinVec3; readonly maxDist: number } {
  const [intensity, shadowFloor] = [clampRange(light.intensity, 0, 3, 1), clamp01(1 - clamp01(light.shadowIntensity) * 0.82)];
  if (light.type === "ambient") return { shade: clamp01((0.44 + 0.28 * clamp01(n.y * 0.5 + 0.5)) * intensity * (0.55 + 0.45 * shadowFloor)), dir: norm3({ x: -0.32, y: 0.9, z: 0.28 }), maxDist: 20 };
  if (light.type === "directional") { const dir = norm3(light.direction ?? DEFAULT_KEY_DIR); return { shade: clamp01((shadowFloor * 0.34 + Math.max(0, dot3(n, dir)) * 0.82) * intensity), dir, maxDist: 20 }; }
  const lPos = light.position ?? { x: -1.4, y: 2.1, z: 1.1 };
  const toL = sub3(lPos, p);
  const dist = Math.max(0.05, Math.hypot(toL.x, toL.y, toL.z));
  const [dir, aim, halfRad] = [{ x: toL.x / dist, y: toL.y / dist, z: toL.z / dist }, norm3(light.direction ?? sub3({ x: 0, y: 0.95, z: 0 }, lPos)), clampRange(light.coneAngleDeg, 6, 170, 46) * 0.5 * DEG2RAD];
  const outerCos = Math.cos(halfRad);
  const cone = clamp01((dot3({ x: -dir.x, y: -dir.y, z: -dir.z }, aim) - outerCos) / Math.max(1e-4, Math.cos(halfRad * (1 - clamp01(light.penumbra))) - outerCos));
  return { shade: clamp01((shadowFloor * 0.24 + Math.max(0, dot3(n, dir)) * cone * clamp01(1 - (dist / Math.max(0.5, light.distance)) * 0.55) * 0.96) * intensity), dir, maxDist: dist };
}

function sampleSurfacePoint(bundle: RigBundle, zone: "head" | "torso", u: number, v: number): { readonly pt: MannequinVec3; readonly normal: MannequinVec3 } {
  const [cu, cv] = [clampRange(u, -1, 1, 0), clampRange(v, -1, 1, 0)];
  const az = cu * Math.PI * 0.44;
  if (zone === "head") {
    const el = cv * Math.PI * 0.36;
    const normal = norm3(mat3Vec(bundle.headBasis, { x: Math.cos(el) * Math.sin(az), y: Math.sin(el), z: Math.cos(el) * Math.cos(az) }));
    return { pt: add3(bundle.headCenter, scale3(normal, bundle.headRadius * 1.02)), normal };
  }
  const vt = (cv + 1) * 0.5;
  const axisPt: MannequinVec3 = { x: bundle.pelvis.x + (bundle.spine.x - bundle.pelvis.x) * vt, y: bundle.pelvis.y + (bundle.spine.y - bundle.pelvis.y) * vt, z: bundle.pelvis.z + (bundle.spine.z - bundle.pelvis.z) * vt };
  const normal = norm3(mat3Vec(bundle.spineBasis, { x: Math.sin(az), y: 0, z: Math.cos(az) }));
  return { pt: add3(axisPt, scale3(normal, (bundle.pelvisRadius + (bundle.chestRadius - bundle.pelvisRadius) * vt) * 1.02)), normal };
}

export function renderDuo3dSceneWithSurfaceGuideAndCastShadows(input: RenderDuo3dSceneInput): Duo3dRenderResult {
  assertCutDimensions(input.width, input.height);
  const { width, height, scene } = input;
  const [camera, light, bundleA, bundleB] = [
    input.camera ?? scene.recommendedCamera, input.light ?? createMannequinLight({ type: "directional", direction: DEFAULT_KEY_DIR, intensity: 1.05, shadowIntensity: 0.78 }),
    buildRigBundle(scene.rigA, 1), buildRigBundle(scene.rigB, 2),
  ];
  const tPt: MannequinVec3 = { x: Number.isFinite(camera.targetPoint.x) ? camera.targetPoint.x : 0, y: Number.isFinite(camera.targetPoint.y) ? camera.targetPoint.y : 0.9, z: Number.isFinite(camera.targetPoint.z) ? camera.targetPoint.z : 0 };
  const [yaw, pitch, roll, dolly] = [clampRange(camera.yawDeg, -360, 360, 0) * DEG2RAD, clampRange(camera.pitchDeg, -82, 82, 4) * DEG2RAD, clampRange(camera.rollDeg, -180, 180, 0) * DEG2RAD, clampRange(camera.dolly, 0.45, 25, 3.15)];
  const camPos: MannequinVec3 = { x: tPt.x + dolly * Math.cos(pitch) * Math.sin(yaw), y: tPt.y + dolly * Math.sin(pitch), z: tPt.z + dolly * Math.cos(pitch) * Math.cos(yaw) };
  const forward = norm3(sub3(tPt, camPos));
  const right0 = norm3(cross3(forward, Math.abs(forward.y) > 0.98 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 }));
  const [up0, cr, sr, focal] = [cross3(right0, forward), Math.cos(roll), Math.sin(roll), (height * 0.5) / Math.tan(resolveMannequinCameraFovDeg(camera) * 0.5 * DEG2RAD)];
  const [right, up]: [MannequinVec3, MannequinVec3] = [{ x: right0.x * cr + up0.x * sr, y: right0.y * cr + up0.y * sr, z: right0.z * cr + up0.z * sr }, { x: up0.x * cr - right0.x * sr, y: up0.y * cr - right0.y * sr, z: up0.z * cr - right0.z * sr }];
  const project = (pt: MannequinVec3) => { const rel = sub3(pt, camPos); const cz = dot3(rel, forward); const sz = Math.max(0.08, cz); return { x: width * 0.5 + (dot3(rel, right) / sz) * focal, y: height * 0.5 - (dot3(rel, up) / sz) * focal, z: cz }; };

  const total = width * height;
  const [compositeRgba, unlitBaseRgba, castShadowBuf, surfaceGuideBuf] = [createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height)];
  const [zBuf, silhouetteMask, shadingMap, materialMap, ownerMap] = [new Float32Array(total).fill(Infinity), new Uint8Array(total), new Float32Array(total), new Uint8Array(total), new Uint8Array(total)];
  const [wxBuf, wyBuf, wzBuf, nxBuf, nyBuf, nzBuf] = [new Float32Array(total), new Float32Array(total), new Float32Array(total), new Float32Array(total), new Float32Array(total), new Float32Array(total)];
  const lRgb = parseHexRgb(light.colorHex, { r: 255, g: 247, b: 236 });
  const lMul = { r: 0.76 + (0.24 * lRgb.r) / 255, g: 0.76 + (0.24 * lRgb.g) / 255, b: 0.76 + (0.24 * lRgb.b) / 255 };

  // 1단계: 두 캐릭터(A/B) 캡슐을 단일 공유 Z-버퍼에 래스터화
  for (const bundle of [bundleA, bundleB] as const) {
    for (const cap of bundle.capsules) {
      const [pa, pb] = [project(cap.a), project(cap.b)];
      if (pa.z <= 0.08 && pb.z <= 0.08) continue;
      const [za, zb] = [Math.max(0.08, pa.z), Math.max(0.08, pb.z)];
      const [prA, prB] = [Math.max(1.2, (cap.rA / za) * focal), Math.max(1.2, (cap.rB / zb) * focal)];
      const pad = Math.max(prA, prB) + 1;
      const [x0, x1, y0, y1] = [Math.max(0, Math.floor(Math.min(pa.x, pb.x) - pad)), Math.min(width - 1, Math.ceil(Math.max(pa.x, pb.x) + pad)), Math.max(0, Math.floor(Math.min(pa.y, pb.y) - pad)), Math.min(height - 1, Math.ceil(Math.max(pa.y, pb.y) + pad))];
      const [sdx, sdy, baseRgb] = [pb.x - pa.x, pb.y - pa.y, bundle.matColors[cap.matId] ?? FALLBACK_RGB];
      const lenSq = sdx * sdx + sdy * sdy;
      for (let py = y0; py <= y1; py += 1) for (let px = x0; px <= x1; px += 1) {
        const t = lenSq > 1e-6 ? clamp01(((px - pa.x) * sdx + (py - pa.y) * sdy) / lenSq) : 0;
        const rPx = prA + (prB - prA) * t;
        const [dx, dy] = [(px - (pa.x + sdx * t)) / rPx, (py - (pa.y + sdy * t)) / rPx];
        const d2 = dx * dx + dy * dy;
        if (d2 > 1) continue;
        const [nz, rW] = [Math.sqrt(Math.max(0, 1 - d2)), cap.rA + (cap.rB - cap.rA) * t];
        const [z, idx] = [za + (zb - za) * t - rW * nz, py * width + px];
        if (z >= (zBuf[idx] ?? Infinity)) continue;
        zBuf[idx] = z;
        const nW = norm3({ x: right.x * dx - up.x * dy - forward.x * nz, y: right.y * dx - up.y * dy - forward.y * nz, z: right.z * dx - up.z * dy - forward.z * nz });
        const pW: MannequinVec3 = { x: cap.a.x + (cap.b.x - cap.a.x) * t + nW.x * rW, y: cap.a.y + (cap.b.y - cap.a.y) * t + nW.y * rW, z: cap.a.z + (cap.b.z - cap.a.z) * t + nW.z * rW };
        const { shade } = evalLightSample(pW, nW, light);
        const lit = 0.26 + 0.74 * shade;
        silhouetteMask[idx] = 1; shadingMap[idx] = shade; materialMap[idx] = (bundle.owner - 1) * 8 + cap.matId; ownerMap[idx] = bundle.owner;
        wxBuf[idx] = pW.x; wyBuf[idx] = pW.y; wzBuf[idx] = pW.z; nxBuf[idx] = nW.x; nyBuf[idx] = nW.y; nzBuf[idx] = nW.z;
        setPx(unlitBaseRgba.data, idx * 4, baseRgb.r, baseRgb.g, baseRgb.b, 255);
        setPx(compositeRgba.data, idx * 4, Math.round(Math.min(255, baseRgb.r * lit * lMul.r)), Math.round(Math.min(255, baseRgb.g * lit * lMul.g)), Math.round(Math.min(255, baseRgb.b * lit * lMul.b)), 255);
      }
    }
  }

  // 2단계: 방향성 광원 투영 그림자(캐릭터 간 상호 차폐 + 바닥 y=0 접지 그림자)
  const shadowStrength = clamp01(light.shadowIntensity) * (light.type === "ambient" ? 0.35 : 1);
  const [stageMidX, stageMidZ] = [(bundleA.boundCenter.x + bundleB.boundCenter.x) * 0.5, (bundleA.boundCenter.z + bundleB.boundCenter.z) * 0.5];
  let shadowPixelCount = 0;
  if (shadowStrength > 0.01) {
    for (let py = 0; py < height; py += 1) for (let px = 0; px < width; px += 1) {
      const [idx, o] = [py * width + px, (py * width + px) * 4];
      const owner = ownerMap[idx] ?? 0;
      if (owner === 1 || owner === 2) {
        const [pW, nW] = [{ x: wxBuf[idx] ?? 0, y: wyBuf[idx] ?? 0, z: wzBuf[idx] ?? 0 }, { x: nxBuf[idx] ?? 0, y: nyBuf[idx] ?? 1, z: nzBuf[idx] ?? 0 }];
        const { dir, maxDist } = evalLightSample(pW, nW, light);
        if (dot3(nW, dir) <= 0.01 || !isOccludedByBundle(pW.x, pW.y, pW.z, dir.x, dir.y, dir.z, owner === 1 ? bundleB : bundleA, 0.015, maxDist)) continue;
        shadingMap[idx] = (shadingMap[idx] ?? 0) * (1 - 0.58 * shadowStrength);
        const dark = 1 - 0.48 * shadowStrength;
        setPx(compositeRgba.data, o, Math.round((compositeRgba.data[o] ?? 0) * dark * 0.92), Math.round((compositeRgba.data[o + 1] ?? 0) * dark * 0.95), Math.round(Math.min(255, (compositeRgba.data[o + 2] ?? 0) * dark * 1.05)), 255);
        setPx(castShadowBuf.data, o, SHADOW_CHAR_RGB.r, SHADOW_CHAR_RGB.g, SHADOW_CHAR_RGB.b, Math.round(clamp01(0.36 + 0.38 * shadowStrength) * 255));
        shadowPixelCount += 1;
      } else if (camPos.y > 0.01) {
        const [uCam, vCam] = [(px - width * 0.5) / focal, (height * 0.5 - py) / focal];
        const rayDir = norm3({ x: forward.x + right.x * uCam + up.x * vCam, y: forward.y + right.y * uCam + up.y * vCam, z: forward.z + right.z * uCam + up.z * vCam });
        if (rayDir.y >= -1e-4) continue;
        const tGround = -camPos.y / rayDir.y;
        if (tGround <= 0.05 || tGround > 18) continue;
        const gPt: MannequinVec3 = { x: camPos.x + rayDir.x * tGround, y: 0.004, z: camPos.z + rayDir.z * tGround };
        const distCenter = Math.hypot(gPt.x - stageMidX, gPt.z - stageMidZ);
        if (distCenter > 2.8) continue;
        const { dir, maxDist } = evalLightSample(gPt, { x: 0, y: 1, z: 0 }, light);
        if (dir.y <= 0.01 || (!isOccludedByBundle(gPt.x, gPt.y, gPt.z, dir.x, dir.y, dir.z, bundleA, 0.01, maxDist) && !isOccludedByBundle(gPt.x, gPt.y, gPt.z, dir.x, dir.y, dir.z, bundleB, 0.01, maxDist))) continue;
        const alpha = Math.round(clamp01((0.3 + 0.36 * shadowStrength) * clamp01(1 - distCenter / 3.2)) * 255);
        if (alpha <= 0) continue;
        setPx(castShadowBuf.data, o, SHADOW_GROUND_RGB.r, SHADOW_GROUND_RGB.g, SHADOW_GROUND_RGB.b, alpha);
        blendOver(compositeRgba.data, o, SHADOW_GROUND_RGB.r, SHADOW_GROUND_RGB.g, SHADOW_GROUND_RGB.b, alpha);
        shadowPixelCount += 1;
      }
    }
  }

  // 3단계: 3D 표면 고정 페인트 가이드 투영(전면 가시성 + 공유 Z-버퍼 차폐 반영)
  let guidePixelCount = 0;
  if (input.showSurfaceGuides !== false) {
    for (const mark of (input.surfaceMarks ?? DEFAULT_FACE_SURFACE_GUIDES).slice(0, 128)) {
      if (!Number.isFinite(mark.u0) || !Number.isFinite(mark.v0) || !Number.isFinite(mark.u1) || !Number.isFinite(mark.v1)) continue;
      const [bundle, rgb, radius] = [mark.target === "B" ? bundleB : bundleA, parseHexRgb(mark.colorHex, { r: 46, g: 123, b: 232 }), clampRange(mark.widthPx, 0.75, 8, 1.5) * 0.5];
      const steps = Math.max(12, Math.min(64, Math.ceil(Math.hypot(mark.u1 - mark.u0, mark.v1 - mark.v0) * 32)));
      let prev: { readonly x: number; readonly y: number; readonly z: number } | null = null;
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const { pt, normal } = sampleSurfacePoint(bundle, mark.zone, mark.u0 + (mark.u1 - mark.u0) * t, mark.v0 + (mark.v1 - mark.v0) * t);
        if (dot3(normal, norm3(sub3(camPos, pt))) <= 0.06) { prev = null; continue; }
        const pr = project(pt);
        if (pr.z <= 0.08 || pr.x < -radius || pr.x >= width + radius || pr.y < -radius || pr.y >= height + radius) { prev = null; continue; }
        const cIdx = Math.max(0, Math.min(height - 1, Math.round(pr.y))) * width + Math.max(0, Math.min(width - 1, Math.round(pr.x)));
        const [cOwner, cDepth] = [ownerMap[cIdx] ?? 0, zBuf[cIdx] ?? Infinity];
        if (cOwner === bundle.owner ? pr.z > cDepth + 0.055 : (cOwner !== 0 && pr.z > cDepth - 0.005)) { prev = null; continue; }
        if (prev) {
          const [dx, dy, dz] = [pr.x - prev.x, pr.y - prev.y, pr.z - prev.z];
          const [sx, ex, sy, ey, lenSq] = [Math.max(0, Math.floor(Math.min(prev.x, pr.x) - radius - 1)), Math.min(width - 1, Math.ceil(Math.max(prev.x, pr.x) + radius + 1)), Math.max(0, Math.floor(Math.min(prev.y, pr.y) - radius - 1)), Math.min(height - 1, Math.ceil(Math.max(prev.y, pr.y) + radius + 1)), dx * dx + dy * dy];
          for (let py = sy; py <= ey; py += 1) for (let px = sx; px <= ex; px += 1) {
            const st = lenSq > 1e-6 ? clamp01(((px - prev.x) * dx + (py - prev.y) * dy) / lenSq) : 0;
            const dist = Math.hypot(px - (prev.x + dx * st), py - (prev.y + dy * st));
            if (dist > radius + 0.5) continue;
            const pIdx = py * width + px;
            const pOwner = ownerMap[pIdx] ?? 0;
            const pDepth = zBuf[pIdx] ?? Infinity;
            const segZ = prev.z + dz * st;
            if (pOwner === bundle.owner ? segZ > pDepth + 0.055 : (pOwner !== 0 && segZ > pDepth - 0.005)) continue;
            const a = Math.round(clamp01(1 - Math.max(0, dist - radius + 0.35)) * 235);
            if (a <= 0) continue;
            const o = pIdx * 4;
            if ((surfaceGuideBuf.data[o + 3] ?? 0) === 0) guidePixelCount += 1;
            if (a > (surfaceGuideBuf.data[o + 3] ?? 0)) setPx(surfaceGuideBuf.data, o, rgb.r, rgb.g, rgb.b, a);
            blendOver(compositeRgba.data, o, rgb.r, rgb.g, rgb.b, a);
          }
        }
        prev = pr;
      }
    }
  }

  // 4단계: 2D 웹툰 컷 커밋용 레이어 변환(밑색 → 투영 그림자 → 표면 가이드 → 선화)
  const jointScreenPoints = {} as Record<MannequinJointId, { readonly x: number; readonly y: number }>;
  for (const id of MANNEQUIN_JOINT_IDS) { const pr = project(bundleA.world[id]); jointScreenPoints[id] = { x: Number(pr.x.toFixed(2)), y: Number(pr.y.toFixed(2)) }; }
  let [minX, minY, maxX, maxY] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if ((silhouetteMask[y * width + x] ?? 0) > 0) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const preview: MannequinCameraPreviewResult = {
    width, height, rgba: unlitBaseRgba, silhouetteMask, shadingMap, materialMap, jointScreenPoints,
    projectedBounds: maxX >= minX ? { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 } : { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
  };
  const converted = convertMannequinPreviewToWebtoonLayers(preview, { lineStrength: 0.78, poseStrength: 0.75, styleWeight: 0.65, variationStrength: 0.1, faceClarity: 0.2, preservePreGenColor: true, paperlessTransparentLineart: true }, scene.rigA.palette);
  const castShadowLayer = makeLayer("duo-3d-cast-shadow", "2인 3D 투영 그림자", "cel-shadow", CUT_PSD_FOLDERS.characterColor, castShadowBuf, "multiply", 0.85);
  const surfaceGuideLayer = makeLayer("duo-3d-surface-guide", "3D 표면 페인트 가이드", "rough-sketch", CUT_PSD_FOLDERS.roughSketch, surfaceGuideBuf, "normal", 0.92);
  const flatLayers: readonly CutProductionLayer[] = guidePixelCount > 0 ? [converted.baseColorLayer, castShadowLayer, surfaceGuideLayer, converted.lineartLayer] : [converted.baseColorLayer, castShadowLayer, converted.lineartLayer];
  return { compositeRgba, castShadowLayer, surfaceGuideLayer, flatLayers, shadowPixelCount, guidePixelCount, summaryKo: `${scene.labelKo} 2인 렌더 완료 · 투영 그림자 ${shadowPixelCount}px · 3D 표면 가이드 ${guidePixelCount}px` };
}
