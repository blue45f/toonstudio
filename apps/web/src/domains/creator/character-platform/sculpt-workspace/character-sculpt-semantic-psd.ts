/**
 * Character Shaper — semantic render passes and the layered PSD they assemble into.
 *
 * SHAPER's "layer-separated PSD" is the one output a webtoon studio actually finishes work with:
 * flat colours per body part, a shadow layer to multiply, a highlight layer to screen, and the ink
 * on top. This module produces that from the live VRM scene without a second renderer:
 *
 *  - **beauty** — the viewport as it is, cleared transparent.
 *  - **flat** — the same frame with MToon shading neutralised (`shadeColorFactor` := base colour,
 *    `shadingShiftFactor`/`shadingToonyFactor` := 1) and every line draw hidden: the toon outline
 *    (inverted hull) materials and the 3D pen strokes. The colour layers come from this frame, so
 *    switching the line layers off leaves clean flats instead of ink baked into them.
 *  - **shadow/highlight** — opaque normalized Multiply/Screen factors inside an isolated colour
 *    group, derived from flat against beauty with the same line draws hidden; the group's raster
 *    mask applies the clean silhouette exactly once.
 *  - **line-outer / line-inner** — with toon outlines, a render of the outline draws alone, every
 *    other draw a holdout (it clears what is behind it, by its alpha when it is translucent), so the
 *    frame holds exactly the outline the viewport shows whatever order the draws are sorted in. It is
 *    split by the clean silhouette: ink outside it is the outer contour, ink over the body is an
 *    inner line where one part passes over another. Without toon outlines, a Sobel over flat, each
 *    pixel sent to the silhouette or the colour edge, whichever is stronger; the viewport never drew
 *    those lines, so the PSD keeps them hidden (`lineSource: "extracted"`).
 *  - **line-ink** — the 3D pen strokes alone (one cropped layer per pen layer when they split by layer), hidden
 *    by whatever covers them in the viewport: the body, a contour in front, or a translucent part by its alpha.
 *  - **surface-paint** — only when the paint runtime hands over its paint-only textures. It is
 *    retained as a hidden extraction reference because flat already carries it.
 *  - **line-hair** — when the PSD splits the hair into its own group: the hair's outline alone, the
 *    rest holding out, so only the lines the hair itself draws move into that group.
 *  - **mask-**\* — one alpha per semantic group: the part as the colour frame shows it, line draws
 *    hidden and every other draw a holdout, so a fringe over the forehead stays out of the face mask.
 *
 * Honesty rules: a pass that cannot be produced is reported in `skipped` with a Korean reason and
 * never faked, an empty pass never becomes a blank layer, and every mutation the capture makes to
 * the live scene (material factors, mesh visibility, texture bindings) is restored in `finally` —
 * including when a render throws or the caller aborts.
 */

import { classifyMeshName } from "../../vrm/studio-vrm-costume";
import { collectStudioVrmCostumeMeshes } from "../../vrm/studio-vrm-costume-runtime";
import { isStudioVrmMtoonMaterial } from "../../vrm/studio-vrm-mtoon-brand";
import { captureStudioVrmRgba, captureStudioVrmRgbaCooperatively } from "../../vrm/studio-vrm-raster-capture";

import {
  alphaOnlyCooperatively,
  deriveCharacterShadingLayersCooperatively,
  sobelEdgeSplitCooperatively,
  splitCharacterOutlineInkCooperatively,
  yieldCharacterRasterWork,
} from "./character-sculpt-cooperative-raster";
import { CHARACTER_INK_HEX, isEmptyPass } from "./character-sculpt-image-math";
import { isolateCharacterMask } from "./character-sculpt-mask-scope";
import { captureCharacterGarmentRegionPass, collectCharacterGarmentRegionGroups } from "./character-psd-garment-region-capture";
import type { CharacterGarmentRegionLegendEntry } from "./character-psd-garment-regions";
import {
  characterMaterialsOf,
  collectCharacterLineSources,
  hideCharacterLines,
  isolateCharacterLines,
  uniqueCharacterMaterials,
} from "./character-sculpt-line-scope";
import type { CharacterLineSources } from "./character-sculpt-line-scope";

import { CHARACTER_SEMANTIC_MASK_LABELS, CHARACTER_SEMANTIC_MASK_ORDER } from "./character-sculpt-psd-assembly";
import { holdOutCharacterDrawsExcept } from "./character-sculpt-holdout";
import { cropCharacterPsdLayer, type CharacterPsdCroppedLayer } from "./character-psd-eye-highlight";
import { captureCharacterInkLayers, type CharacterInkLayerCapture } from "./character-psd-ink-layer-capture";
import { collectCharacterEyeHighlightOverlays, hideCharacterEyeHighlightOverlays } from "../runtime/character-eye-highlight-runtime";
import { isCharacterEyeHighlightOverlay } from "../runtime/character-eye-highlight-surfaces";
import { assembleCharacterPsdInWorker } from "./character-sculpt-psd-worker-client";
import { validateCharacterPsdPasses } from "./character-sculpt-psd-worker-protocol";

