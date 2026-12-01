/**
 * Holdout draws for character captures. A holdout keeps its depth test and depth write, but instead
 * of adding its colour it removes what is behind it as the viewport would: all of it when the draw
 * is opaque, its alpha's share when it blends normally over the frame, nothing when it only adds
 * light or tints. So a capture that renders one thing alone — the outlines, the pen strokes, one
 * body part — keeps exactly what the viewport shows of it, whatever order three.js sorts the draws
 * into: it sorts opaque draws by render order and material id, not by depth.
 */
import { AddEquation, CustomBlending, NoBlending, NormalBlending, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor } from "three";

import type * as THREE from "three";

type BlendState = Pick<THREE.Material, "blending" | "blendEquation" | "blendSrc" | "blendDst"
  | "blendEquationAlpha" | "blendSrcAlpha" | "blendDstAlpha">;

function blendStateOf(material: THREE.Material): BlendState {
  return {
    blending: material.blending,
    blendEquation: material.blendEquation,
    blendSrc: material.blendSrc,
    blendDst: material.blendDst,
    blendEquationAlpha: material.blendEquationAlpha,
    blendSrcAlpha: material.blendSrcAlpha,
    blendDstAlpha: material.blendDstAlpha,
  };
}

/** Turn the material's draws into holdouts. three.js applies these fields per draw, so no shader is rebuilt. */
export function holdOutCharacterDraw(material: THREE.Material): () => void {
  const saved = blendStateOf(material);
  const occludes = material.blending === NoBlending || material.blending === NormalBlending;
  const keep = !occludes ? OneFactor : material.transparent && material.blending === NormalBlending
    ? OneMinusSrcAlphaFactor : ZeroFactor;
  material.blending = CustomBlending;
  material.blendEquation = AddEquation;
  material.blendEquationAlpha = AddEquation;
  material.blendSrc = ZeroFactor;
  material.blendSrcAlpha = ZeroFactor;
  material.blendDst = keep;
  material.blendDstAlpha = keep;
  return () => { Object.assign(material, saved); };
}

/** Selects the draws a scope keeps: a mesh, the material slot it draws (0 for a single material), the material. */
export type CharacterDrawFilter = (mesh: THREE.Mesh, slot: number, material: THREE.Material) => boolean;

type DrawHook = THREE.Object3D["onBeforeRender"];

/**
 * The material slot of the draw a hook runs for. three.js passes the geometry group being drawn
 * (`{ start, count, materialIndex }`), or null for a single-material mesh; the typings call it a `Group`.
 */
function drawnSlot(group: unknown): number {
  return (group as { materialIndex?: number } | null)?.materialIndex ?? 0;
}

/**
 * Around each of the mesh's own draws in `slots`, give a held-out material its saved blending back.
 * three.js calls `onBeforeRender` and `onAfterRender` right around every draw of a mesh (one per
 * material group) and reads the blending in between, so the switch reaches that draw alone.
 * Existing hooks still run: before ours on the way in, after ours on the way out.
 */
function drawWithSavedBlending(
  mesh: THREE.Mesh,
  slots: ReadonlySet<number>,
  saved: ReadonlyMap<THREE.Material, BlendState>,
): () => void {
  const ownBefore = Object.hasOwn(mesh, "onBeforeRender");
  const ownAfter = Object.hasOwn(mesh, "onAfterRender");
  const before: DrawHook = mesh.onBeforeRender;
  const after: DrawHook = mesh.onAfterRender;
  let active: { material: THREE.Material; holdout: BlendState } | null = null;
  mesh.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    before.call(this, renderer, scene, camera, geometry, material, group);
    const original = saved.get(material);
    if (!original || !slots.has(drawnSlot(group))) return;
    active = { material, holdout: blendStateOf(material) };
    Object.assign(material, original);
  };
  mesh.onAfterRender = function (renderer, scene, camera, geometry, material, group) {
    if (active) {
      Object.assign(active.material, active.holdout);
      active = null;
    }
    after.call(this, renderer, scene, camera, geometry, material, group);
  };
  return () => {
    if (ownBefore) mesh.onBeforeRender = before;
    else delete (mesh as Partial<Pick<THREE.Mesh, "onBeforeRender">>).onBeforeRender;
    if (ownAfter) mesh.onAfterRender = after;
    else delete (mesh as Partial<Pick<THREE.Mesh, "onAfterRender">>).onAfterRender;
  };
}

/**
 * Hold out every draw of `meshes` that `keep` does not select. The materials stay the same objects,
 * so three.js sorts the draws exactly as in the viewport (a copied material would get a new id and
 * move in the opaque order). A material that a kept draw shares with held-out draws is held out in
 * place and switched back around the kept draw alone. This is a synchronous scope; restore it before
 * every event-loop yield. Restoring twice is harmless.
 */
export function holdOutCharacterDrawsExcept(meshes: readonly THREE.Mesh[], keep: CharacterDrawFilter): () => void {
  const draws: { mesh: THREE.Mesh; slot: number; material: THREE.Material; kept: boolean }[] = [];
  for (const mesh of new Set(meshes)) {
    const value = mesh.material;
    const list = Array.isArray(value) ? value : [value];
    list.forEach((material, slot) => {
      if (material) draws.push({ mesh, slot, material, kept: keep(mesh, slot, material) });
    });
  }
  const held = new Set(draws.filter((draw) => !draw.kept).map((draw) => draw.material));
  const keptSlots = new Map<THREE.Mesh, Set<number>>();
  for (const draw of draws) {
    if (!draw.kept || !held.has(draw.material)) continue;
    const slots = keptSlots.get(draw.mesh) ?? new Set<number>();
    slots.add(draw.slot);
    keptSlots.set(draw.mesh, slots);
  }

  const undo: (() => void)[] = [];
  const restore = () => {
    for (const step of undo.splice(0).reverse()) step();
  };
  try {
    const saved = new Map<THREE.Material, BlendState>();
    for (const material of held) {
      saved.set(material, blendStateOf(material));
      undo.push(holdOutCharacterDraw(material));
    }
    for (const [mesh, slots] of keptSlots) undo.push(drawWithSavedBlending(mesh, slots, saved));
    return restore;
  } catch (error) {
    restore();
    throw error;
  }
}
