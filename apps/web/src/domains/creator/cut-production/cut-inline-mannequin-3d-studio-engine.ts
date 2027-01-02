import { buildOklchScenePalette, getThemeSpec, oklchToSrgbRgba, type AutoBgThemeId } from "../auto-bg-crowd/auto-bg-crowd-palettes";
import { normalizeCutRegion, type CutNormalizedRegion } from "./cut-gesture-region-tools";
import {
  assertCutDimensions, assertCutRgbaBuffer, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, DEFAULT_CUT_CHARACTER_PALETTE, DEFAULT_CUT_INK_HEX,
  parseHexRgb, resolveCharacterPalette, type CutBlendMode, type CutCharacterPalette, type CutProductionLayer, type CutProductionLayerRole, type CutPsdFolderName, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export interface MannequinVec3 { readonly x: number; readonly y: number; readonly z: number; }
export interface MannequinJointRotation { readonly pitchDeg: number; readonly yawDeg: number; readonly rollDeg: number; }
export interface MannequinBodyProportions21 {
  readonly heightCm: number; readonly headScale: number; readonly neckLength: number; readonly neckWidth: number; readonly shoulderWidth: number;
  readonly torsoWidth: number; readonly torsoLength: number; readonly chestScale: number; readonly upperArmWidth: number; readonly upperArmLength: number;
  readonly lowerArmWidth: number; readonly lowerArmLength: number; readonly handScale: number; readonly fingerWidth: number; readonly pelvicWidth: number;
  readonly hipScale: number; readonly thighWidth: number; readonly thighLength: number; readonly calfWidth: number; readonly calfLength: number; readonly footLength: number;
}
export const MANNEQUIN_BODY_PRESET_IDS = ["standard-webtoon", "fist-foreshortening", "slender-romance", "heroic-broad", "compact-youth"] as const;
export type MannequinBodyPresetId = (typeof MANNEQUIN_BODY_PRESET_IDS)[number];
const BASE_P: MannequinBodyProportions21 = Object.freeze({
  heightCm: 174, headScale: 1, neckLength: 1, neckWidth: 1, shoulderWidth: 1, torsoWidth: 1, torsoLength: 1, chestScale: 1, upperArmWidth: 1, upperArmLength: 1,
  lowerArmWidth: 1, lowerArmLength: 1, handScale: 1, fingerWidth: 1, pelvicWidth: 1, hipScale: 1, thighWidth: 1, thighLength: 1, calfWidth: 1, calfLength: 1, footLength: 1,
});
export const MANNEQUIN_BODY_PROPORTION_KEYS: readonly (keyof MannequinBodyProportions21)[] = Object.freeze(Object.keys(BASE_P) as (keyof MannequinBodyProportions21)[]);
const bp = (o: Partial<MannequinBodyProportions21>): MannequinBodyProportions21 => Object.freeze({ ...BASE_P, ...o });
export const MANNEQUIN_BODY_PRESETS: Readonly<Record<MannequinBodyPresetId, MannequinBodyProportions21>> = Object.freeze({
  "standard-webtoon": BASE_P,
  "fist-foreshortening": bp({ heightCm: 178, shoulderWidth: 1.12, chestScale: 1.1, upperArmWidth: 1.12, upperArmLength: 1.08, lowerArmWidth: 1.2, lowerArmLength: 1.16, handScale: 1.48, fingerWidth: 1.22 }),
  "slender-romance": bp({ heightCm: 176, headScale: 0.92, neckLength: 1.14, neckWidth: 0.86, shoulderWidth: 0.92, torsoWidth: 0.86, torsoLength: 1.02, chestScale: 0.94, upperArmWidth: 0.84, lowerArmWidth: 0.82, pelvicWidth: 0.96, hipScale: 1.02, thighWidth: 0.88, thighLength: 1.1, calfWidth: 0.84, calfLength: 1.12 }),
  "heroic-broad": bp({ heightCm: 186, headScale: 0.94, neckWidth: 1.18, shoulderWidth: 1.24, torsoWidth: 1.16, torsoLength: 1.04, chestScale: 1.24, upperArmWidth: 1.22, lowerArmWidth: 1.15, handScale: 1.12, pelvicWidth: 1.06, thighWidth: 1.18, calfWidth: 1.12, footLength: 1.08 }),
  "compact-youth": bp({ heightCm: 156, headScale: 1.16, neckLength: 0.92, neckWidth: 0.9, shoulderWidth: 0.86, torsoWidth: 0.88, torsoLength: 0.9, chestScale: 0.88, upperArmLength: 0.9, lowerArmLength: 0.9, handScale: 0.96, pelvicWidth: 0.9, thighLength: 0.88, calfLength: 0.88, footLength: 0.92 }),
});
export const MANNEQUIN_HAIR_FRONT_IDS = ["see-through-bangs", "side-part", "curtain-part", "slick-back", "blunt-bangs"] as const;
export const MANNEQUIN_HAIR_SIDE_IDS = ["ear-tuck", "cheek-frame", "hime-cut", "short-taper", "wavy-side"] as const;
export const MANNEQUIN_HAIR_BACK_IDS = ["short-crop", "bob-cut", "long-straight", "high-ponytail", "low-bun"] as const;
export interface MannequinHairStyle { readonly hairFront: string; readonly hairSide: string; readonly hairBack: string; readonly hairMainHex: string; readonly keepHairMainColor: boolean; }
export const MANNEQUIN_JOINT_IDS = ["spine", "neck", "head", "clavicleL", "clavicleR", "shoulderL", "shoulderR", "elbowL", "elbowR", "wristL", "wristR", "hipL", "hipR", "kneeL", "kneeR", "ankleL", "ankleR", "toeL", "toeR"] as const;
export type MannequinJointId = (typeof MANNEQUIN_JOINT_IDS)[number];
export type MannequinJointAngles = Readonly<Record<MannequinJointId, MannequinJointRotation>>;
export interface MannequinHandCurl { readonly thumb: number; readonly index: number; readonly middle: number; readonly ring: number; readonly pinky: number; }
export type MannequinHandPresetId = "open" | "fist" | "point" | "grip" | "peace";
export const MANNEQUIN_HAND_PRESETS: Readonly<Record<MannequinHandPresetId, MannequinHandCurl>> = Object.freeze({
  open: Object.freeze({ thumb: 0.08, index: 0.05, middle: 0.05, ring: 0.08, pinky: 0.1 }),
  fist: Object.freeze({ thumb: 0.85, index: 0.96, middle: 0.98, ring: 0.98, pinky: 0.96 }),
  point: Object.freeze({ thumb: 0.72, index: 0.04, middle: 0.92, ring: 0.95, pinky: 0.96 }),
  grip: Object.freeze({ thumb: 0.65, index: 0.72, middle: 0.76, ring: 0.8, pinky: 0.82 }),
  peace: Object.freeze({ thumb: 0.82, index: 0.04, middle: 0.06, ring: 0.94, pinky: 0.96 }),
});
export interface MannequinRigState {
  readonly id: string; readonly presetId: MannequinBodyPresetId; readonly proportions: MannequinBodyProportions21; readonly hair: MannequinHairStyle;
  readonly palette: Required<CutCharacterPalette>; readonly joints: MannequinJointAngles; readonly hands: { readonly left: MannequinHandCurl; readonly right: MannequinHandCurl };
  readonly expressionId: string; readonly rootOffset: MannequinVec3; readonly groundY: number;
}
export const MANNEQUIN_LENS_IDS = ["ultra-wide", "wide", "standard", "telephoto"] as const;
export type MannequinLensId = (typeof MANNEQUIN_LENS_IDS)[number];
export const MANNEQUIN_LENS_FOV_DEG: Readonly<Record<MannequinLensId, number>> = Object.freeze({ "ultra-wide": 84, wide: 64, standard: 42, telephoto: 24 });
export type MannequinCameraAnglePreset = "low" | "eye" | "high";
export const MANNEQUIN_CAMERA_ANGLE_PITCH_DEG: Readonly<Record<MannequinCameraAnglePreset, number>> = Object.freeze({ low: -18, eye: 2, high: 22 });
export interface MannequinCameraState {
  readonly lensId: MannequinLensId; readonly fovDeg?: number; readonly anglePreset: MannequinCameraAnglePreset;
  readonly yawDeg: number; readonly pitchDeg: number; readonly rollDeg: number; readonly dolly: number; readonly targetPoint: MannequinVec3;
}
export type MannequinLightType = "spot" | "directional" | "ambient";
export interface MannequinLightState {
  readonly type: MannequinLightType; readonly colorHex: string; readonly intensity: number; readonly distance: number;
  readonly penumbra: number; readonly coneAngleDeg: number; readonly shadowIntensity: number; readonly direction?: MannequinVec3; readonly position?: MannequinVec3;
}
export interface MannequinProjectedBounds { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number; readonly width: number; readonly height: number; }
export interface MannequinCameraPreviewResult {
  readonly width: number; readonly height: number; readonly rgba: CutRgbaBuffer; readonly silhouetteMask: Uint8Array; readonly shadingMap: Float32Array;
  readonly materialMap: Uint8Array; readonly jointScreenPoints: Record<MannequinJointId, { readonly x: number; readonly y: number }>; readonly projectedBounds: MannequinProjectedBounds;
}
export interface MannequinCutComposition { readonly rig: MannequinRigState; readonly camera: MannequinCameraState; readonly light: MannequinLightState; readonly lineOfActionDeg?: number; }
export interface PastedCutCompositionItem { readonly frameId: string; readonly cutIndex: number; readonly isReverseShot: boolean; readonly lineOfActionDeg: number; readonly composition: MannequinCutComposition; }
export interface MannequinTo2dSliders {
  readonly lineStrength: number; readonly poseStrength: number; readonly styleWeight: number; readonly variationStrength: number;
  readonly faceClarity: number; readonly preservePreGenColor: boolean; readonly paperlessTransparentLineart: boolean;
}
export interface MannequinTo2dResult {
  readonly lineartLayer: CutProductionLayer; readonly baseColorLayer: CutProductionLayer; readonly celShadowLayer: CutProductionLayer;
  readonly highlightLayer: CutProductionLayer; readonly layers: readonly [CutProductionLayer, CutProductionLayer, CutProductionLayer, CutProductionLayer];
}
export interface RegionBoundCutLayerInput {
  readonly width: number; readonly height: number; readonly region: CutNormalizedRegion; readonly characterPalettes?: readonly CutCharacterPalette[];
  readonly backgroundTheme?: AutoBgThemeId; readonly mode: "character-lineart" | "background-fill"; readonly labelKo?: string;
}
export interface RefinedLiveSketchResult { readonly layer: CutProductionLayer; readonly smoothingPct: number; readonly removedPaperPixelCount: number; readonly inkPixelCount: number; }

const DEG2RAD = Math.PI / 180;
const FALLBACK_RGB: CutRgb = Object.freeze({ r: 62, g: 93, b: 130 });
const clampRange = (v: number, min: number, max: number): number => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min);
const cleanZero = (v: number): number => (!Number.isFinite(v) || Math.abs(v) < 1e-10 ? 0 : v);
const normSlider = (v: number, fb = 0.5): number => (!Number.isFinite(v) ? fb : clamp01(v > 1 ? v / 100 : v));
const normalizeYawDeg = (deg: number): number => { const n = ((((Number.isFinite(deg) ? deg : 0) + 180) % 360) + 360) % 360 - 180; return n === -180 ? 180 : Object.is(n, -0) ? 0 : n; };
const setPx = (d: Uint8ClampedArray, o: number, r: number, g: number, b: number, a: number): void => { d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a; };
const makeLayer = (id: string, name: string, role: CutProductionLayerRole, folder: CutPsdFolderName, rgba: CutRgbaBuffer, blendMode: CutBlendMode = "normal", opacity = 1, clipBelow = false): CutProductionLayer =>
  ({ id, name, role, folder, rgba, blendMode, opacity, clipBelow, visible: true, source: { isServerAi: false } });