import type { CharacterMaskTarget } from "./character-sculpt-mask-scope";
import type { StudioVrmCooperativeCaptureOptions } from "../../vrm/studio-vrm-raster-capture";
import type { BuildCharacterSemanticPsdOptions, CharacterSemanticMaskId, CharacterSemanticPsdResult,
  CharacterSemanticSkip } from "./character-sculpt-psd-assembly";

import type {
  CharacterSemanticPass,
  CharacterSemanticPassId,
} from "./character-sculpt-contract";
import type { ProtectedCategory } from "../../vrm/studio-vrm-costume";
import type { VRM } from "@pixiv/three-vrm";
import type * as THREE from "three";

export { buildCharacterSemanticPsd, CHARACTER_PSD_GROUP_NAMES, CHARACTER_PSD_PREVIEW_LAYER_NAME,
  CHARACTER_SEMANTIC_MASK_LABELS, CHARACTER_SEMANTIC_MASK_ORDER, PSD_MIME } from "./character-sculpt-psd-assembly";
export type { BuildCharacterSemanticPsdOptions, CharacterSemanticMaskId, CharacterSemanticPsdResult,
  CharacterSemanticSkip } from "./character-sculpt-psd-assembly";

/* -------------------------------------------------------------------------- */
/* Public shapes                                                               */
/* -------------------------------------------------------------------------- */

export interface CharacterSemanticCaptureState {
  readonly gl: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
}

/** Material → paint-only texture. `null` (or an empty map) means nothing has been painted. */
export type CharacterPaintTextureProvider = () => Map<THREE.Material, THREE.Texture> | null;

export interface CharacterSemanticCaptureProgress {
  /** `eye-highlight` 은 G10 눈 하이라이트 렌더다. 전체 패스가 아니라 잘린 레이어(`eyeHighlight`)로 조립기에 간다. */
  readonly pass: CharacterSemanticPassId | "shading" | "eye-highlight";
  readonly phase: "render" | "derive";
  readonly completed: number;
  readonly total: number;
}

export interface CaptureCharacterSemanticPassesInput {
  readonly screenOutlineScale?: number;
  readonly capture: CharacterSemanticCaptureState;
  readonly vrm: VRM;
  readonly width: number;
  readonly height: number;
  readonly signal?: AbortSignal;
  /** Reject a stale model or editing authority before every rendered pass. */
  readonly assertCurrent?: () => void;
  /** Emitted only when all temporary scene mutations have been restored. */
  readonly onProgress?: (progress: CharacterSemanticCaptureProgress) => void;
  /** Procedural wardrobe mounts; their meshes join 상의/하의/신발 masks. */
  readonly garmentRoots?: readonly THREE.Object3D[];
  /** Procedural prop mounts; their meshes join the 액세서리 mask. */
  readonly propRoots?: readonly THREE.Object3D[];
  readonly paintTextureProvider?: CharacterPaintTextureProvider;
  /**
   * The PSD will give the hair its own group: also render the hair's outline alone, so only the
   * lines the hair itself draws move into that group.
   */
  readonly createHairLayer?: boolean;
}

export interface CharacterSemanticCaptureResult {
  readonly passes: readonly CharacterSemanticPass[];
  readonly skipped: readonly CharacterSemanticSkip[];
  /**
   * Where the outer and inner lines came from: the model's toon outline draws as the viewport shows
   * them, or — when the model draws none — edges extracted from the flat colours.
   */
  readonly lineSource: "outline" | "extracted";
  /** G09: legend of the `garment-regions` pass (absent when no flat splits into garment regions). */
  readonly garmentRegions?: readonly CharacterGarmentRegionLegendEntry[];
  /** G10: the eye highlight overlay alone, cropped to its pixels (absent when the overlay is off or hidden). */
  readonly eyeHighlight?: CharacterPsdCroppedLayer;
  /** G03: one cropped layer per 3D pen layer, top first (absent when the strokes went into one `line-ink` pass or none). */
  readonly inkLayers?: CharacterInkLayerCapture["layers"];
}

export interface ExportCharacterSemanticPsdInput
  extends CaptureCharacterSemanticPassesInput, Omit<BuildCharacterSemanticPsdOptions, "extractedLines" | "inkLayers"> {
  /** All GPU/material scopes are restored and validated; release helper visibility before encoding. */
  readonly onCaptured?: () => void;
  readonly timeoutMs?: number;
}

/** The product uses cooperative tiles. The synchronous dependency is an explicit test seam. */
export interface CharacterSemanticCaptureDependencies {
  readonly captureRgba: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    dimensions: { readonly width: number; readonly height: number },
  ) => Uint8ClampedArray;
  readonly captureRgbaCooperatively?: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    dimensions: { readonly width: number; readonly height: number },
    options: StudioVrmCooperativeCaptureOptions,
  ) => Promise<Uint8ClampedArray>;
}

