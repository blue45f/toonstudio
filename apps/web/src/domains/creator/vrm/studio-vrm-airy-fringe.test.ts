import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { HAIR_COMBINATIONS, hairCombinationPlan } from "../character-platform/sculpt-workspace/character-hair-combinations";
import fixture from "./__fixtures__/studio-vrm-head-profiles.json";
import { mergeStudioVrmAuthoredHairGeometry } from "./studio-vrm-authored-hair-geometry";
import { buildAvatarForgeHairParts, type AvatarForgeHairParams, type AvatarForgeHairPart } from "./studio-vrm-avatar-forge";
import {
  addAvatarForgeHairParts, disposeAvatarForgeObject, expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts,
} from "./studio-vrm-avatar-forge-hair-object";
import { fitStudioVrmGeneratedHairLock, shapeGeneratedLock } from "./studio-vrm-generated-hair-lock-fit";
import { eulerXyzMatrix, FULL_UV_RECT, SurfaceBuilder } from "./studio-vrm-humanoid-mesh-geometry";
import { resolveStudioVrmHeadFit, type StudioVrmHeadFit, type StudioVrmHeadFitInput } from "./studio-vrm-head-fit";

function preset(id: string) {
  const combination = HAIR_COMBINATIONS.find(item => item.id === id);
  if (!combination) throw new Error("헤어 조합 누락 " + id);
  return hairCombinationPlan(combination).preview;
}

function fitOf(id: string): StudioVrmHeadFit {
  const input = fixture.models.find(model => model.id === id);
  if (!input) throw new Error("두상 측정값 누락 " + id);
  return resolveStudioVrmHeadFit(input as unknown as StudioVrmHeadFitInput);
}

function strands(hair: AvatarForgeHairParams, fit: StudioVrmHeadFit) {
  return fitAvatarForgeHairParts(buildAvatarForgeHairParts(hair, expandAvatarForgeHairPartsForRender), fit);
}

function generatedSurface(part: AvatarForgeHairPart, fit: StudioVrmHeadFit) {
  const transform = {
    translation: [fit.radiusX * part.position[0] / 0.56, fit.center[1] + fit.radiusY * (part.position[1] - 0.18) / 0.46,
      fit.radiusZ * (part.position[2] - 0.015) / 0.54] as const,
    rotation: eulerXyzMatrix(...part.rotation),
    scale: [fit.radiusX * part.scale[0] / 0.56, fit.radiusY * part.scale[1] / 0.46, fit.radiusZ * part.scale[2] / 0.54] as const,
  };
  const generated = fitStudioVrmGeneratedHairLock(part, transform, fit, true);
  if (!generated) throw new Error("내보내는 헤어가 없습니다.");
  const surface = new SurfaceBuilder();
  generated.write(surface, () => [[0, 1]], FULL_UV_RECT);
  return surface;
}

// 정면에서 이마 폭 1.36배를 가로질러 피부가 드러나는 부분을 센다. 뒷머리는 광선 범위에서 제외한다.
function openings(mesh: THREE.Mesh, fit: StudioVrmHeadFit, y: number) {
  const { center: [cx, cy, cz], radiusX, radiusY, radiusZ, frontSign } = fit;
  const ray = new THREE.Raycaster(
    new THREE.Vector3(0, cy + y * radiusY, cz + frontSign * 2 * radiusZ),
    new THREE.Vector3(0, 0, -frontSign), 0, 1.85 * radiusZ,
  );
  return Array.from({ length: 61 }, (_, i) => {
    ray.ray.origin.x = cx + 0.68 * radiusX * (i - 30) / 30;
    return ray.intersectObject(mesh, false).length === 0;
  });
}