type Mat3 = readonly [number, number, number, number, number, number, number, number, number];
const add3 = (a: MannequinVec3, b: MannequinVec3): MannequinVec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub3 = (a: MannequinVec3, b: MannequinVec3): MannequinVec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot3 = (a: MannequinVec3, b: MannequinVec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross3 = (a: MannequinVec3, b: MannequinVec3): MannequinVec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm3 = (v: MannequinVec3): MannequinVec3 => { const l = Math.hypot(v.x, v.y, v.z); return l > 1e-9 ? { x: v.x / l, y: v.y / l, z: v.z / l } : { x: 0, y: 0, z: 1 }; };
const mat3Euler = (rot: MannequinJointRotation): Mat3 => {
  const [px, py, pz] = [clampRange(rot.pitchDeg, -180, 180) * DEG2RAD, clampRange(rot.yawDeg, -180, 180) * DEG2RAD, clampRange(rot.rollDeg, -180, 180) * DEG2RAD];
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(px), Math.sin(px), Math.cos(py), Math.sin(py), Math.cos(pz), Math.sin(pz)];
  return [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx, cx * sz, cx * cz, -sx, -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx];
};
const mat3Mul = (a: Mat3, b: Mat3): Mat3 => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const mat3Vec = (m: Mat3, v: MannequinVec3): MannequinVec3 => ({ x: m[0] * v.x + m[1] * v.y + m[2] * v.z, y: m[3] * v.x + m[4] * v.y + m[5] * v.z, z: m[6] * v.x + m[7] * v.y + m[8] * v.z });
const cloneJoints = (src?: MannequinJointAngles): MannequinJointAngles => {
  const out = {} as Record<MannequinJointId, MannequinJointRotation>;
  for (const id of MANNEQUIN_JOINT_IDS) out[id] = src ? { ...src[id] } : { pitchDeg: 0, yawDeg: 0, rollDeg: 0 };
  return out;
};
const cloneCam = (c: MannequinCameraState): MannequinCameraState => ({ ...c, targetPoint: { ...c.targetPoint } });
const cloneLight = (l: MannequinLightState): MannequinLightState => ({ ...l, ...(l.direction ? { direction: { ...l.direction } } : {}), ...(l.position ? { position: { ...l.position } } : {}) });
const buildMatPalette = (pal: Required<CutCharacterPalette>, hairHex?: string): Record<number, CutRgb> => ({
  1: parseHexRgb(pal.skin, { r: 246, g: 216, b: 198 }), 2: parseHexRgb(hairHex || pal.hair, { r: 46, g: 42, b: 56 }),
  3: parseHexRgb(pal.primaryOutfit, FALLBACK_RGB), 4: parseHexRgb(pal.secondaryOutfit, { r: 41, g: 50, b: 66 }), 5: parseHexRgb(pal.accent, { r: 217, g: 107, b: 107 }),
});
const cloneRig = (r: MannequinRigState): MannequinRigState => ({
  ...r, proportions: { ...r.proportions }, hair: { ...r.hair }, palette: { ...r.palette },
  joints: cloneJoints(r.joints), hands: { left: { ...r.hands.left }, right: { ...r.hands.right } }, rootOffset: { ...r.rootOffset },
});