/* -------------------------------------------------------------------------- */
/* Constants                                                                   */
/* -------------------------------------------------------------------------- */

/** Retained GPU/pass-memory budget. Moving file assembly to a Worker does not raise this limit. */
export const CHARACTER_SEMANTIC_PASS_MAX_EDGE = 2048;

const MASK_NOT_FOUND_REASONS: Readonly<Record<CharacterSemanticMaskId, string>> = Object.freeze({
  "mask-face": "얼굴 메시를 찾지 못했어요.",
  "mask-eyes": "눈으로 읽히는 메시도 재질도 없어요. 눈이 얼굴과 한 재질로 합쳐진 모델은 분리할 수 없어요.",
  "mask-hair": "머리카락 메시를 찾지 못했어요.",
  "mask-skin": "피부 메시를 찾지 못했어요.",
  "mask-top": "상의로 분류된 메시가 없어요.",
  "mask-bottom": "하의로 분류된 메시가 없어요.",
  "mask-shoes": "신발로 분류된 메시가 없어요.",
  "mask-accessory": "액세서리·소품으로 분류된 메시가 없어요.",
});

const PROTECTED_MASK: Readonly<Record<ProtectedCategory, CharacterSemanticMaskId>> = Object.freeze({
  face: "mask-face",
  eye: "mask-eyes",
  hair: "mask-hair",
  skin: "mask-skin",
  body: "mask-skin",
});

const WARDROBE_ROOT_MASK: Readonly<Record<string, CharacterSemanticMaskId>> = Object.freeze({
  inner: "mask-top",
  outer: "mask-top",
  top: "mask-top",
  bottom: "mask-bottom",
  legwear: "mask-bottom",
  shoes: "mask-shoes",
});

const COSTUME_SLOT_MASK: Readonly<Record<string, CharacterSemanticMaskId>> = Object.freeze({
  outer: "mask-top",
  tops: "mask-top",
  onepiece: "mask-top",
  innerwear: "mask-top",
  bottoms: "mask-bottom",
  shoes: "mask-shoes",
  accessory: "mask-accessory",
});

const WARDROBE_ROOT_NAME = /^wardrobe:(inner|outer|top|bottom|legwear|shoes)\b/u;
const PROP_ROOT_NAME = /^prop:/u;
/** Guard against a cyclic or pathologically deep graph while walking parents. */
const ANCESTRY_DEPTH = 32;

/* -------------------------------------------------------------------------- */
/* Structural material views (no @pixiv import — MToon is a transitive dep)     */
/* -------------------------------------------------------------------------- */

type ColorLike = { copy(value: ColorLike): unknown; clone(): ColorLike; set(value: number): unknown };

type ShadingMaterial = THREE.Material & {
  color?: ColorLike;
  shadeColorFactor?: ColorLike;
  shadingShiftFactor?: number;
  shadingToonyFactor?: number;
  isOutline?: boolean;
  isMToonMaterial?: boolean;
  isMToonNodeMaterial?: boolean;
};

type PaintableMaterial = THREE.Material & {
  map?: THREE.Texture | null;
  color?: ColorLike;
};

/* -------------------------------------------------------------------------- */
/* Size + abort helpers                                                        */
/* -------------------------------------------------------------------------- */

function abortError(): Error {
  const error = new Error("캐릭터 레이어 캡처를 취소했어요.");
  error.name = "AbortError";
  return error;
}

/** Clamp to the main-thread budget while keeping the viewport's aspect ratio. */
export function boundCharacterSemanticCaptureSize(
  width: number,
  height: number,
): { readonly width: number; readonly height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new RangeError("캐릭터 레이어 캡처 크기가 올바르지 않아요.");
  }
  const scale = Math.min(
    1,
    CHARACTER_SEMANTIC_PASS_MAX_EDGE / width,
    CHARACTER_SEMANTIC_PASS_MAX_EDGE / height,
  );
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

/* -------------------------------------------------------------------------- */
/* Scene classification                                                        */
/* -------------------------------------------------------------------------- */

function isMesh(object: THREE.Object3D): object is THREE.Mesh {
  return (object as Partial<THREE.Mesh>).isMesh === true;
}

/** Procedural wardrobe / prop mounts name their root `wardrobe:<slot>:<id>` or `prop:<id>`. */
function maskFromAncestry(object: THREE.Object3D): CharacterSemanticMaskId | null {
  let node: THREE.Object3D | null = object;
  for (let depth = 0; node && depth < ANCESTRY_DEPTH; depth += 1) {
    const name = node.name;
    if (name) {
      const wardrobe = WARDROBE_ROOT_NAME.exec(name);
      if (wardrobe) return WARDROBE_ROOT_MASK[wardrobe[1]] ?? null;
      if (PROP_ROOT_NAME.test(name)) return "mask-accessory";
    }
    node = node.parent;
  }
  return null;
}

