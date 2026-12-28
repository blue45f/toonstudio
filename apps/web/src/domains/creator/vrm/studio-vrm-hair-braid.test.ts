import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";

import { mergeStudioVrmAuthoredHairGeometry } from "./studio-vrm-authored-hair-geometry";
import { applyAvatarForgeHairStyleRecipe, buildAvatarForgeHairParts, createAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { buildGeneratedHairParts } from "./studio-vrm-avatar-forge-hair-layers";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { braidedLinkSurface } from "./studio-vrm-hair-braid";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";

function preview(state: AvatarForgeState, frontSign: 1 | -1) {
  const parts = buildAvatarForgeHairParts(state, expandAvatarForgeHairPartsForRender);
  const fitted = fitAvatarForgeHairParts(parts, {
    source: "mesh", center: [0.012, 0.09, -0.017], radiusX: 0.1, radiusY: 0.13, radiusZ: 0.115,
    frontSign, eyeCenter: [0, 0.06, frontSign * 0.08], faceFront: 0.1,
  });
  const meshes = new Map<string, BufferGeometry>();
  for (const piece of fitted) {
    if (piece.part.role !== "cap" && !piece.part.id.startsWith("braid")) continue;
    const geometry = mergeStudioVrmAuthoredHairGeometry([piece]);
    if (geometry) meshes.set(piece.part.id, geometry);
  }
  return meshes;
}

/** 헤어 아틀라스에서 각 삼각형의 중심이 속한 줄을 찾아 실제 내보내기 표면을 파츠별로 나눈다. */
function generated(state: AvatarForgeState) {
  const parts = buildGeneratedHairParts(state);
  const baked = buildStudioVrmHumanoidMesh(state, 2, "srgb", true);
  const hair = baked.parts.find(mesh => mesh.nodeName === "Hair");
  if (!hair) throw new Error("생성 헤어 누락");
  const meshes = new Map<string, BufferGeometry>();
  for (const { uvs, positions, indices } of hair.primitives) {
    if (!uvs || !indices) throw new Error("헤어 표면 정보 누락");
    const faces = new Map<string, number[]>();
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const row = Math.floor((uvs[2 * a + 1] + uvs[2 * b + 1] + uvs[2 * c + 1]) * parts.length / 3);
      const part = parts[row];
      if (!part || (part.role !== "cap" && !part.id.startsWith("braid"))) continue;
      const group = faces.get(part.id) ?? [];
      group.push(a, b, c);
      faces.set(part.id, group);
    }
    const vertices = new Float32BufferAttribute(positions, 3);
    for (const [id, group] of faces) {
      meshes.set(id, new BufferGeometry().setAttribute("position", vertices).setIndex(group));
    }
  }
  return meshes;
}

function checkContacts(meshes: Map<string, BufferGeometry>, state: AvatarForgeState) {
  const prefixes = state.hair.style === "braid" ? ["braid"] : ["braid-left", "braid-right"];
  const contact = (parent: string, child: string) => {
    const a = meshes.get(parent), b = meshes.get(child);
    if (!a || !b) throw new Error(`헤어 누락 ${parent} → ${child}`);
    expect(new MeshBVH(a).intersectsGeometry(b, new Matrix4()), `${parent} → ${child}`).toBe(true);
  };
  try {
    for (const prefix of prefixes) {
      let previous = `${prefix}-tie`;
      contact("cap", previous);
      const count = [...meshes.keys()].filter(id => id.startsWith(`${prefix}-seg-`)).length;
      expect(count).toBeGreaterThanOrEqual(4);
      for (let i = 0; i < count; i++) {
        const current = `${prefix}-seg-${i}`;
        contact(previous, current);
        previous = current;
      }
    }
  } finally {
    for (const geometry of meshes.values()) geometry.dispose();
  }
}

describe.each(["braid", "twin-braid"] as const)("%s 매듭과 마디의 실제 표면 접촉", style => {
  it.each([
    { tailHeight: 0, length: 1.7, strandWidth: 0.68, backLength: 120, backStrandWidth: 80 },
    { tailHeight: 0.47, length: 1.04, strandWidth: 0.86, backLength: 100, backStrandWidth: 100 },
    { tailHeight: 1, length: 0.55, strandWidth: 1.32, backLength: 80, backStrandWidth: 120 },
  ])("높이 $tailHeight · 길이 $backLength% · 굵기 $backStrandWidth%에서 두상부터 끝까지 연결한다", settings => {
    const state = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), style);
    state.hair = { ...state.hair, ...settings };
    checkContacts(preview(state, 1), state);
    checkContacts(preview(state, -1), state);
    checkContacts(generated(state), state);
  });
});

it("세 가닥의 양 끝을 막고 마디당 삼각형 수를 생성 VRM의 구형 마디 예산 안에 유지한다", () => {
  const state = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), "twin-braid");
  const parts = buildGeneratedHairParts(state).filter(part => part.role === "braid");
  expect(parts.length).toBeGreaterThan(0);
  for (const part of parts) {
    const { positions, indices } = braidedLinkSurface(part);
    expect(indices.length / 3).toBeLessThanOrEqual(20 * (12 - 1) * 2);
    const edges = new Map<string, number>();
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    let volume = 0;
    for (let i = 0; i < indices.length; i += 3) {
      a.fromArray(positions, indices[i] * 3);
      b.fromArray(positions, indices[i + 1] * 3);
      c.fromArray(positions, indices[i + 2] * 3);
      const keys = [a, b, c].map(point => point.toArray().join(","));
      for (const [index, key] of keys.entries()) {
        const edge = [key, keys[(index + 1) % 3]].sort().join("/");
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      }
      volume += a.dot(b.cross(c));
    }
    expect(volume).toBeGreaterThan(0);
    expect(new Set(edges.values())).toEqual(new Set([2]));
  }
});