export function createMannequinRig(options?: { readonly id?: string; readonly presetId?: MannequinBodyPresetId; readonly proportions?: Partial<MannequinBodyProportions21>; readonly hair?: Partial<MannequinHairStyle>; readonly palette?: Partial<CutCharacterPalette>; readonly expressionId?: string; }): MannequinRigState {
  const [presetId, palette] = [options?.presetId ?? "standard-webtoon", resolveCharacterPalette(options?.palette)];
  return snapMannequinRigToGround({
    id: options?.id?.trim() || "mannequin-rig-main", presetId, proportions: { ...MANNEQUIN_BODY_PRESETS[presetId], ...options?.proportions },
    hair: { hairFront: options?.hair?.hairFront ?? "see-through-bangs", hairSide: options?.hair?.hairSide ?? "cheek-frame", hairBack: options?.hair?.hairBack ?? "short-crop", hairMainHex: options?.hair?.hairMainHex ?? palette.hair, keepHairMainColor: options?.hair?.keepHairMainColor ?? true },
    palette, joints: cloneJoints(), hands: { left: { ...MANNEQUIN_HAND_PRESETS.open }, right: { ...MANNEQUIN_HAND_PRESETS.open } },
    expressionId: options?.expressionId ?? "neutral", rootOffset: { x: 0, y: 0, z: 0 }, groundY: 0,
  });
}

export function createMannequinCamera(partial?: Partial<MannequinCameraState>): MannequinCameraState {
  const [lensId, anglePreset] = [partial?.lensId ?? "standard", partial?.anglePreset ?? "eye"];
  return { lensId, ...(partial?.fovDeg !== undefined ? { fovDeg: partial.fovDeg } : {}), anglePreset, yawDeg: partial?.yawDeg ?? 0, pitchDeg: partial?.pitchDeg ?? MANNEQUIN_CAMERA_ANGLE_PITCH_DEG[anglePreset], rollDeg: partial?.rollDeg ?? 0, dolly: partial?.dolly ?? 3.1, targetPoint: partial?.targetPoint ? { ...partial.targetPoint } : { x: 0, y: 0.94, z: 0 } };
}

export function createMannequinLight(partial?: Partial<MannequinLightState>): MannequinLightState {
  return { type: partial?.type ?? "directional", colorHex: partial?.colorHex ?? "#FFF7EC", intensity: partial?.intensity ?? 1, distance: partial?.distance ?? 5.5, penumbra: partial?.penumbra ?? 0.35, coneAngleDeg: partial?.coneAngleDeg ?? 46, shadowIntensity: partial?.shadowIntensity ?? 0.65, ...(partial?.direction ? { direction: { ...partial.direction } } : {}), ...(partial?.position ? { position: { ...partial.position } } : {}) };
}

export const resolveMannequinCameraFovDeg = (camera: MannequinCameraState): number => clampRange(camera.fovDeg ?? MANNEQUIN_LENS_FOV_DEG[camera.lensId], 12, 120);

export function updateMannequinHairStyle(rig: MannequinRigState, patch: Partial<MannequinHairStyle>): MannequinRigState {
  const keepHairMainColor = patch.keepHairMainColor ?? rig.hair.keepHairMainColor;
  const hairMainHex = keepHairMainColor ? rig.hair.hairMainHex : (patch.hairMainHex?.trim() || rig.hair.hairMainHex);
  return { ...rig, hair: { hairFront: patch.hairFront ?? rig.hair.hairFront, hairSide: patch.hairSide ?? rig.hair.hairSide, hairBack: patch.hairBack ?? rig.hair.hairBack, hairMainHex, keepHairMainColor }, palette: hairMainHex !== rig.hair.hairMainHex ? { ...rig.palette, hair: hairMainHex } : rig.palette };
}

export function applyHandCurlPreset(rig: MannequinRigState, hand: "left" | "right" | "both", preset: MannequinHandPresetId): MannequinRigState {
  const curl = MANNEQUIN_HAND_PRESETS[preset];
  return { ...rig, hands: { left: hand !== "right" ? { ...curl } : { ...rig.hands.left }, right: hand !== "left" ? { ...curl } : { ...rig.hands.right } } };
}

