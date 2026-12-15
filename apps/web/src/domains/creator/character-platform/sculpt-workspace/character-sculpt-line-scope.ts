/**
 * The line draws of a character capture — the MToon toon outlines (inverted hulls) and the 3D pen
 * strokes — and the reversible scene scopes that hide them or render them alone. Every scope
 * returns the exact undo, so the caller can restore it in `finally`.
 */
import { isStudioVrmMtoonMaterial } from "../../vrm/studio-vrm-mtoon-brand";

import { holdOutCharacterDrawsExcept, type CharacterDrawFilter } from "./character-sculpt-holdout";

import type * as THREE from "three";

type OutlineMaterial = THREE.Material & { isOutline?: boolean; isMToonMaterial?: boolean; isMToonNodeMaterial?: boolean };

/** Guard against a cyclic or pathologically deep graph while walking up a pen stroke's groups. */
const INK_ANCESTRY_DEPTH = 32;

export function characterMaterialsOf(mesh: THREE.Mesh): THREE.Material[] {
  const value = mesh.material;
  const list = Array.isArray(value) ? value : [value];
  return list.filter((material): material is THREE.Material => Boolean(material));
}

export function uniqueCharacterMaterials(meshes: readonly THREE.Mesh[]): THREE.Material[] {
  const seen = new Set<THREE.Material>();
  for (const mesh of meshes) {
    for (const material of characterMaterialsOf(mesh)) seen.add(material);
  }
  return [...seen];
}

/** The line draws a capture can hide or isolate. */
export interface CharacterLineSources {
  /** MToon outline (inverted hull) materials on the character. */
  readonly outlines: readonly THREE.Material[];
  /** Topmost 3D pen stroke objects, and every material their ribbons draw with. */
  readonly inkRoots: readonly THREE.Object3D[];
  readonly inkMaterials: ReadonlySet<THREE.Material>;
}

function isSurfaceInk(object: THREE.Object3D): boolean {
  return object.userData?.toonstudioSurfaceInk === true;
}

export function collectCharacterLineSources(meshes: readonly THREE.Mesh[]): CharacterLineSources {
  const outlines = uniqueCharacterMaterials(meshes).filter((material) =>
    isStudioVrmMtoonMaterial(material as OutlineMaterial) && (material as OutlineMaterial).isOutline === true);
  const inkRoots: THREE.Object3D[] = [];
  const inkMaterials = new Set<THREE.Material>();
  for (const mesh of meshes) {
    if (!isSurfaceInk(mesh)) continue;
    for (const material of characterMaterialsOf(mesh)) inkMaterials.add(material);
    let root: THREE.Object3D = mesh;
    for (let depth = 0; root.parent && isSurfaceInk(root.parent) && depth < INK_ANCESTRY_DEPTH; depth += 1) root = root.parent;
    if (!inkRoots.includes(root)) inkRoots.push(root);
  }
  return { outlines, inkRoots, inkMaterials };
}

/** Hide the outline draws and the pen strokes. Restores the exact flags it found. */
export function hideCharacterLines(sources: CharacterLineSources): () => void {
  const materials = sources.outlines.map((material) => ({ material, visible: material.visible }));
  const roots = sources.inkRoots.map((root) => ({ root, visible: root.visible }));
  for (const entry of materials) entry.material.visible = false;
  for (const entry of roots) entry.root.visible = false;
  return () => {
    for (const entry of materials) entry.material.visible = entry.visible;
    for (const entry of roots) entry.root.visible = entry.visible;
  };
}

/**
 * Draw only the lines `keep` selects, and only as much of them as the viewport shows. Every other
 * draw is a holdout (`holdOutCharacterDrawsExcept`), so whichever draw is nearest decides each pixel,
 * whatever order three.js sorts them into: an outline clone or a garment outline can draw before
 * the surface in front of it. In the outline frame the pen strokes are hidden (their own layer sits
 * above the outlines); `only` narrows it to some outline draws, the rest holding out like the body,
 * even where they share a material with a kept draw. In the ink frame the outlines are holdouts,
 * because in the viewport a contour in front of a stroke covers it.
 */
export function isolateCharacterLines(
  meshes: readonly THREE.Mesh[],
  sources: CharacterLineSources,
  keep: "outline" | "ink",
  only?: CharacterDrawFilter,
): () => void {
  const lines = new Set<THREE.Material>(keep === "ink" ? sources.inkMaterials : sources.outlines);
  const hidden = keep === "outline"
    ? hideCharacterLines({ outlines: [], inkRoots: sources.inkRoots, inkMaterials: sources.inkMaterials })
    : () => undefined;
  let held: () => void;
  try {
    held = holdOutCharacterDrawsExcept(meshes, (mesh, slot, material) =>
      lines.has(material) && (!only || only(mesh, slot, material)));
  } catch (error) {
    hidden();
    throw error;
  }
  return () => {
    try {
      held();
    } finally {
      hidden();
    }
  };
}