/**
 * Fall back to the protected-category heuristics the costume system already uses. The mesh's own
 * name wins; material names decide only when they agree and the node name says nothing, so a
 * multi-material "Body" primitive is not mislabelled by one of its materials.
 */
function maskFromNames(mesh: THREE.Mesh): CharacterSemanticMaskId | null {
  const own = classifyMeshName(mesh.name);
  if (own.protected) return PROTECTED_MASK[own.protected];

  const categories = new Set<ProtectedCategory>();
  for (const material of characterMaterialsOf(mesh)) {
    const category = classifyMeshName(material.name).protected;
    if (category) categories.add(category);
  }
  if (categories.size !== 1) return null;
  const [only] = [...categories];
  return PROTECTED_MASK[only];
}

/**
 * VRoid 계열은 눈·눈썹·속눈썹·얼굴을 한 메시(대개 이름에 Head가 들어간다)에 재질로만 나눠 담는다.
 * 메시 단위로만 분류하면 그 모델에서는 「눈」 레이어를 영영 만들 수 없으므로, 재질이 서로 다른
 * 부위를 가리키는 메시는 슬롯 단위로 쪼갠다. 재질 이름이 더 구체적이라 메시 이름을 이긴다.
 * 아무 말도 하지 않는 슬롯만 메시 이름의 분류로 되돌린다 — 얼굴을 눈이라 부르느니 그 슬롯을
 * 얼굴에 두는 쪽이 정직하다.
 */
function maskSlotsFromMaterials(mesh: THREE.Mesh): Map<number, CharacterSemanticMaskId> | null {
  if (!Array.isArray(mesh.material) || mesh.material.length < 2) return null;
  const own = classifyMeshName(mesh.name).protected;
  const fallback = own ? PROTECTED_MASK[own] : null;
  const slots = new Map<number, CharacterSemanticMaskId>();
  const seen = new Set<CharacterSemanticMaskId>();
  mesh.material.forEach((material, slot) => {
    if (!material) return;
    const category = classifyMeshName(material.name).protected;
    const mask = category ? PROTECTED_MASK[category] : fallback;
    if (!mask) return;
    slots.set(slot, mask);
    seen.add(mask);
  });
  // 슬롯이 전부 같은 마스크를 가리키면 쪼갤 이유가 없다 — 메시 단위 분류가 그대로 맞다.
  return seen.size > 1 ? slots : null;
}

interface CharacterMeshIndex {
  /** Every mesh the capture may toggle, in traversal order. */
  readonly meshes: readonly THREE.Mesh[];
  readonly groups: ReadonlyMap<CharacterSemanticMaskId, readonly CharacterMaskTarget[]>;
}

function indexCharacterMeshes(
  vrm: VRM,
  garmentRoots: readonly THREE.Object3D[],
  propRoots: readonly THREE.Object3D[],
): CharacterMeshIndex {
  const meshes: THREE.Mesh[] = [];
  const seen = new Set<THREE.Mesh>();
  const assigned = new Map<THREE.Mesh, CharacterSemanticMaskId>();

  const visit = (root: THREE.Object3D, forced: CharacterSemanticMaskId | null) => {
    root.traverse((object) => {
      // G10 눈 하이라이트 오버레이는 캐릭터 부위가 아니다. 패스마다 따로 숨기거나 따로 그린다.
      if (!isMesh(object) || seen.has(object) || isCharacterEyeHighlightOverlay(object)) return;
      seen.add(object);
      meshes.push(object);
      const mask = forced ?? maskFromAncestry(object);
      if (mask) assigned.set(object, mask);
    });
  };

  visit(vrm.scene, null);
  for (const root of garmentRoots) visit(root, maskFromAncestry(root));
  for (const root of propRoots) visit(root, maskFromAncestry(root) ?? "mask-accessory");

  // Baked costume meshes are classified by the same collector the wardrobe panel uses.
  for (const entry of collectStudioVrmCostumeMeshes(vrm)) {
    if (assigned.has(entry.mesh)) continue;
    const mask = COSTUME_SLOT_MASK[entry.slot];
    if (mask) assigned.set(entry.mesh, mask);
  }

  const slotAssigned = new Map<THREE.Mesh, Map<number, CharacterSemanticMaskId>>();
  for (const mesh of meshes) {
    if (assigned.has(mesh)) continue;
    // 슬롯 분해가 먼저다. 메시 이름은 합쳐진 머리를 통째로 「얼굴」이라 부르므로, 그 판단을
    // 먼저 받아들이면 눈은 영원히 얼굴 안에 갇힌다.
    const slots = maskSlotsFromMaterials(mesh);
    if (slots) {
      slotAssigned.set(mesh, slots);
      continue;
    }
    const mask = maskFromNames(mesh);
    if (mask) assigned.set(mesh, mask);
  }

  const groups = new Map<CharacterSemanticMaskId, CharacterMaskTarget[]>();
  const push = (mask: CharacterSemanticMaskId, target: CharacterMaskTarget) => {
    const bucket = groups.get(mask) ?? [];
    bucket.push(target);
    groups.set(mask, bucket);
  };
  for (const [mesh, mask] of assigned) push(mask, { mesh, slots: null });
  for (const [mesh, slots] of slotAssigned) {
    const byMask = new Map<CharacterSemanticMaskId, Set<number>>();
    for (const [slot, mask] of slots) {
      const bucket = byMask.get(mask) ?? new Set<number>();
      bucket.add(slot);
      byMask.set(mask, bucket);
    }
    for (const [mask, slotSet] of byMask) push(mask, { mesh, slots: slotSet });
  }
  return { meshes, groups };
}