export function computeMannequinWorldJoints(rig: MannequinRigState): Record<MannequinJointId, MannequinVec3> {
  const [p, h, sc] = [rig.proportions, clampRange(rig.proportions.heightCm, 90, 240) / 100, (v: number): number => clampRange(v, 0.5, 2.2)];
  const root: MannequinVec3 = { x: Number.isFinite(rig.rootOffset.x) ? rig.rootOffset.x : 0, y: Number.isFinite(rig.rootOffset.y) ? rig.rootOffset.y : 0, z: Number.isFinite(rig.rootOffset.z) ? rig.rootOffset.z : 0 };
  const rSpine = mat3Euler(rig.joints.spine);
  const spine = add3(root, mat3Vec(rSpine, { x: 0, y: 0.21 * h * sc(p.torsoLength), z: 0 }));
  const neck = add3(spine, mat3Vec(rSpine, { x: 0, y: (0.09 * sc(p.torsoLength) + 0.045 * sc(p.neckLength)) * h, z: 0 }));
  const head = add3(neck, mat3Vec(mat3Mul(mat3Mul(rSpine, mat3Euler(rig.joints.neck)), mat3Euler(rig.joints.head)), { x: 0, y: 0.068 * h * sc(p.headScale), z: 0 }));
  const arm = (s: 1 | -1, cId: MannequinJointId, sId: MannequinJointId, eId: MannequinJointId) => {
    const rC = mat3Mul(rSpine, mat3Euler(rig.joints[cId]));
    const rS = mat3Mul(rC, mat3Euler(rig.joints[sId]));
    const clav = add3(spine, mat3Vec(rSpine, { x: s * 0.052 * h * sc(p.shoulderWidth), y: 0.055 * h * sc(p.torsoLength), z: 0 }));
    const sh = add3(clav, mat3Vec(rC, { x: s * 0.068 * h * sc(p.shoulderWidth), y: -0.01 * h, z: 0 }));
    const el = add3(sh, mat3Vec(rS, { x: 0, y: -0.165 * h * sc(p.upperArmLength), z: 0 }));
    return { clav, sh, el, wr: add3(el, mat3Vec(mat3Mul(rS, mat3Euler(rig.joints[eId])), { x: 0, y: -0.155 * h * sc(p.lowerArmLength), z: 0 })) };
  };
  const leg = (s: 1 | -1, hId: MannequinJointId, kId: MannequinJointId, aId: MannequinJointId, tId: MannequinJointId) => {
    const [rH, rK] = [mat3Euler(rig.joints[hId]), mat3Mul(mat3Euler(rig.joints[hId]), mat3Euler(rig.joints[kId]))];
    const rA = mat3Mul(rK, mat3Euler(rig.joints[aId]));
    const hip = add3(root, { x: s * 0.056 * h * sc(p.pelvicWidth), y: -0.02 * h, z: 0 });
    const knee = add3(hip, mat3Vec(rH, { x: 0, y: -0.235 * h * sc(p.thighLength), z: 0 }));
    const ank = add3(knee, mat3Vec(rK, { x: 0, y: -0.225 * h * sc(p.calfLength), z: 0 }));
    const ball = add3(ank, mat3Vec(rA, { x: 0, y: -0.04 * h, z: 0.055 * h * sc(p.footLength) }));
    return { hip, knee, ank, toe: add3(ball, mat3Vec(mat3Mul(rA, mat3Euler(rig.joints[tId])), { x: 0, y: 0, z: 0.035 * h * sc(p.footLength) })) };
  };
  const [lA, rA, lL, rL] = [arm(1, "clavicleL", "shoulderL", "elbowL"), arm(-1, "clavicleR", "shoulderR", "elbowR"), leg(1, "hipL", "kneeL", "ankleL", "toeL"), leg(-1, "hipR", "kneeR", "ankleR", "toeR")];
  const cl = (v: MannequinVec3): MannequinVec3 => ({ x: cleanZero(v.x), y: cleanZero(v.y), z: cleanZero(v.z) });
  return {
    spine: cl(spine), neck: cl(neck), head: cl(head), clavicleL: cl(lA.clav), clavicleR: cl(rA.clav), shoulderL: cl(lA.sh), shoulderR: cl(rA.sh),
    elbowL: cl(lA.el), elbowR: cl(rA.el), wristL: cl(lA.wr), wristR: cl(rA.wr), hipL: cl(lL.hip), hipR: cl(rL.hip),
    kneeL: cl(lL.knee), kneeR: cl(rL.knee), ankleL: cl(lL.ank), ankleR: cl(rL.ank), toeL: cl(lL.toe), toeR: cl(rL.toe),
  };
}

export function snapMannequinRigToGround(rig: MannequinRigState): MannequinRigState {
  const joints = computeMannequinWorldJoints(rig);
  const minY = Math.min(...MANNEQUIN_JOINT_IDS.map((id) => joints[id].y));
  const baseY = Number.isFinite(rig.rootOffset.y) ? rig.rootOffset.y : 0;
  return { ...rig, rootOffset: { x: cleanZero(rig.rootOffset.x), y: Number.isFinite(minY) ? cleanZero(baseY - minY) : 0, z: cleanZero(rig.rootOffset.z) }, groundY: 0 };
}

export function transferTemplatePosePreservingAppearance(targetRig: MannequinRigState, templateRig: MannequinRigState): MannequinRigState {
  const next: MannequinRigState = {
    ...cloneRig(targetRig), joints: cloneJoints(templateRig.joints),
    hands: { left: { ...templateRig.hands.left }, right: { ...templateRig.hands.right } },
    expressionId: templateRig.expressionId, rootOffset: { ...templateRig.rootOffset },
  };
  const world = computeMannequinWorldJoints(next);
  const minY = Math.min(...MANNEQUIN_JOINT_IDS.map((id) => world[id].y));
  return { ...next, groundY: Number.isFinite(minY) ? cleanZero(minY) : 0 };
}

function evalLightIrradiance(worldPos: MannequinVec3, normal: MannequinVec3, light: MannequinLightState): number {
  const [intensity, shadowFloor] = [clampRange(light.intensity, 0, 3), clamp01(1 - clamp01(light.shadowIntensity) * 0.82)];
  if (light.type === "ambient") return clamp01((0.42 + 0.28 * clamp01(normal.y * 0.5 + 0.5)) * intensity * (0.55 + 0.45 * shadowFloor));
  if (light.type === "directional") return clamp01((shadowFloor * 0.34 + Math.max(0, dot3(normal, norm3(light.direction ?? { x: 0.46, y: 0.72, z: 0.52 }))) * 0.82) * intensity);
  const lPos = light.position ?? { x: 0.85, y: 2.15, z: 1.75 };
  const fromL = sub3(worldPos, lPos);
  const dist = Math.max(0.05, Math.hypot(fromL.x, fromL.y, fromL.z));
  const toFrag = { x: fromL.x / dist, y: fromL.y / dist, z: fromL.z / dist };
  const halfRad = clampRange(light.coneAngleDeg, 6, 170) * 0.5 * DEG2RAD;
  const outerCos = Math.cos(halfRad);
  const cone = clamp01((dot3(toFrag, norm3(sub3(light.direction ? add3(lPos, light.direction) : { x: 0, y: 0.96, z: 0 }, lPos))) - outerCos) / Math.max(1e-4, Math.cos(halfRad * (1 - clamp01(light.penumbra))) - outerCos));
  return clamp01((shadowFloor * 0.24 + Math.max(0, dot3(normal, { x: -toFrag.x, y: -toFrag.y, z: -toFrag.z })) * cone * clamp01(1 - (dist / Math.max(0.5, light.distance)) * 0.55) * 0.96) * intensity);
}

