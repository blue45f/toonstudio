/**
 * Character Shaper — texture-preserving iris tint.
 *
 * `applyVrmCustomColors` has no eye part, so the Shaper tints iris materials itself with the same
 * HSL technique the baked-costume recolor uses (`tintColor`): hue and saturation follow the
 * target, lightness keeps the texture's own shading. Eyelash / eyeline / brow / highlight /
 * white-of-eye materials and MToon outline passes are never touched, and the original colour
 * factors are stored once in `userData` so `null` restores them exactly.
 */

import { isStudioAuthoredAttachment, isStudioVrmAttachmentMaterial } from "../../vrm/studio-vrm-authored-attachment";
import { tintColor } from "../../vrm/studio-vrm-costume";

import type * as THREE from "three";

/** 홍채 틴트가 읽는 범위. 라이브 VRM 과 얼굴 카드 썸네일의 머리 복제본(G11)이 같은 함수를 쓴다. */
type IrisTintTarget = { readonly scene: THREE.Object3D };

const IRIS_INCLUDE = /iris|hitomi|pupil|eye/iu;
const IRIS_EXCLUDE = /eyelash|eyeline|eyebrow|brow|lash|highlight|white|sclera|extra/iu;
const HEX_COLOR = /^#[0-9a-f]{6}$/iu;

const ORIGINAL_COLOR_KEY = "__characterIrisOriginalColor";
const ORIGINAL_SHADE_KEY = "__characterIrisOriginalShade";
const APPLIED_KEY = "__characterIrisTintApplied";

/** Same default strength as the costume recolor — strong hue, texture shading preserved. */
const TINT_STRENGTH = 0.85;

type TintableMaterial = THREE.Material & {
  color?: THREE.Color;
  shadeColorFactor?: THREE.Color;
  isOutline?: boolean;
  userData: Record<string, unknown>;
};

/** `true` = iris material, `false` = explicitly protected, `null` = the name carries no signal. */
function irisSignal(name: string | null | undefined): boolean | null {
  if (!name) return null;
  if (IRIS_EXCLUDE.test(name)) return false;
  if (IRIS_INCLUDE.test(name)) return true;
  return null;
}

function isTintable(material: TintableMaterial | null | undefined): material is TintableMaterial {
  if (!material || !material.color || typeof material.color.getHexString !== "function") return false;
  if (material.isOutline === true || isStudioVrmAttachmentMaterial(material)) return false;
  if (material.userData?.__vrmMannequinActive === true) return false;
  return true;
}

function collectIrisMaterials(vrm: IrisTintTarget): TintableMaterial[] {
  const found: TintableMaterial[] = [];
  const seen = new Set<TintableMaterial>();
  vrm.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || isStudioAuthoredAttachment(mesh)) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const raw of materials) {
      const material = raw as TintableMaterial | null | undefined;
      if (!isTintable(material) || seen.has(material)) continue;
      const decision = irisSignal(material.name) ?? irisSignal(mesh.name) ?? false;
      if (!decision) continue;
      seen.add(material);
      found.push(material);
    }
  });
  return found;
}

function normalizeHex(value: string | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  return HEX_COLOR.test(trimmed) ? trimmed : null;
}

function rememberOriginal(material: TintableMaterial, key: string, color: THREE.Color): string {
  const stored = material.userData[key];
  if (typeof stored === "string" && HEX_COLOR.test(stored)) return stored;
  const original = `#${color.getHexString()}`;
  material.userData[key] = original;
  return original;
}

function tintFactor(factor: THREE.Color, target: string, original = `#${factor.getHexString()}`) {
  factor.set(tintColor(original, target, TINT_STRENGTH));
}

/** 컷에서만 쓸 색은 작업실의 원본색 캐시에 남기지 않는다. 해제 시 처음 바꾼 재질만 정밀도 손실 없이 복원한다. */
export function bindCharacterCutIrisTint(vrm: IrisTintTarget, color: string) {
  const target = normalizeHex(color);
  const owned = new Map<TintableMaterial, { lit: THREE.Color; shade?: THREE.Color }>();
  const release = () => {
    for (const [material, original] of owned) {
      material.color?.copy(original.lit);
      if (original.shade) material.shadeColorFactor?.copy(original.shade);
      material.needsUpdate = true;
    }
    owned.clear();
  };
  if (!target) return release;
  try {
    for (const material of collectIrisMaterials(vrm)) {
      const { color: lit, shadeColorFactor: shade } = material;
      if (!lit) continue;
      owned.set(material, { lit: lit.clone(), ...(shade ? { shade: shade.clone() } : {}) });
      tintFactor(lit, target);
      if (shade) tintFactor(shade, target);
      material.needsUpdate = true;
    }
    return release;
  } catch (error) {
    release();
    throw error;
  }
}

/** Whether the model exposes at least one iris material the tint can reach. */
export function canTintCharacterIris(vrm: IrisTintTarget | null): boolean {
  if (!vrm || !vrm.scene || typeof vrm.scene.traverse !== "function") return false;
  return collectIrisMaterials(vrm).length > 0;
}

/**
 * Tints every iris material (or restores the original factors when `color` is `null` or not a
 * `#rrggbb` string). Returns the number of materials touched. Idempotent: repeated calls always
 * tint from the stored original, never from a previously tinted value.
 */
export function applyCharacterIrisTint(vrm: IrisTintTarget, color: string | null): number {
  const target = normalizeHex(color);
  let touched = 0;
  for (const material of collectIrisMaterials(vrm)) {
    const lit = material.color;
    if (!lit) continue;
    const originalLit = rememberOriginal(material, ORIGINAL_COLOR_KEY, lit);
    const shade = material.shadeColorFactor && typeof material.shadeColorFactor.getHexString === "function"
      ? material.shadeColorFactor
      : null;
    const originalShade = shade ? rememberOriginal(material, ORIGINAL_SHADE_KEY, shade) : null;

    if (target) {
      tintFactor(lit, target, originalLit);
      if (shade && originalShade) tintFactor(shade, target, originalShade);
      material.userData[APPLIED_KEY] = true;
      material.needsUpdate = true;
      touched += 1;
      continue;
    }

    if (material.userData[APPLIED_KEY] === true) {
      lit.set(originalLit);
      if (shade && originalShade) shade.set(originalShade);
      material.userData[APPLIED_KEY] = false;
      material.needsUpdate = true;
      touched += 1;
    }
  }
  return touched;
}