/* -------------------------------------------------------------------------- */
/* Reversible scene mutations                                                  */
/* -------------------------------------------------------------------------- */

interface ShadingRestore {
  readonly material: ShadingMaterial;
  readonly shade: ColorLike;
  readonly shift: number | undefined;
  readonly toony: number | undefined;
}

/**
 * Make MToon render its lit colour everywhere: the shade colour becomes the base colour and the
 * shading ramp is pushed fully to the lit side. Outline materials are left alone: they carry no
 * shading, and the passes that keep or hide them do so explicitly.
 */
function neutralizeCharacterShading(meshes: readonly THREE.Mesh[]): {
  readonly restore: () => void;
  readonly count: number;
} {
  const saved: ShadingRestore[] = [];
  for (const raw of uniqueCharacterMaterials(meshes)) {
    const material = raw as ShadingMaterial;
    if (!isStudioVrmMtoonMaterial(material)) continue;
    if (material.isOutline === true) continue;
    const shade = material.shadeColorFactor;
    if (!shade) continue;
    saved.push({
      material,
      shade: shade.clone(),
      shift: material.shadingShiftFactor,
      toony: material.shadingToonyFactor,
    });
    if (material.color) shade.copy(material.color);
    else shade.set(0xffffff);
    material.shadingShiftFactor = 1;
    material.shadingToonyFactor = 1;
    material.needsUpdate = true;
  }

  return {
    count: saved.length,
    restore: () => {
      for (const entry of saved) {
        entry.material.shadeColorFactor?.copy(entry.shade);
        entry.material.shadingShiftFactor = entry.shift;
        entry.material.shadingToonyFactor = entry.toony;
        entry.material.needsUpdate = true;
      }
    },
  };
}

/** The outline draws, by mesh and material slot, on the meshes (or slots) the hair mask keeps. */
function hairOutlineDraws(index: CharacterMeshIndex, lines: CharacterLineSources): Map<THREE.Mesh, Set<number>> {
  const outlines = new Set(lines.outlines);
  const hair = new Map<THREE.Mesh, Set<number>>();
  for (const { mesh, slots } of index.groups.get("mask-hair") ?? []) {
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    list.forEach((material, slot) => {
      if (!material || !outlines.has(material) || (slots !== null && !slots.has(slot))) return;
      const kept = hair.get(mesh) ?? new Set<number>();
      kept.add(slot);
      hair.set(mesh, kept);
    });
  }
  return hair;
}

/** Apply two scene mutations in order; undo them in reverse even when the second one throws. */
function stackRestores(first: () => () => void, second: () => () => void): () => void {
  const undoFirst = first();
  let undoSecond: () => void;
  try {
    undoSecond = second();
  } catch (error) {
    undoFirst();
    throw error;
  }
  return () => {
    try { undoSecond(); } finally { undoFirst(); }
  };
}

/** Run one render with a scene mutation in place, undoing it even when the render throws. */
function withRestore<T>(restore: () => void, run: () => T): T {
  try {
    return run();
  } finally {
    restore();
  }
}

interface PaintRestore {
  readonly material: PaintableMaterial;
  readonly map: THREE.Texture | null | undefined;
  readonly color: ColorLike | undefined;
  readonly transparent: boolean;
  readonly colorWrite: boolean;
  readonly depthWrite: boolean;
}

/**
 * Bind the paint-only textures and mute every other material. Muting uses `colorWrite`/`depthWrite`
 * rather than mesh visibility because a mesh can mix a painted material with unpainted ones.
 */