export function renderMannequinCutCameraPreview(rig: MannequinRigState, camera: MannequinCameraState, light: MannequinLightState, width: number, height: number): MannequinCameraPreviewResult {
  assertCutDimensions(width, height);
  const world = computeMannequinWorldJoints(rig);
  const tPt: MannequinVec3 = {
    x: Number.isFinite(camera.targetPoint.x) ? camera.targetPoint.x : 0,
    y: Number.isFinite(camera.targetPoint.y) ? camera.targetPoint.y : 0.94,
    z: Number.isFinite(camera.targetPoint.z) ? camera.targetPoint.z : 0,
  };
  const [yaw, pitch, roll, dolly] = [clampRange(camera.yawDeg, -360, 360) * DEG2RAD, clampRange(camera.pitchDeg, -82, 82) * DEG2RAD, clampRange(camera.rollDeg, -180, 180) * DEG2RAD, clampRange(camera.dolly, 0.45, 25)];
  const camPos: MannequinVec3 = { x: tPt.x + dolly * Math.cos(pitch) * Math.sin(yaw), y: tPt.y + dolly * Math.sin(pitch), z: tPt.z + dolly * Math.cos(pitch) * Math.cos(yaw) };
  const forward = norm3(sub3(tPt, camPos));
  const right0 = norm3(cross3(forward, Math.abs(forward.y) > 0.98 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 }));
  const [up0, cr, sr] = [cross3(right0, forward), Math.cos(roll), Math.sin(roll)];
  const right: MannequinVec3 = { x: right0.x * cr + up0.x * sr, y: right0.y * cr + up0.y * sr, z: right0.z * cr + up0.z * sr };
  const up: MannequinVec3 = { x: up0.x * cr - right0.x * sr, y: up0.y * cr - right0.y * sr, z: up0.z * cr - right0.z * sr };
  const focal = (height * 0.5) / Math.tan(resolveMannequinCameraFovDeg(camera) * 0.5 * DEG2RAD);
  const project = (pt: MannequinVec3) => { const rel = sub3(pt, camPos); const cz = dot3(rel, forward); const sz = Math.max(0.08, cz); return { x: width * 0.5 + (dot3(rel, right) / sz) * focal, y: height * 0.5 - (dot3(rel, up) / sz) * focal, z: cz }; };
  const jointScreenPoints = {} as Record<MannequinJointId, { readonly x: number; readonly y: number }>;
  for (const id of MANNEQUIN_JOINT_IDS) { const pr = project(world[id]); jointScreenPoints[id] = { x: Number(pr.x.toFixed(2)), y: Number(pr.y.toFixed(2)) }; }

  const [rgba, silhouetteMask, shadingMap, materialMap, zBuf] = [createCutRgbaBuffer(width, height), new Uint8Array(width * height), new Float32Array(width * height), new Uint8Array(width * height), new Float32Array(width * height).fill(Infinity)];
  const cp = (v: number): number => clampRange(v, 0.5, 2.2);
  const [p, h, lRgb, matColors] = [rig.proportions, clampRange(rig.proportions.heightCm, 90, 240) / 100, parseHexRgb(light.colorHex, { r: 255, g: 247, b: 236 }), buildMatPalette(rig.palette, rig.hair.hairMainHex)];
  const pelvis: MannequinVec3 = { x: (world.hipL.x + world.hipR.x) * 0.5, y: (world.hipL.y + world.hipR.y) * 0.5, z: (world.hipL.z + world.hipR.z) * 0.5 };
  const [headR, backLen, sideLen] = [0.064 * h * cp(p.headScale), rig.hair.hairBack.includes("long") ? 0.24 * h : rig.hair.hairBack.includes("bob") ? 0.12 * h : 0.05 * h, rig.hair.hairSide.includes("hime") || rig.hair.hairSide.includes("wavy") ? 0.13 * h : 0.07 * h];
  const capsules: [MannequinVec3, MannequinVec3, number, number, number][] = [
    [pelvis, world.spine, 0.072 * h * cp(p.pelvicWidth) * cp(p.hipScale), 0.082 * h * cp(p.torsoWidth) * cp(p.chestScale), 3], [world.clavicleL, world.clavicleR, 0.045 * h * cp(p.torsoWidth), 0.045 * h * cp(p.torsoWidth), 3],
    [world.spine, world.neck, 0.032 * h * cp(p.neckWidth), 0.028 * h * cp(p.neckWidth), 1], [world.head, add3(world.head, { x: 0, y: 0.012 * h, z: 0 }), headR, headR * 0.96, 1],
    [add3(world.head, { x: 0, y: headR * 0.65, z: headR * 0.25 }), add3(world.head, { x: 0, y: headR * 0.42, z: headR * 0.52 }), headR * 0.84, headR * 0.72, 2],
    [add3(world.head, { x: 0, y: headR * 0.45, z: -headR * 0.35 }), add3(world.head, { x: 0, y: -backLen, z: -headR * 0.48 }), headR * 0.92, headR * 0.86, 2],
  ];
  for (const s of [1, -1] as const) {
    const [sh, el, wr, hi, kn, an, to, hand] = s === 1
      ? [world.shoulderL, world.elbowL, world.wristL, world.hipL, world.kneeL, world.ankleL, world.toeL, rig.hands.left]
      : [world.shoulderR, world.elbowR, world.wristR, world.hipR, world.kneeR, world.ankleR, world.toeR, rig.hands.right];
    const avg = (hand.thumb + hand.index + hand.middle + hand.ring + hand.pinky) / 5;
    const [hLen, hRad, d] = [(0.048 - avg * 0.018) * h * cp(p.handScale), (0.024 + avg * 0.012) * h * cp(p.handScale) * (0.75 + 0.25 * cp(p.fingerWidth)), norm3(mat3Vec(mat3Euler(rig.joints[s === 1 ? "wristL" : "wristR"]), sub3(wr, el)))];
    capsules.push(
      [add3(world.head, { x: s * headR * 0.84, y: headR * 0.1, z: 0.01 }), add3(world.head, { x: s * headR * 0.86, y: -sideLen, z: 0.01 }), headR * 0.28, headR * 0.22, 2],
      [sh, el, 0.036 * h * cp(p.upperArmWidth), 0.03 * h * cp(p.upperArmWidth), 3], [el, wr, 0.029 * h * cp(p.lowerArmWidth), 0.022 * h * cp(p.lowerArmWidth), 3],
      [wr, { x: wr.x + d.x * hLen, y: wr.y + d.y * hLen, z: wr.z + d.z * hLen }, hRad, hRad * 0.88, 1],
      [hi, kn, 0.052 * h * cp(p.thighWidth) * cp(p.hipScale), 0.038 * h * cp(p.thighWidth), 4], [kn, an, 0.037 * h * cp(p.calfWidth), 0.026 * h * cp(p.calfWidth), 4],
      [an, to, 0.028 * h, 0.024 * h * (0.85 + 0.15 * cp(p.footLength)), 5],
    );
  }
  for (const [a, b, rA, rB, matId] of capsules) {
    const [pa, pb] = [project(a), project(b)];
    if (pa.z + rA <= 0.01 && pb.z + rB <= 0.01) continue;
    const [za, zb] = [Math.max(0.08, pa.z), Math.max(0.08, pb.z)];
    const [prA, prB] = [Math.max(1.2, (rA / za) * focal), Math.max(1.2, (rB / zb) * focal)];
    const pad = Math.max(prA, prB) + 1;
    const [x0, x1, y0, y1] = [Math.max(0, Math.floor(Math.min(pa.x, pb.x) - pad)), Math.min(width - 1, Math.ceil(Math.max(pa.x, pb.x) + pad)), Math.max(0, Math.floor(Math.min(pa.y, pb.y) - pad)), Math.min(height - 1, Math.ceil(Math.max(pa.y, pb.y) + pad))];
    const [sdx, sdy, baseRgb] = [pb.x - pa.x, pb.y - pa.y, matColors[matId] ?? FALLBACK_RGB];
    const lenSq = sdx * sdx + sdy * sdy;
    for (let py = y0; py <= y1; py += 1) for (let px = x0; px <= x1; px += 1) {
      const t = lenSq > 1e-6 ? clamp01(((px - pa.x) * sdx + (py - pa.y) * sdy) / lenSq) : 0;
      const rPx = prA + (prB - prA) * t;
      const [dx, dy] = [(px - (pa.x + sdx * t)) / rPx, (py - (pa.y + sdy * t)) / rPx];
      const d2 = dx * dx + dy * dy;
      if (d2 > 1) continue;
      const nz = Math.sqrt(Math.max(0, 1 - d2));
      const z = za + (zb - za) * t - (rA + (rB - rA) * t) * nz;
      const idx = py * width + px;
      if (z >= (zBuf[idx] ?? Infinity)) continue;
      zBuf[idx] = z;
      const nW = norm3({ x: right.x * dx - up.x * dy - forward.x * nz, y: right.y * dx - up.y * dy - forward.y * nz, z: right.z * dx - up.z * dy - forward.z * nz });
      const shade = evalLightIrradiance({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }, nW, light);
      const lit = 0.26 + 0.74 * shade;
      silhouetteMask[idx] = 1; shadingMap[idx] = shade; materialMap[idx] = matId;
      setPx(rgba.data, idx * 4, Math.round(Math.min(255, baseRgb.r * lit * (0.76 + (0.24 * lRgb.r) / 255))), Math.round(Math.min(255, baseRgb.g * lit * (0.76 + (0.24 * lRgb.g) / 255))), Math.round(Math.min(255, baseRgb.b * lit * (0.76 + (0.24 * lRgb.b) / 255))), 255);
    }
  }
  let [minX, minY, maxX, maxY] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if ((silhouetteMask[y * width + x] ?? 0) > 0) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const projectedBounds: MannequinProjectedBounds = maxX >= minX ? { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 } : { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  return { width, height, rgba, silhouetteMask, shadingMap, materialMap, jointScreenPoints, projectedBounds };
}