describe("시스루 단발의 앞머리와 귀 주변", () => {
  it.each(["sample-vrm", "shion"])("%s 메시에서 정수리와 귀를 가리고 이마와 눈은 드러낸다", id => {
    const fit = fitOf(id);
    const group = new THREE.Group();
    const probe = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    try {
      const result = addAvatarForgeHairParts(group, preset("bob"), fit);
      if (!result) throw new Error("시스루 단발을 만들 수 없습니다.");
      const { geometry } = result.mesh;
      expect(geometry.getAttribute("position").count).toBeLessThanOrEqual(12_889);
      expect(geometry.index!.count / 3).toBeLessThanOrEqual(25_504);
      const mesh = new THREE.Mesh(geometry, probe);
      const gap = openings(mesh, fit, 0.24);
      const count = gap.filter(Boolean).length;
      expect(count).toBeGreaterThan(5);
      expect(count).toBeLessThan(32);
      expect(gap.filter((open, i) => open && !gap[i - 1]).length).toBeGreaterThanOrEqual(3);
      expect(openings(mesh, fit, 0.42)).not.toContain(true);
      const eye = (fit.eyeCenter[1] - fit.center[1]) / fit.radiusY;
      expect(openings(mesh, fit, eye).slice(7, -7)).not.toContain(false);

      // 루미의 귀 가장자리는 두상 반경의 1.062배까지 돌출한다.
      const { center: [cx, cy, cz], radiusX, radiusY, radiusZ, frontSign } = fit;
      for (const side of [-1, 1]) {
        const ray = new THREE.Raycaster(
          new THREE.Vector3(cx + 2 * radiusX * side, cy - 0.278 * radiusY, cz - 0.199 * radiusZ * frontSign),
          new THREE.Vector3(-side, 0, 0),
        );
        const outer = ray.intersectObject(mesh, false)[0]!.point.x;
        const extent = Math.abs(outer - cx) / radiusX;
        expect(extent).toBeGreaterThan(1.062);
        expect(extent).toBeLessThan(1.16);

        // 뒤쪽 원근 카메라에서 귀 옆 다발과 뒷머리 사이로 배경이 새지 않는다.
        for (const x of [1.035, 1.055, 1.075]) {
          ray.set(
            new THREE.Vector3(cx, cy - 0.225 * radiusY, cz - 6 * frontSign * radiusZ),
            new THREE.Vector3(x * radiusX * side, 0, 6 * radiusZ * frontSign).normalize(),
          );
          expect(ray.intersectObject(mesh, false).length).toBeGreaterThan(0);
        }
      }
    } finally {
      probe.dispose();
      disposeAvatarForgeObject(group);
    }
  });

  it("앞머리의 끝이 같은 방향으로 늘어지지 않고 관자와 볼의 끝도 서로 엇갈린다", () => {
    const fit = fitOf("sample-vrm");
    const locks = strands(preset("bob"), fit);
    const angles = locks.filter(({ part }) => part.role === "bang").map(({ spine }) => {
      const points = spine!.points;
      const end = points.at(-1)!, start = points.at(-5)!;
      return THREE.MathUtils.radToDeg(Math.atan2(end.x - start.x, start.y - end.y));
    });
    expect(angles).toHaveLength(11);
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(25);
    const tip = (id: string) => locks.find(({ part }) => part.id === id)!.spine!.points.at(-1)!;
    for (const side of ["left", "right"]) {
      const jaw = tip("temple-bridge-" + side);
      const cheek = tip("cheek-wisp-" + side);
      expect(cheek.y - jaw.y).toBeGreaterThan(0.1 * fit.radiusY);
      expect(Math.abs(cheek.x - fit.center[0])).toBeLessThan(Math.abs(jaw.x - fit.center[0]));
    }
  });

  it("앞머리를 최대로 늘리거나 줄여도 렌더 정점이 두상과 이마의 공통 영역을 뚫지 않는다", () => {
    for (const fit of [fitOf("sample-vrm"), fitOf("shion")]) {
      const { center: [cx, cy, cz], radiusX, radiusY, radiusZ, frontSign } = fit;
      for (const change of [
        { fringe: 0.2, strandWidth: 0.68, curl: 0, volume: 0.72 },
        { fringe: 1.35, strandWidth: 1.45, curl: 1, wave: 1, volume: 1.45 },
      ]) {
        const locks = strands({ ...preset("bob"), ...change }, fit).filter(({ part }) => part.role === "bang");
        const fringe = mergeStudioVrmAuthoredHairGeometry(locks)!;
        const vertices = fringe.getAttribute("position");
        let minimumGap = Infinity;
        for (let i = 0; i < vertices.count; i++) {
          const x = (vertices.getX(i) - cx) / radiusX;
          const y = (vertices.getY(i) - cy) / radiusY;
          const z = (vertices.getZ(i) - cz) * frontSign;
          const skin = (fit.faceFront - frontSign * cz) * Math.sqrt(Math.max(0.15, 1 - 0.85 * x * x));
          const skull = radiusZ * Math.sqrt(Math.max(0, 1 - x * x - y * y));
          minimumGap = Math.min(minimumGap, z - Math.min(skin, skull));
        }
        fringe.dispose();
        expect(minimumGap).toBeGreaterThan(0.001);
      }
    }
  });

  it("내보낸 VRM과 작업실의 공통 가닥은 뿌리·중간·끝 폭이 같다", () => {
    const fit = fitOf("sample-vrm");
    const hair = preset("bob");
    const live = strands(hair, fit);
    const sources = buildAvatarForgeHairParts(hair).filter(part => part.sectionCut);
    expect(sources.some(part => part.role === "bang")).toBe(true);
    expect(sources.some(part => part.role === "side")).toBe(true);
    for (const source of sources) {
      const part = shapeGeneratedLock(source);
      const surface = generatedSurface(part, fit);
      const geometry = mergeStudioVrmAuthoredHairGeometry(live.filter(entry => entry.part.id === part.id))!;
      const vertices = geometry.getAttribute("position");
      // 내보내기는 앞뒷면을 한 행씩 번갈아 20구간, 렌더러는 한 면씩 24구간으로 굽는다.
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const row = t * 20 * 18;
        const a = new THREE.Vector3(...surface.positionAt(row));
        const b = new THREE.Vector3(...surface.positionAt(row + 8));
        const i = t * 24 * 9;
        const left = new THREE.Vector3().fromBufferAttribute(vertices, i);
        const right = new THREE.Vector3().fromBufferAttribute(vertices, i + 8);
        expect(left.distanceTo(right), part.id).toBeCloseTo(a.distanceTo(b), 5);
      }
      geometry.dispose();
    }
  });

  it("다른 헤어 조합의 바탕 면과 옆머리에는 시스루 단발 보정이 섞이지 않는다", () => {
    const fit = fitOf("sample-vrm");
    for (const id of ["wave", "crop", "pony", "wolf", "bun"]) {
      const locks = strands(preset(id), fit);
      expect(locks.some(({ part }) => part.sectionCut === "airy-fringe" || part.sectionCut === "tucked-bob"), id).toBe(false);
      const cap = mergeStudioVrmAuthoredHairGeometry(locks.filter(({ part }) => part.role === "cap"))!;
      const merged = mergeStudioVrmAuthoredHairGeometry(locks)!;
      const baseline = cap.getAttribute("position").array;
      expect(merged.getAttribute("position").array.slice(0, baseline.length)).toEqual(baseline);
      cap.dispose();
      merged.dispose();
    }
  });
});