function bindPaintTextures(
  meshes: readonly THREE.Mesh[],
  paint: ReadonlyMap<THREE.Material, THREE.Texture>,
): { readonly restore: () => void; readonly painted: number } {
  const saved: PaintRestore[] = [];
  let painted = 0;
  for (const raw of uniqueCharacterMaterials(meshes)) {
    const material = raw as PaintableMaterial;
    saved.push({
      material,
      map: material.map,
      color: material.color?.clone(),
      transparent: material.transparent,
      colorWrite: material.colorWrite,
      depthWrite: material.depthWrite,
    });
    const texture = paint.get(raw);
    if (texture) {
      material.map = texture;
      material.color?.set(0xffffff);
      material.transparent = true;
      material.needsUpdate = true;
      painted += 1;
    } else {
      material.colorWrite = false;
      material.depthWrite = false;
    }
  }

  return {
    painted,
    restore: () => {
      for (const entry of saved) {
        entry.material.map = entry.map;
        if (entry.color) entry.material.color?.copy(entry.color);
        entry.material.transparent = entry.transparent;
        entry.material.colorWrite = entry.colorWrite;
        entry.material.depthWrite = entry.depthWrite;
        entry.material.needsUpdate = true;
      }
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Capture                                                                     */
/* -------------------------------------------------------------------------- */

const DEFAULT_DEPENDENCIES: CharacterSemanticCaptureDependencies = {
  captureRgba: (renderer, scene, camera, dimensions) =>
    captureStudioVrmRgba(renderer, scene, camera, dimensions, { alpha: 0 }),
  captureRgbaCooperatively: (renderer, scene, camera, dimensions, options) =>
    captureStudioVrmRgbaCooperatively(renderer, scene, camera, dimensions, { alpha: 0 }, options),
};

/**
 * Render every semantic pass the loaded model can honour. Scene mutations are always undone in
 * `finally`, so an abort or a WebGL failure leaves the viewport exactly as it was found.
 */
export async function captureCharacterSemanticPasses(
  input: CaptureCharacterSemanticPassesInput,
  dependencies: CharacterSemanticCaptureDependencies = DEFAULT_DEPENDENCIES,
): Promise<CharacterSemanticCaptureResult> {
  const { capture, vrm, signal } = input;
  const dimensions = boundCharacterSemanticCaptureSize(input.width, input.height);
  const { width, height } = dimensions;
  const passes: CharacterSemanticPass[] = [];
  const skipped: CharacterSemanticSkip[] = [];
  const record = (id: CharacterSemanticPassId, rgba: Uint8ClampedArray, emptyReason: string) => {
    if (isEmptyPass(rgba)) skipped.push({ pass: id, reason: emptyReason });
    else passes.push({ id, width, height, rgba });
  };
  const assertCurrent = () => {
    if (signal?.aborted) throw abortError();
    input.assertCurrent?.();
  };
  const progress = (pass: CharacterSemanticCaptureProgress["pass"], phase: "render" | "derive", completed: number, total: number) => {
    input.onProgress?.({ pass, phase, completed, total });
    if (signal?.aborted) throw abortError();
  };
  const rasterOptions = (pass: CharacterSemanticCaptureProgress["pass"]) => ({
    signal, assertCurrent: input.assertCurrent,
    onProgress: (completed: number, total: number) => progress(pass, "derive", completed, total),
  });
  const overlays = collectCharacterEyeHighlightOverlays(vrm.scene);
  const render = async (pass: CharacterSemanticCaptureProgress["pass"], prepareScope?: () => (() => void)) => {
    // 눈 하이라이트 오버레이는 미리보기(beauty)와 자기 패스에만 보인다. 밑색 · 음영 · 선 · 마스크에는 들어가지 않는다.
    const prepareTile = pass === "beauty" || pass === "eye-highlight" || overlays.length === 0 ? prepareScope
      : () => stackRestores(() => hideCharacterEyeHighlightOverlays(overlays), prepareScope ?? (() => () => undefined));
    assertCurrent();
    progress(pass, "render", 0, 1);
    const rgba = dependencies.captureRgbaCooperatively
      ? await dependencies.captureRgbaCooperatively(capture.gl, capture.scene, capture.camera, dimensions, {
        signal, assertCurrent: input.assertCurrent, prepareTile,
        screenOutlineScale: input.screenOutlineScale,
        onProgress: ({ completedTiles, totalTiles }) => progress(pass, "render", completedTiles, totalTiles),
      })
      : withRestore(prepareTile?.() ?? (() => undefined), () =>
        dependencies.captureRgba(capture.gl, capture.scene, capture.camera, dimensions));
    assertCurrent();
    return rgba;
  };

  if (signal?.aborted) throw abortError();
  const index = indexCharacterMeshes(vrm, input.garmentRoots ?? [], input.propRoots ?? []);

  const lines = collectCharacterLineSources(index.meshes);
  const hasLineDraws = lines.outlines.length > 0 || lines.inkRoots.length > 0;

  const beauty = await render("beauty");
  record("beauty", beauty, "모델이 화면에 보이지 않아 미리보기 패스를 만들지 못했어요.");

  await yieldCharacterRasterWork({ signal, assertCurrent: input.assertCurrent });
  let shadingCount = 0;
  const flat = await render("flat", () => stackRestores(() => hideCharacterLines(lines), () => {
    const shading = neutralizeCharacterShading(index.meshes);
    shadingCount = shading.count;
    return shading.restore;
  }));
  record("flat", flat, "모델이 화면에 보이지 않아 밑색 패스를 만들지 못했어요.");

  // Shading is the toon ramp alone: measured against a beauty frame without the line draws, the
  // pixels under an inner line still get their real shade and nothing becomes "shadow" for ink.
  await yieldCharacterRasterWork({ signal, assertCurrent: input.assertCurrent });
  // A visible eye overlay also requires a clean reference, even when the model has no lines.
  const shadingReference = hasLineDraws || overlays.some((overlay) => overlay.visible)
    ? await render("shading", () => hideCharacterLines(lines)) : beauty;
  const shadingReason = shadingCount === 0
    ? "MToon(툰) 재질이 없어 음영과 하이라이트를 분리하지 못했어요."
    : "빛과 그림자 차이가 없어 레이어를 만들지 않았어요.";
  const shadingLayers = await deriveCharacterShadingLayersCooperatively(flat, shadingReference, rasterOptions("shading"));
  record("shadow", shadingLayers.shadow, shadingReason);
  record("highlight", shadingLayers.highlight, shadingReason);

  await yieldCharacterRasterWork({ signal, assertCurrent: input.assertCurrent });
  const split = lines.outlines.length > 0
    ? await splitCharacterOutlineInkCooperatively(
      await render("line-outer", () => isolateCharacterLines(index.meshes, lines, "outline")),
      flat, width, height, rasterOptions("line-outer"),
      // Beauty contains the outline+body only when no separate ink or visible eye overlay is present.
      lines.inkRoots.length === 0 && !overlays.some(overlay => overlay.visible)
        ? { shaded: shadingReference, outlined: beauty } : undefined)
    : await sobelEdgeSplitCooperatively(flat, width, height, { inkColor: CHARACTER_INK_HEX }, rasterOptions("line-outer"));
  record("line-outer", split.outer, "바깥 외곽선으로 뽑을 만한 경계가 없어요.");
  record("line-inner", split.inner, "안쪽 선으로 뽑을 만한 경계가 없어요.");

  // The hair's own outline, alone: the PSD moves into the hair group only the lines the hair draws,
  // never a jaw or an arm contour that crosses the back hair.
  if (input.createHairLayer) {
    const hairOutlines = hairOutlineDraws(index, lines);
    if (hairOutlines.size === 0) {
      skipped.push({ pass: "line-hair", reason: lines.outlines.length === 0
        ? "툰 외곽선이 없는 모델이라 머리 선을 따로 나누지 않았어요."
        : "머리카락에 툰 외곽선이 없어 머리 선을 따로 나누지 않았어요." });
    } else {
      await yieldCharacterRasterWork({ signal, assertCurrent: input.assertCurrent });
      record("line-hair", await render("line-hair", () => isolateCharacterLines(index.meshes, lines, "outline",
        (mesh, slot) => hairOutlines.get(mesh)?.has(slot) ?? false)),
        "머리카락의 외곽선이 지금 시점에서는 보이지 않아요.");
    }
  }

  // G10: 오버레이만 그린다. 캐릭터의 다른 그리기는 모두 홀드아웃이라 눈꺼풀 · 앞머리가 화면처럼 가리고, 선은 숨긴다
  // (선화 레이어가 그 위에 있다). 잘린 레이어로 보내 패스 수를 늘리지 않고, 펜선 레이어보다 먼저 그려 그 바이트를 펜선 몫에서 뺀다.
  let eyeHighlight: CharacterPsdCroppedLayer | null = null;
  if (overlays.some((overlay) => overlay.visible)) {
    await yieldCharacterRasterWork({ signal, assertCurrent: input.assertCurrent });
    const drawn = await render("eye-highlight", () => stackRestores(() => hideCharacterLines(lines),
      () => holdOutCharacterDrawsExcept(index.meshes, () => false)));
    // 이 시점에서 보이지 않으면(뒤 모습 등) 레이어를 만들지 않는다.
    eyeHighlight = cropCharacterPsdLayer(drawn, width, height);
  }

  const ink = await captureCharacterInkLayers(index.meshes, lines, dimensions, async (scope) => {
    await yieldCharacterRasterWork({ signal, assertCurrent: input.assertCurrent });
    return render("line-ink", scope);
  }, eyeHighlight?.rgba.byteLength ?? 0);
  passes.push(...ink.passes); skipped.push(...ink.skipped);

  await yieldCharacterRasterWork({ signal, assertCurrent: input.assertCurrent });
  const paint = input.paintTextureProvider ? input.paintTextureProvider() : null;
  if (!input.paintTextureProvider) {
    skipped.push({
      pass: "surface-paint",
      reason: "독립된 표면 드로잉 텍스처가 제공되지 않아 드로잉 레이어를 만들지 않았어요.",
    });
  } else if (!paint || paint.size === 0) {
    skipped.push({
      pass: "surface-paint",
      reason: "모델 위에 칠한 획이 없어 드로잉 레이어를 만들지 않았어요.",
    });
  } else {
    // The drawing layer must carry the strokes, not the strokes with the light rig baked in. Bind
    // the paint textures first so neutralising shading picks up the white base the binding just
    // set; the restores then run in reverse order.
    let paintedCount = 0;
    const painted = await render("surface-paint", () => {
      const bound = bindPaintTextures(index.meshes, paint);
      paintedCount = bound.painted;
      try {
        const paintShading = neutralizeCharacterShading(index.meshes);
        return () => {
          try { paintShading.restore(); } finally { bound.restore(); }
        };
      } catch (error) {
        bound.restore();
        throw error;
      }
    });
    record(
      "surface-paint",
      painted,
      paintedCount === 0
        ? "표면 드로잉 텍스처가 현재 모델의 재질과 연결되지 않았어요."
        : "칠한 획이 현재 시점에서 보이지 않아요.",
    );
  }

  for (const mask of CHARACTER_SEMANTIC_MASK_ORDER) {
    const keep = index.groups.get(mask);
    if (!keep || keep.length === 0) {
      skipped.push({ pass: mask, reason: MASK_NOT_FOUND_REASONS[mask] });
      continue;
    }
    await yieldCharacterRasterWork({ signal, assertCurrent: input.assertCurrent });
    // The part as the colour frame shows it: no line draws, and whatever is in front still covers it.
    const isolated = await render(mask, () => stackRestores(() => hideCharacterLines(lines),
      () => isolateCharacterMask(index.meshes, keep)));
    record(
      mask,
      await alphaOnlyCooperatively(isolated, rasterOptions(mask)),
      `${CHARACTER_SEMANTIC_MASK_LABELS[mask]} 영역이 현재 시점에서 보이지 않아요.`,
    );
  }

  // G09: 상의 · 하의 · 신발 밑색을 의상 부위로 나눌 번호 패스. 부위 마스크도 위와 같은 격리 렌더다.
  const regionGroups = collectCharacterGarmentRegionGroups(vrm, input.garmentRoots ?? []);
  const regions = await captureCharacterGarmentRegionPass(regionGroups, width * height, async (keep) => {
    await yieldCharacterRasterWork({ signal, assertCurrent: input.assertCurrent });
    const isolated = await render("garment-regions", () => stackRestores(() => hideCharacterLines(lines),
      () => isolateCharacterMask(index.meshes, keep)));
    return alphaOnlyCooperatively(isolated, rasterOptions("garment-regions"));
  });
  if (regions) passes.push({ id: "garment-regions", width, height, rgba: regions.rgba });

  assertCurrent();
  return { passes, skipped, lineSource: lines.outlines.length > 0 ? "outline" : "extracted",
    ...(regions ? { garmentRegions: regions.legend } : {}), ...(eyeHighlight ? { eyeHighlight } : {}),
    ...(ink.layers.length > 0 ? { inkLayers: ink.layers } : {}) };
}

/* -------------------------------------------------------------------------- */
/* PSD assembly                                                                */
/* -------------------------------------------------------------------------- */

/** Capture the passes and assemble the PSD in one call — what the output dock invokes. */
export async function exportCharacterSemanticPsd(
  input: ExportCharacterSemanticPsdInput,
  dependencies: CharacterSemanticCaptureDependencies & { readonly assemblePsd?: typeof assembleCharacterPsdInWorker } = DEFAULT_DEPENDENCIES,
): Promise<CharacterSemanticPsdResult> {
  const { passes, skipped, lineSource, garmentRegions, eyeHighlight, inkLayers } = await captureCharacterSemanticPasses(input, dependencies);
  if (input.signal?.aborted) throw abortError();
  input.assertCurrent?.();
  validateCharacterPsdPasses(passes, skipped, input.title, eyeHighlight, inkLayers);
  input.onCaptured?.();
  if (input.signal?.aborted) throw abortError();
  input.assertCurrent?.();
  const result = await (dependencies.assemblePsd ?? assembleCharacterPsdInWorker)(passes, skipped, {
    title: input.title, signal: input.signal, timeoutMs: input.timeoutMs,
    ...(input.createHairLayer !== undefined ? { createHairLayer: input.createHairLayer } : {}),
    extractedLines: lineSource === "extracted",
    ...(garmentRegions ? { garmentRegions } : {}),
    ...(eyeHighlight ? { eyeHighlight } : {}),
    ...(inkLayers ? { inkLayers } : {}),
    // Only the native capture dependency creates storage owned exclusively by this export.
    ownership: dependencies === DEFAULT_DEPENDENCIES ? "transfer" : "copy",
  });
  if (input.signal?.aborted) throw abortError();
  input.assertCurrent?.();
  return result;
}