export function syncWorkCameraAndCutComposition(workCamera: MannequinCameraState, cutCamera: MannequinCameraState, direction: "work-to-cut" | "cut-to-work"): { readonly workCamera: MannequinCameraState; readonly cutCamera: MannequinCameraState; readonly syncedDirection: "work-to-cut" | "cut-to-work" } {
  const src = direction === "work-to-cut" ? workCamera : cutCamera;
  return { workCamera: cloneCam(src), cutCamera: cloneCam(src), syncedDirection: direction };
}

export function paste3dCompositionAcrossCuts(composition: MannequinCutComposition, targetFrameIds: readonly string[], options?: { readonly alternateReverse180?: boolean }): readonly PastedCutCompositionItem[] {
  const [baseYaw, reverseYaw, lineOfActionDeg] = [normalizeYawDeg(composition.camera.yawDeg), normalizeYawDeg(composition.camera.yawDeg + 180), normalizeYawDeg(composition.lineOfActionDeg ?? composition.camera.yawDeg)];
  return targetFrameIds.map((frameId, cutIndex) => {
    const isReverseShot = Boolean(options?.alternateReverse180) && cutIndex % 2 === 1;
    return {
      frameId, cutIndex, isReverseShot, lineOfActionDeg,
      composition: { rig: cloneRig(composition.rig), camera: { ...cloneCam(composition.camera), yawDeg: isReverseShot ? reverseYaw : baseYaw }, light: cloneLight(composition.light), lineOfActionDeg },
    };
  });
}