// 목 양옆에서 속머리의 실제 면과 픽셀 조명에 쓰이는 법선을 대조한다.
// Raycaster가 시선을 향해 자동으로 돌린 hit.normal은 뒤집힌 법선을 검출하지 못한다.
function expectInwardNormals(geometry: THREE.BufferGeometry, fit: StudioVrmHeadFit) {
  const { center: [cx, cy, cz], frontSign } = fit;
  const surface = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const ray = new THREE.Raycaster();
  const normals = geometry.getAttribute("normal");
  const normal = new THREE.Vector3(), vertex = new THREE.Vector3();
  try {
    for (const h of [0.32, 0.4, 0.48, 0.56, 0.64, 0.72, 0.8]) {
      for (const x of [-0.64, -0.56, -0.48, -0.4, 0.4, 0.48, 0.56, 0.64]) {
        ray.set(new THREE.Vector3(cx + x * fit.radiusX, cy - h * fit.radiusY, cz), new THREE.Vector3(0, 0, -frontSign));
        const hit = ray.intersectObject(surface, false)[0];
        if (!hit?.face || !hit.barycoord) throw new Error("목 뒤 머리카락이 비었습니다.");
        const { face, barycoord } = hit;
        normal.fromBufferAttribute(normals, face.a).multiplyScalar(barycoord.x);
        normal.addScaledVector(vertex.fromBufferAttribute(normals, face.b), barycoord.y);
        normal.addScaledVector(vertex.fromBufferAttribute(normals, face.c), barycoord.z).normalize();
        expect(normal.dot(face.normal)).toBeGreaterThan(0.9);
        expect(normal.z * frontSign).toBeGreaterThan(0.4);
      }
    }
  } finally {
    surface.material.dispose();
  }
}

it.each(["bob", "wave", "wolf"])("%s 뒷머리 안쪽은 정수리 외피와 반대로 목을 향해 림 조명을 받는다", id => {
  const fit = fitOf("sample-vrm");
  const hair = preset(id);
  for (const frontSign of [1, -1] as const) {
    const head = { ...fit, frontSign };
    const parts = strands(hair, head).filter(entry => entry.part.role === "cap" || entry.drapeLength !== undefined);
    const geometry = mergeStudioVrmAuthoredHairGeometry(parts);
    if (!geometry) throw new Error("뒷머리 누락");
    try { expectInwardNormals(geometry, head); } finally { geometry.dispose(); }
  }

  // 울프컷의 얇은 목덜미 층은 편집기 보충 가닥이다. 공통 뒷머리는 생성 VRM도 같은 방향이다.
  if (id === "wolf") return;
  const source = buildAvatarForgeHairParts(hair).find(part => part.role === "back" && part.primitive === "ellipsoid");
  if (!source) throw new Error("내보낼 뒷머리 누락");
  const { positions, normals, indices } = generatedSurface(shapeGeneratedLock(source, hair.wave), fit).build();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex([...indices]);
  try { expectInwardNormals(geometry, fit); } finally { geometry.dispose(); }
});
