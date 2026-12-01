import {
  AdditiveBlending,
  BoxGeometry,
  CustomBlending,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  Scene,
  Texture,
  ZeroFactor,
  type WebGLRenderer,
} from "three";
import { describe, expect, it, vi } from "vitest";

import { isolateCharacterMask } from "./character-shaper-mask-scope";

/** `clear` removes what is behind (opaque), `alpha` its alpha share, `keep` nothing, `draw` is untouched. */
function mode(material: Material): "draw" | "clear" | "alpha" | "keep" {
  if (material.blending !== CustomBlending || material.blendSrc !== ZeroFactor) return "draw";
  return material.blendDst === ZeroFactor ? "clear" : material.blendDst === OneMinusSrcAlphaFactor ? "alpha" : "keep";
}

/**
 * How three.js would draw one of the mesh's material groups: it calls the mesh's hooks right around
 * the draw (`slot` null is a single-material mesh, whose hooks get no geometry group).
 */
function drawnMode(mesh: Mesh, slot: number | null): ReturnType<typeof mode> {
  const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const material = list[slot ?? 0]!;
  const group = (slot === null ? null : { start: 0, count: 36, materialIndex: slot }) as unknown as Group;
  const args = [{} as WebGLRenderer, new Scene(), new PerspectiveCamera(), mesh.geometry, material, group] as const;
  mesh.onBeforeRender(...args);
  const drawn = mode(material);
  mesh.onAfterRender(...args);
  return drawn;
}