export function convertMannequinPreviewToWebtoonLayers(preview: MannequinCameraPreviewResult, sliders: MannequinTo2dSliders, palette: Partial<CutCharacterPalette> = {}): MannequinTo2dResult {
  assertCutRgbaBuffer(preview.rgba);
  const { width, height, silhouetteMask, shadingMap, materialMap, rgba } = preview;
  const [ls, ps, sw, vs, fc] = [normSlider(sliders.lineStrength, 0.7), normSlider(sliders.poseStrength, 0.75), normSlider(sliders.styleWeight, 0.65), normSlider(sliders.variationStrength, 0.25), normSlider(sliders.faceClarity, 0.75)];
  const pal = resolveCharacterPalette(palette);
  const [ink, palMap] = [parseHexRgb(pal.inkColor, { r: 30, g: 28, b: 36 }), buildMatPalette(pal)];
  const [lineBuf, baseBuf, shadowBuf, hiBuf] = [createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height)];
  const [edgeThresh, shadowCut, hiCut] = [Math.max(0.06, 0.28 - ls * 0.2), clampRange(0.46 + (sw - 0.5) * 0.2, 0.25, 0.7), clampRange(0.76 - (sw - 0.5) * 0.14, 0.58, 0.92)];
  const headPt = preview.jointScreenPoints.head;
  const headPxR = Math.max(4, Math.hypot(headPt.x - preview.jointScreenPoints.neck.x, headPt.y - preview.jointScreenPoints.neck.y) * 0.9);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const [idx, xr, yb] = [y * width + x, Math.min(width - 1, x + 1), Math.min(height - 1, y + 1)];
    const [o, inside, mat, shade] = [idx * 4, (silhouetteMask[idx] ?? 0) > 0, materialMap[idx] ?? 0, shadingMap[idx] ?? 0];
    const silEdge = inside !== ((silhouetteMask[y * width + xr] ?? 0) > 0) || inside !== ((silhouetteMask[yb * width + x] ?? 0) > 0);
    const matEdge = inside && (mat !== (materialMap[y * width + xr] ?? 0) || mat !== (materialMap[yb * width + x] ?? 0));
    const grad = inside ? Math.hypot(shade - (shadingMap[y * width + xr] ?? shade), shade - (shadingMap[yb * width + x] ?? shade)) * (0.4 + ps * 0.6) : 0;
    const jitter = (((x * 7 + y * 13) & 15) / 15 - 0.5) * vs * 0.14;
    if (ls > 0.02 && (silEdge || matEdge || grad + jitter >= edgeThresh)) setPx(lineBuf.data, o, ink.r, ink.g, ink.b, Math.round(clamp01(0.55 + ls * 0.45) * 255));
    else if (!sliders.paperlessTransparentLineart) setPx(lineBuf.data, o, 255, 255, 255, 255);
    if (!inside) continue;
    const base = sliders.preservePreGenColor ? { r: Math.round((rgba.data[o] ?? 0) / 32) * 32, g: Math.round((rgba.data[o + 1] ?? 0) / 32) * 32, b: Math.round((rgba.data[o + 2] ?? 0) / 32) * 32 } : (palMap[mat] ?? FALLBACK_RGB);
    setPx(baseBuf.data, o, base.r, base.g, base.b, 255);
    const adjShade = clamp01(shade + jitter);
    if (adjShade < shadowCut) {
      const faceLift = mat === 1 && Math.hypot(x - headPt.x, y - headPt.y) <= headPxR * 1.15 ? 1 - fc * 0.55 : 1;
      setPx(shadowBuf.data, o, 148, 156, 192, Math.round(clamp01((0.36 + clamp01((shadowCut - adjShade) / Math.max(0.05, shadowCut)) * (0.3 + sw * 0.25)) * faceLift) * 255));
    } else if (adjShade >= hiCut) {
      setPx(hiBuf.data, o, 255, 248, 236, Math.round(clamp01(0.32 + clamp01((adjShade - hiCut) / Math.max(0.05, 1 - hiCut)) * (0.35 + sw * 0.25)) * 255));
    }
  }
  if (fc > 0.25) {
    const [eyeY, eyeDx, eyeA] = [Math.round(headPt.y - headPxR * 0.08), Math.max(2, Math.round(headPxR * 0.34)), Math.round(clamp01(0.45 + fc * 0.55) * 255)];
    for (const sx of [Math.round(headPt.x - eyeDx), Math.round(headPt.x + eyeDx)]) for (let dx = -1; dx <= 1; dx += 1) {
      const px = sx + dx;
      if (px >= 0 && px < width && eyeY >= 0 && eyeY < height && (silhouetteMask[eyeY * width + px] ?? 0) > 0) setPx(lineBuf.data, (eyeY * width + px) * 4, ink.r, ink.g, ink.b, eyeA);
    }
  }
  const lineartLayer = makeLayer("mannequin-2d-lineart", "3D 변환 선화", "lineart", CUT_PSD_FOLDERS.characterColor, lineBuf);
  const baseColorLayer = makeLayer("mannequin-2d-base-color", "3D 변환 밑색", "base-color", CUT_PSD_FOLDERS.characterColor, baseBuf);
  const celShadowLayer = makeLayer("mannequin-2d-cel-shadow", "3D 변환 셀 명암", "cel-shadow", CUT_PSD_FOLDERS.characterColor, shadowBuf, "multiply", 0.88, true);
  const highlightLayer = makeLayer("mannequin-2d-highlight", "3D 변환 하이라이트", "highlight", CUT_PSD_FOLDERS.characterColor, hiBuf, "screen", 0.82, true);
  return { lineartLayer, baseColorLayer, celShadowLayer, highlightLayer, layers: [baseColorLayer, celShadowLayer, highlightLayer, lineartLayer] };
}

function parseOklchCssRgb(css: string): CutRgb {
  const m = /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/iu.exec(css);
  if (!m) return { r: 160, g: 170, b: 185 };
  const [r, g, b] = oklchToSrgbRgba({ l: Number(m[1]), c: Number(m[2]), h: Number(m[3]) });
  return { r, g, b };
}

function drawClippedStroke(buf: CutRgbaBuffer, clip: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }, ax: number, ay: number, bx: number, by: number, radius: number, color: CutRgb): void {
  const [r, dx, dy] = [Math.max(0.75, radius), bx - ax, by - ay];
  const [sx, ex, sy, ey, lenSq] = [Math.max(clip.x0, Math.floor(Math.min(ax, bx) - r - 1)), Math.min(clip.x1 - 1, Math.ceil(Math.max(ax, bx) + r + 1)), Math.max(clip.y0, Math.floor(Math.min(ay, by) - r - 1)), Math.min(clip.y1 - 1, Math.ceil(Math.max(ay, by) + r + 1)), dx * dx + dy * dy];
  for (let y = sy; y <= ey; y += 1) for (let x = sx; x <= ex; x += 1) {
    const t = lenSq > 1e-6 ? clamp01(((x - ax) * dx + (y - ay) * dy) / lenSq) : 0;
    const dist = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
    if (dist > r + 0.5) continue;
    const [a, o] = [Math.round(clamp01(1 - Math.max(0, dist - r + 0.35)) * 255), (y * buf.width + x) * 4];
    if (a > (buf.data[o + 3] ?? 0)) setPx(buf.data, o, color.r, color.g, color.b, a);
  }
}