describe("character semantic mask scope", () => {
  it("holds out every draw it does not keep, so a part in front still covers the kept one", () => {
    const face = new Mesh(new BoxGeometry(), new Material());
    const hair = new Mesh(new BoxGeometry(), new Material());
    const restore = isolateCharacterMask([face, hair], [{ mesh: face, slots: null }]);
    expect(face.visible && hair.visible).toBe(true);
    expect(mode(face.material as Material)).toBe("draw");
    expect(mode(hair.material as Material)).toBe("clear");
    expect((hair.material as Material).depthWrite).toBe(true);
    restore();
    expect(mode(hair.material as Material)).toBe("draw");
    expect((hair.material as Material).blending).toBe(NormalBlending);
  });

  it("holds translucent draws out by their alpha and additive ones not at all", () => {
    const kept = new Mesh(new BoxGeometry(), new Material());
    const card = new Material();
    card.transparent = true;
    const glow = new Material();
    glow.blending = AdditiveBlending;
    const others = new Mesh(new BoxGeometry(), [card, glow]);
    const restore = isolateCharacterMask([kept, others], [{ mesh: kept, slots: null }]);
    expect([mode(card), mode(glow)]).toEqual(["alpha", "keep"]);
    expect(glow.blendDst).toBe(OneFactor);
    restore();
    expect([card.blending, glow.blending]).toEqual([NormalBlending, AdditiveBlending]);
  });

  it("holds a shared material out in place and switches it back around the kept draw alone", () => {
    const shared = new MeshBasicMaterial({ map: new Texture() });
    const original = [shared, shared];
    const mesh = new Mesh(new BoxGeometry(), original);
    const clone = vi.spyOn(shared, "clone");
    const restore = isolateCharacterMask([mesh], [{ mesh, slots: new Set([0]) }]);
    // Same objects, so three.js sorts the draws (by material id) as in the viewport.
    expect(mesh.material).toBe(original);
    expect(original).toEqual([shared, shared]);
    expect(clone).not.toHaveBeenCalled();
    expect(mode(shared)).toBe("clear");
    expect(drawnMode(mesh, 0)).toBe("draw");
    expect(mode(shared)).toBe("clear");
    expect(drawnMode(mesh, 1)).toBe("clear");
    restore();
    restore();
    expect(mode(shared)).toBe("draw");
    expect(shared.blending).toBe(NormalBlending);
    expect(Object.hasOwn(mesh, "onBeforeRender") || Object.hasOwn(mesh, "onAfterRender")).toBe(false);
  });

  it("draws a whole kept mesh with a material another, held-out draw shares", () => {
    const shared = new Material();
    const eye = new Material();
    const headMaterials = [shared, eye];
    const head = new Mesh(new BoxGeometry(), headMaterials);
    const face = new Mesh(new BoxGeometry(), shared);
    const restore = isolateCharacterMask([head, face], [{ mesh: head, slots: new Set([1]) }, { mesh: face, slots: null }]);
    expect(face.material).toBe(shared);
    expect(head.material).toBe(headMaterials);
    expect(drawnMode(face, null)).toBe("draw");
    expect(drawnMode(head, 0)).toBe("clear");
    expect(drawnMode(head, 1)).toBe("draw");
    // Only meshes that draw a shared material for the part get hooks.
    expect(Object.hasOwn(head, "onBeforeRender")).toBe(false);
    restore();
    expect(mode(shared)).toBe("draw");
    expect(Object.hasOwn(face, "onBeforeRender")).toBe(false);
  });

  it("runs the mesh's own draw hooks around the switch and restores the same functions", () => {
    const shared = new Material();
    const mesh = new Mesh(new BoxGeometry(), [shared, shared]);
    const calls: string[] = [];
    const before = vi.fn(() => { calls.push(`before:${mode(shared)}`); });
    const after = vi.fn(() => { calls.push(`after:${mode(shared)}`); });
    mesh.onBeforeRender = before;
    mesh.onAfterRender = after;
    const restore = isolateCharacterMask([mesh], [{ mesh, slots: new Set([1]) }]);
    expect(drawnMode(mesh, 1)).toBe("draw");
    // Their hooks see the frame's state: held out on the way in and on the way out.
    expect(calls).toEqual(["before:clear", "after:clear"]);
    restore();
    expect(mesh.onBeforeRender).toBe(before);
    expect(mesh.onAfterRender).toBe(after);
  });

  it("hides nothing: a parent that is not kept holds out and its kept child still draws", () => {
    const parentMaterial = new Material();
    const parent = new Mesh(new BoxGeometry(), parentMaterial);
    const group = new Group();
    const child = new Mesh(new BoxGeometry(), new Material());
    parent.add(group);
    group.add(child);
    const restore = isolateCharacterMask([parent, child], [{ mesh: child, slots: null }]);
    expect(parent.visible && child.visible).toBe(true);
    expect(mode(parentMaterial)).toBe("clear");
    expect(mode(child.material as Material)).toBe("draw");
    restore();
    expect(mode(parentMaterial)).toBe("draw");
  });

  it("retains preexisting hidden flags and disabled material writes", () => {
    const kept = new Mesh(new BoxGeometry(), new Material());
    kept.visible = false;
    const hidden = new Mesh(new BoxGeometry(), new Material());
    hidden.visible = false;
    const muted = new Material();
    muted.depthWrite = false;
    muted.colorWrite = false;
    const selected = new Material();
    const mixed = new Mesh(new BoxGeometry(), [muted, selected]);
    const restore = isolateCharacterMask([kept, hidden, mixed], [{ mesh: kept, slots: null }, { mesh: mixed, slots: new Set([1]) }]);
    expect(kept.visible).toBe(false);
    expect(hidden.visible).toBe(false);
    restore();
    expect(kept.visible).toBe(false);
    expect(hidden.visible).toBe(false);
    expect(muted.depthWrite).toBe(false);
    expect(muted.colorWrite).toBe(false);
    expect(mode(muted)).toBe("draw");
  });

  it("merges repeated slot targets and lets a whole-mesh target win", () => {
    const materials = [new Material(), new Material(), new Material()];
    const mesh = new Mesh(new BoxGeometry(), materials);
    const restore = isolateCharacterMask([mesh], [{ mesh, slots: new Set([0]) }, { mesh, slots: new Set([1]) }]);
    expect(materials.map(mode)).toEqual(["draw", "draw", "clear"]);
    restore();
    const whole = isolateCharacterMask([mesh], [{ mesh, slots: new Set([0]) }, { mesh, slots: null }, { mesh, slots: new Set([2]) }]);
    expect(materials.map(mode)).toEqual(["draw", "draw", "draw"]);
    expect(mesh.material).toBe(materials);
    whole();
  });

  it("holds a shared material out once across repeated unselected slots and supports reuse", () => {
    const shared = new Material();
    const eye = new Material();
    const materials = [shared, shared, eye];
    const mesh = new Mesh(new BoxGeometry(), materials);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const restore = isolateCharacterMask([mesh], [{ mesh, slots: new Set([2]) }]);
      expect(mode(shared)).toBe("clear");
      restore();
      expect(mode(shared)).toBe("draw");
      expect(shared.blending).toBe(NormalBlending);
      expect(mesh.material).toBe(materials);
    }
  });

  it("restores a scope when the synchronous caller fails", () => {
    const shared = new Material();
    const original = [shared, shared];
    const mesh = new Mesh(new BoxGeometry(), original);
    expect(() => {
      const restore = isolateCharacterMask([mesh], [{ mesh, slots: new Set([0]) }]);
      try { throw new Error("render failed"); } finally { restore(); }
    }).toThrow("render failed");
    expect(mesh.material).toBe(original);
    expect(mode(shared)).toBe("draw");
    expect(Object.hasOwn(mesh, "onBeforeRender")).toBe(false);
  });
});