export function generateRegionBoundCutLayer(input: RegionBoundCutLayerInput): CutProductionLayer {
  assertCutDimensions(input.width, input.height);
  const [buf, norm, isBg] = [createCutRgbaBuffer(input.width, input.height), normalizeCutRegion(input.region), input.mode === "background-fill"];
  const layer = makeLayer(isBg ? "region-bound-background-fill" : "region-bound-character-lineart", input.labelKo?.trim() || (isBg ? "영역 지정 배경 채움" : "영역 지정 캐릭터 선화"), isBg ? "background" : "lineart", isBg ? CUT_PSD_FOLDERS.backgroundCrowd : CUT_PSD_FOLDERS.characterColor, buf);
  if (norm.x1 <= norm.x0 || norm.y1 <= norm.y0) return layer;
  const clip = { x0: Math.max(0, Math.min(input.width - 1, Math.floor(norm.x0 * input.width))), y0: Math.max(0, Math.min(input.height - 1, Math.floor(norm.y0 * input.height))), x1: Math.min(input.width, Math.max(1, Math.ceil(norm.x1 * input.width))), y1: Math.min(input.height, Math.max(1, Math.ceil(norm.y1 * input.height))) };
  const [rw, rh] = [clip.x1 - clip.x0, clip.y1 - clip.y0];
  if (rw <= 0 || rh <= 0) return layer;
  if (isBg) {
    const theme = input.backgroundTheme ?? "seoul-street";
    const sp = buildOklchScenePalette(theme, getThemeSpec(theme).defaultTimeOfDay);
    const [skyTop, skyHor, archMid, groundNear, ink, horizonY] = [parseOklchCssRgb(sp.skyTop), parseOklchCssRgb(sp.skyHorizon), parseOklchCssRgb(sp.architectureMid), parseOklchCssRgb(sp.groundNear), parseOklchCssRgb(sp.inkLine), clip.y0 + Math.round(rh * 0.56)];
    for (let y = clip.y0; y < clip.y1; y += 1) {
      const [cA, cB, t] = y >= horizonY ? [archMid, groundNear, clamp01((y - horizonY) / Math.max(1, clip.y1 - horizonY))] : [skyTop, skyHor, clamp01((y - clip.y0) / Math.max(1, horizonY - clip.y0))];
      const [r, g, b] = [Math.round(cA.r + (cB.r - cA.r) * t), Math.round(cA.g + (cB.g - cA.g) * t), Math.round(cA.b + (cB.b - cA.b) * t)];
      for (let x = clip.x0; x < clip.x1; x += 1) setPx(buf.data, (y * input.width + x) * 4, r, g, b, 255);
    }
    const vpX = clip.x0 + rw * 0.5;
    drawClippedStroke(buf, clip, clip.x0, horizonY, clip.x1 - 1, horizonY, 0.9, ink);
    drawClippedStroke(buf, clip, vpX, horizonY, clip.x0, clip.y1 - 1, 0.85, ink);
    drawClippedStroke(buf, clip, vpX, horizonY, clip.x1 - 1, clip.y1 - 1, 0.85, ink);
    return layer;
  }
  const pals = input.characterPalettes && input.characterPalettes.length > 0 ? input.characterPalettes.slice(0, 3) : [DEFAULT_CUT_CHARACTER_PALETTE];
  pals.forEach((pal, idx) => {
    const [ink, cx, headR] = [parseHexRgb(pal.inkColor ?? DEFAULT_CUT_INK_HEX), clip.x0 + ((idx + 0.5) / pals.length) * rw, Math.max(4, Math.min(rw / (pals.length * 3.4), rh * 0.14))];
    const [headY, shY, waistY, shHalf] = [clip.y0 + rh * 0.24, clip.y0 + rh * 0.24 + headR * 1.65, clip.y0 + rh * 0.72, headR * 1.85];
    for (let s = 0; s < 16; s += 1) drawClippedStroke(buf, clip, cx + Math.cos((s / 16) * Math.PI * 2) * headR, headY + Math.sin((s / 16) * Math.PI * 2) * headR * 1.1, cx + Math.cos(((s + 1) / 16) * Math.PI * 2) * headR, headY + Math.sin(((s + 1) / 16) * Math.PI * 2) * headR * 1.1, 1.1, ink);
    drawClippedStroke(buf, clip, cx - shHalf, shY, cx + shHalf, shY, 1.15, ink);
    drawClippedStroke(buf, clip, cx - shHalf, shY, cx - shHalf * 0.72, waistY, 1.1, ink);
    drawClippedStroke(buf, clip, cx + shHalf, shY, cx + shHalf * 0.72, waistY, 1.1, ink);
  });
  return layer;
}

export function refineLiveSketchToCleanLineart(sketchRgba: CutRgbaBuffer, options?: { readonly smoothingPct?: number; readonly inkHex?: string }): RefinedLiveSketchResult {
  assertCutRgbaBuffer(sketchRgba);
  const { width, height, data } = sketchRgba;
  const [smoothingPct, ink, total] = [clampRange(options?.smoothingPct ?? 35, 0, 100), parseHexRgb(options?.inkHex ?? DEFAULT_CUT_INK_HEX, { r: 30, g: 28, b: 36 }), width * height];
  let [field, removedPaperPixelCount] = [new Float32Array(total), 0];
  for (let p = 0, o = 0; p < total; p += 1, o += 4) {
    const [r, g, b, a] = [data[o] ?? 0, data[o + 1] ?? 0, data[o + 2] ?? 0, data[o + 3] ?? 0];
    if (a <= 8) continue;
    const [lum, chroma] = [0.299 * r + 0.587 * g + 0.114 * b, Math.max(r, g, b) - Math.min(r, g, b)];
    if (lum >= 232 && chroma <= 26) { removedPaperPixelCount += 1; continue; }
    field[p] = clamp01(Math.max(clamp01((240 - lum) / 210), (chroma / 255) * 0.45) * (a / 255));
  }
  const blend = smoothingPct / 100;
  for (let pass = 0; pass < (blend <= 0 ? 0 : Math.max(1, Math.round(blend * 3))); pass += 1) {
    const next = new Float32Array(total);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const center = field[y * width + x] ?? 0;
      let [sum, weight] = [center * 4, 4];
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
        const [xx, yy] = [x + dx, y + dy];
        if ((dx === 0 && dy === 0) || xx < 0 || xx >= width || yy < 0 || yy >= height) continue;
        const w = dx === 0 || dy === 0 ? 2 : 1;
        sum += (field[yy * width + xx] ?? 0) * w; weight += w;
      }
      next[y * width + x] = center * (1 - blend * 0.65) + (sum / weight) * (blend * 0.65);
    }
    field = next;
  }
  const [out, inkPixelCount] = [createCutRgbaBuffer(width, height), { n: 0 }];
  for (let p = 0, o = 0; p < total; p += 1, o += 4) {
    const v = field[p] ?? 0;
    if (v < 0.16) continue;
    setPx(out.data, o, ink.r, ink.g, ink.b, Math.round(clamp01((v - 0.14) / 0.58) * 255));
    inkPixelCount.n += 1;
  }
  return { layer: makeLayer("live-sketch-clean-lineart", "라이브 스케치 클린 선화", "lineart", CUT_PSD_FOLDERS.characterColor, out), smoothingPct, removedPaperPixelCount, inkPixelCount: inkPixelCount.n };
}
