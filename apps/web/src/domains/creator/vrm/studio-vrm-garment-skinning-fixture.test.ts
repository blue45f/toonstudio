import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";

import { findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { buildStudioVrmSkinnedGarment, disposeStudioVrmSkinnedGarment } from "./studio-vrm-skinned-garment";
import { buildGarmentParts, type WardrobeMetrics } from "./studio-vrm-wardrobe";
import { measureStudioVrmWardrobeMetrics } from "./StudioVrmWardrobePropsProjection";

async function loadFixtureVrm(filename: string): Promise<VRM> {
  (globalThis as unknown as { self: typeof globalThis }).self = globalThis;
  const bytes = readFileSync(join(process.cwd(), "apps/web/public/vrm", filename));
  const loader = new GLTFLoader();
  // 소매 변형만 측정하므로 브라우저 이미지 디코더 없이 재질을 읽는다.
  loader.register(() => ({ name: "fixture-no-texture-decode", loadTexture: async () => new THREE.Texture() }));
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, "");
  const vrm = gltf.userData.vrm as VRM;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  vrm.humanoid.resetNormalizedPose();
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  return vrm;
}

function mountSleeves(vrm: VRM, metrics: WardrobeMetrics, item: string, fit = 1) {
  const slot = item === "cardigan" ? "outer" : "top";
  const parts = buildGarmentParts(item, metrics, fit);
  const materials = parts.map(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const { surface } = buildStudioVrmSkinnedGarment({
    name: "wardrobe:" + slot + ":" + item, root: vrm.scene, parts, materials,
    resolveBone: name => vrm.humanoid.getRawBoneNode(name),
  });
  if (!surface) throw new Error(item + " 소매 메시를 생성하지 못했습니다.");
  vrm.scene.add(surface.mesh);
  return {
    mesh: surface.mesh,
    sleeveIndex: (bone: string) => parts.findIndex(part => part.bone === bone && part.skinMode === "set-in-sleeve"),
    forearmIndex: (bone: string) => parts.findIndex(part => part.bone === bone && part.shape.kind === "cylinder"),
    dispose() {
      surface.mesh.removeFromParent();
      disposeStudioVrmSkinnedGarment(surface);
      materials.forEach(material => material.dispose());
    },
  };
}

it("루미의 긴팔과 반팔 소매산 법선은 양 끝과 UV 이음매에서도 두 표면 접선에 수직이다", async () => {
  const vrm = await loadFixtureVrm("sample.vrm");
  const metrics = measureStudioVrmWardrobeMetrics(vrm);
  try {
    for (const item of ["sweater", "cardigan", "tshirt", "dress"]) {
      const layer = mountSleeves(vrm, metrics, item);
      try {
        const { geometry, skeleton } = layer.mesh;
        const position = geometry.getAttribute("position"), normal = geometry.getAttribute("normal");
        const weight = geometry.getAttribute("skinWeight"), bone = geometry.getAttribute("skinIndex");
        const point = (i: number) => new THREE.Vector3().fromBufferAttribute(position, i);
        const direction = (i: number) => new THREE.Vector3().fromBufferAttribute(normal, i);
        for (const arm of ["leftUpperArm", "rightUpperArm"] as const) {
          const upper = vrm.humanoid.getRawBoneNode(arm);
          const group = geometry.groups.find(g => g.materialIndex === layer.sleeveIndex(arm));
          if (!upper || !group || !geometry.index) throw new Error(item + " 위팔이 없습니다.");
          const first = geometry.index.getX(group.start);
          // 소매산 세 단면과 그 다음 단면. 원피스는 네 번째 단면이 바로 소맷단이다.
          const last = group.count / (32 * 6);
          expect(last).toBeGreaterThanOrEqual(3);
          for (let level = 0; level <= 3; level++) {
            const start = first + level * 33;
            const center = new THREE.Vector3();
            for (let i = 0; i < 32; i++) center.add(point(start + i));
            center.divideScalar(32);
            expect(direction(start).distanceTo(direction(start + 32))).toBeLessThan(1e-6);
            const cap = 1 - THREE.MathUtils.smoothstep(level / 8, 0, 0.3);
            let error = 0;
            for (let i = 0; i < 32; i++) {
              const vertex = start + i, n = direction(vertex);
              const along = point(level === last ? vertex : vertex + 33).sub(point(level ? vertex - 33 : vertex)).normalize();
              const around = point(start + (i + 1) % 32).sub(point(start + (i + 31) % 32)).normalize();
              error = Math.max(error, Math.abs(n.dot(along)), Math.abs(n.dot(around)), Math.abs(n.length() - 1));
              expect(n.dot(point(vertex).sub(center))).toBeGreaterThan(0);
              let armWeight = 0;
              for (let k = 0; k < 4; k++) {
                if (skeleton.bones[bone.getComponent(vertex, k)] === upper) armWeight += weight.getComponent(vertex, k);
              }
              expect(armWeight).toBeCloseTo(1 - 0.84 * cap, 6);
            }
            // 월드 높이에서 몇 ㎜ 간격인 점을 Float32로 저장한 뒤 차분한 오차만 허용한다.
            expect(error, [item, arm, level].join(" ")).toBeLessThan(5e-5);
          }
        }
      } finally {
        layer.dispose();
      }
    }
  } finally {
    VRMUtils.deepDispose(vrm.scene);
  }
});

// 광선마다 전체 캐릭터를 다시 스키닝하지 않도록 해당 재질의 현재 삼각형만 한 번 읽는다.
function posedTriangles(mesh: THREE.SkinnedMesh, materialIndex: number) {
  const { groups, index } = mesh.geometry;
  const count = index?.count ?? mesh.geometry.getAttribute("position").count;
  const triangles: THREE.Triangle[] = [];
  const points: THREE.Vector3[] = [];
  const point = (offset: number) => {
    const i = index?.getX(offset) ?? offset;
    return points[i] ??= mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
  };
  for (const group of groups.length ? groups : [{ start: 0, count, materialIndex: 0 }]) {
    if ((group.materialIndex ?? 0) !== materialIndex) continue;
    for (let i = group.start; i < group.start + group.count; i += 3) {
      triangles.push(new THREE.Triangle(point(i), point(i + 1), point(i + 2)));
    }
  }
  return triangles;
}

function firstRadius(ray: THREE.Ray, triangles: THREE.Triangle[]) {
  const hit = new THREE.Vector3();
  let radius = Infinity;
  for (const { a, b, c } of triangles) {
    if (ray.intersectTriangle(a, b, c, false, hit)) radius = Math.min(radius, hit.distanceTo(ray.origin));
  }
  return radius;
}

function posedSkin(vrm: VRM) {
  const skin: THREE.Triangle[] = [];
  vrm.scene.traverse(node => {
    if (!(node instanceof THREE.SkinnedMesh)) return;
    const materials: THREE.Material[] = Array.isArray(node.material) ? node.material : [node.material];
    const index = materials.findIndex(material => material.name === "Body_00_SKIN");
    if (index >= 0) skin.push(...posedTriangles(node, index));
  });
  expect(skin.length).toBeGreaterThan(0);
  return skin;
}

it.each([["xp_victory", 1.1], ["cheer", 1.4], ["think", 1.1]] as const)(
  "루미의 %s 자세에서 스웨터 품 %s 소매가 관절 바깥의 피부를 덮는다", async (id, fit) => {
    const vrm = await loadFixtureVrm("sample.vrm");
    const sweater = mountSleeves(vrm, measureStudioVrmWardrobeMetrics(vrm), "sweater", fit);
    try {
      const preset = findPoseById(id);
      if (!preset) throw new Error(id + " 자세 누락");
      const bones = retargetStudioVrmPresetPose(vrm, preset.bones);
      applyPoserVisualState(vrm, { bones: fitStudioVrmPresetToBody(vrm, preset, { bones }) });
      for (let frame = 0; frame < 2; frame++) {
        vrm.update(0);
        vrm.scene.updateMatrixWorld(true);
      }
      const skin = posedSkin(vrm);
      const check = (ray: THREE.Ray, cloth: THREE.Triangle[], label: string) => {
        const body = firstRadius(ray, skin), sleeve = firstRadius(ray, cloth);
        expect(Number.isFinite(body + sleeve), label).toBe(true);
        expect(body, label).toBeGreaterThan(0.015);
        expect(sleeve - body, label).toBeGreaterThan(0.001);
      };
      if (id === "think") {
        // 루미는 팔꿈치 뒤쪽 피부를 아래팔 각도의 절반만큼 회전하는 보조 본에 고정했다.
        const roll = vrm.scene.getObjectByName("J_Roll_R_Elbow");
        if (!(roll instanceof THREE.Bone)) throw new Error("오른팔 팔꿈치 보조 본 누락");
        const sleeve = [
          ...posedTriangles(sweater.mesh, sweater.sleeveIndex("rightUpperArm")),
          ...posedTriangles(sweater.mesh, sweater.forearmIndex("rightLowerArm")),
        ];
        const origin = roll.getWorldPosition(new THREE.Vector3());
        for (const y of [-0.2, 0, 0.2]) {
          const towardTip = new THREE.Vector3(0, y, -1).transformDirection(roll.matrixWorld);
          check(new THREE.Ray(origin, towardTip), sleeve, "오른쪽 팔꿈치 " + y);
        }
      } else {
        // 기존 위팔 검사(12.5%부터)보다 안쪽인 관절 바로 뒤를 양쪽에서 잰다.
        for (const side of ["left", "right"] as const) {
          const a = vrm.humanoid.getRawBoneNode(`${side}UpperArm`)?.getWorldPosition(new THREE.Vector3());
          const b = vrm.humanoid.getRawBoneNode(`${side}LowerArm`)?.getWorldPosition(new THREE.Vector3());
          if (!a || !b) throw new Error(side + " 위팔 누락");
          const axis = b.clone().sub(a).normalize();
          const rear = new THREE.Vector3(0, side === "left" ? 1 : -1, 0).cross(axis).normalize();
          const sleeve = posedTriangles(sweater.mesh, sweater.sleeveIndex(`${side}UpperArm`));
          for (const t of [0, 0.04, 0.08]) {
            check(new THREE.Ray(a.clone().lerp(b, t), rear), sleeve, side + " 어깨 뒤 " + t);
          }
        }
      }
    } finally {
      sweater.dispose();
      VRMUtils.deepDispose(vrm.scene);
    }
  },
);

it("팔꿈치와 이름·위치가 같은 소품 본은 제외하고 원본 보조 본의 영향은 굽힘 구간에만 남긴다", async () => {
  const vrm = await loadFixtureVrm("sample.vrm");
  const metrics = measureStudioVrmWardrobeMetrics(vrm);
  const upper = vrm.humanoid.getRawBoneNode("rightUpperArm");
  const lower = vrm.humanoid.getRawBoneNode("rightLowerArm");
  const left = vrm.scene.getObjectByName("J_Roll_L_Elbow"), right = vrm.scene.getObjectByName("J_Roll_R_Elbow");
  if (!(upper instanceof THREE.Bone && lower instanceof THREE.Bone && left instanceof THREE.Bone && right instanceof THREE.Bone)) {
    throw new Error("루미 팔꿈치 리그 누락");
  }
  // 오른팔에서는 원본 보조 본을 관절 밖으로 옮기고, 원래 위치에 같은 이름의 소품 본을 놓는다.
  const decoration = new THREE.Bone();
  decoration.name = right.name;
  decoration.position.copy(right.position);
  right.position.z += 0.05;
  upper.add(decoration);
  const prop = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  prop.name = "prop:armband";
  vrm.scene.add(prop);
  vrm.scene.updateMatrixWorld(true);
  prop.bind(new THREE.Skeleton([upper, lower, decoration]));
  const sweater = mountSleeves(vrm, metrics, "sweater");
  try {
    const { skeleton, geometry } = sweater.mesh;
    expect(skeleton.bones.includes(right)).toBe(false);
    expect(skeleton.bones.includes(decoration)).toBe(false);
    const roll = skeleton.bones.indexOf(left);
    expect(roll).toBeGreaterThanOrEqual(0);
    const indices = geometry.getAttribute("skinIndex"), weights = geometry.getAttribute("skinWeight");
    let count = 0;
    for (let i = 0; i < indices.count; i++) {
      const slots = [0, 1, 2, 3].map(slot => indices.getComponent(i, slot));
      if (!slots.includes(roll)) continue;
      count++;
      const shares = slots.map((_, slot) => weights.getComponent(i, slot));
      expect(shares).toEqual([...shares].sort((a, b) => b - a));
      expect(shares.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 6);
    }
    expect(count).toBe(3 * 33);
  } finally {
    sweater.dispose();
    prop.skeleton.dispose();
    VRMUtils.deepDispose(vrm.scene);
  }
});

it("루미의 단독 스웨터와 가디건을 같은 자세로 입혀 위팔 네 곳의 16방향 여유를 비교한다", async context => {
  const vrm = await loadFixtureVrm("sample.vrm");
  const metrics = measureStudioVrmWardrobeMetrics(vrm);
  const sweater = mountSleeves(vrm, metrics, "sweater");
  const cardigan = mountSleeves(vrm, metrics, "cardigan");
  const report: string[] = [];
  try {
    for (const [drop, forward] of [[0, 0], [1.22, 0], [0.12, 1.1], [-0.72, 0]] as const) {
      for (const side of ["left", "right"] as const) {
        const arm = vrm.humanoid.getNormalizedBoneNode(side === "left" ? "leftUpperArm" : "rightUpperArm");
        if (!arm) throw new Error("위팔 관절 누락");
        const sign = side === "left" ? -1 : 1;
        arm.rotation.set(0, sign * forward, sign * drop);
      }
      // 팔꿈치를 겨냥하는 루미의 어깨 보조 본도 같은 자세에 놓고 잰다.
      for (let frame = 0; frame < 2; frame++) {
        vrm.update(0);
        vrm.scene.updateMatrixWorld(true);
      }
      const skin = posedSkin(vrm);
      for (const [arm, elbow] of [["leftUpperArm", "leftLowerArm"], ["rightUpperArm", "rightLowerArm"]] as const) {
        const a = vrm.humanoid.getRawBoneNode(arm)?.getWorldPosition(new THREE.Vector3());
        const b = vrm.humanoid.getRawBoneNode(elbow)?.getWorldPosition(new THREE.Vector3());
        if (!a || !b) throw new Error("위팔 측정 축 누락");
        const axis = b.clone().sub(a).normalize();
        const armLimit = a.distanceTo(b) * 0.45;
        const across = new THREE.Vector3(0, 1, 0).cross(axis).normalize();
        const inner = posedTriangles(sweater.mesh, sweater.sleeveIndex(arm));
        const outer = posedTriangles(cardigan.mesh, cardigan.sleeveIndex(arm));
        for (const t of [0.125, 0.2, 0.25, 0.32]) {
          const label = [arm, drop, forward, t].join(" ");
          let gap = Infinity, sweaterEase = Infinity, cardiganEase = Infinity, samples = 0;
          const origin = a.clone().lerp(b, t);
          for (let i = 0; i < 16; i++) {
            const ray = new THREE.Ray(origin, across.clone().applyAxisAngle(axis, i * Math.PI / 8));
            const knit = firstRadius(ray, inner), jacket = firstRadius(ray, outer);
            expect(Number.isFinite(knit + jacket), label + " 방향 " + i).toBe(true);
            gap = Math.min(gap, jacket - knit);
            // 원본 옷 아래 피부가 비어 있으면 먼 몸통의 반대쪽 면을 위팔로 세지 않는다.
            const body = firstRadius(ray, skin);
            if (body > armLimit) continue;
            samples++;
            sweaterEase = Math.min(sweaterEase, knit - body);
            cardiganEase = Math.min(cardiganEase, jacket - body);
          }
          expect(gap, label).toBeGreaterThan(0);
          const mm = (value: number) => (value * 1000).toFixed(2);
          const ease = samples ? mm(sweaterEase) + "/" + mm(cardiganEase) : "피부 표본 없음";
          report.push(label + " 소매 차이 " + mm(gap) + "㎜, 피부 여유 " + ease + " (" + samples + "/16)");
        }
      }
    }
    await context.annotate("위팔·내림·전방·길이 비율별 최솟값 (스웨터/가디건, ㎜)\n" + report.join("\n"));
  } finally {
    sweater.dispose();
    cardigan.dispose();
    VRMUtils.deepDispose(vrm.scene);
  }
});

// 재배포가 허용된 CC0 시부를 사용한다. VRoidPreset의 AvatarSample_B는 LICENSES.md에 따라 제외했다.
it.each(["sample.vrm", "Sendagaya_Shibu.vrm"])("%s에서 팔을 내리면 반팔 소매 전체가 위팔을 따른다", async (filename) => {
  const vrm = await loadFixtureVrm(filename);
  const metrics = measureStudioVrmWardrobeMetrics(vrm);
  const parts = buildGarmentParts("tshirt", metrics, 1).filter((part) => (
    part.bone === "leftUpperArm" || part.bone === "rightUpperArm"
  ));
  expect(parts).toHaveLength(2);
  const materials = parts.map(() => new THREE.MeshBasicMaterial());
  const built = buildStudioVrmSkinnedGarment({
    name: "fixture-short-sleeves", root: vrm.scene, parts, materials,
    resolveBone: (bone) => vrm.humanoid.getRawBoneNode(bone),
  });
  expect(built.ok).toBe(true);
  const surface = built.surface!;
  const mesh = surface.mesh;
  vrm.scene.add(mesh);
  vrm.scene.updateMatrixWorld(true);
  const vertices = mesh.geometry.groups.map((group) => {
    const arm = vrm.humanoid.getRawBoneNode(parts[group.materialIndex!].bone)!;
    const indices = new Set<number>();
    for (let i = group.start; i < group.start + group.count; i += 1) indices.add(mesh.geometry.index!.getX(i));
    return [...indices].map((index) => ({
      index, arm,
      local: arm.worldToLocal(mesh.getVertexPosition(index, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld)),
    }));
  }).flat();
  for (const angle of [0.6, 1.25, 0]) {
    vrm.humanoid.getNormalizedBoneNode("leftUpperArm")!.rotation.z = -angle;
    vrm.humanoid.getNormalizedBoneNode("rightUpperArm")!.rotation.z = angle;
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    mesh.skeleton.update();
    for (const { index, arm, local } of vertices) {
      const actual = mesh.getVertexPosition(index, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
      const expected = arm.localToWorld(local.clone());
      expect(actual.distanceTo(expected), `${filename}: vertex ${index}, arm angle ${angle}`).toBeLessThan(1e-5);
    }
  }
  disposeStudioVrmSkinnedGarment(surface);
  materials.forEach((material) => material.dispose());
  VRMUtils.deepDispose(vrm.scene);
});

it.each(["sample.vrm", "Sendagaya_Shino.vrm"])("%s에서 팔꿈치를 접고 손목을 돌려도 긴팔 소매가 팔에서 벗어나지 않는다", async (filename) => {
  const vrm = await loadFixtureVrm(filename);
  const metrics = measureStudioVrmWardrobeMetrics(vrm);
  for (const item of ["shirt", "blazer"] as const) {
    vrm.humanoid.resetNormalizedPose();
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    const parts = buildGarmentParts(item, metrics, 1);
    const materials = parts.map(() => new THREE.MeshBasicMaterial());
    const built = buildStudioVrmSkinnedGarment({
      name: item === "shirt" ? "wardrobe:top:shirt" : "wardrobe:outer:blazer",
      root: vrm.scene, parts, materials, resolveBone: (name) => vrm.humanoid.getRawBoneNode(name),
    });
    if (!built.surface) throw new Error(`${item} 소매 메시를 생성하지 못했습니다`);
    const mesh = built.surface.mesh;
    vrm.scene.add(mesh);
    vrm.scene.updateMatrixWorld(true);
    const index = mesh.geometry.index;
    if (!index) throw new Error("소매 인덱스가 없습니다");
    const samples: { index: number; bone: THREE.Object3D; local: THREE.Vector3 }[] = [];
    for (const side of ["left", "right"] as const) {
      for (const [boneName, endName, from, to] of [
        [`${side}UpperArm`, `${side}LowerArm`, 0.48, 0.70],
        [`${side}LowerArm`, `${side}Hand`, 0.65, 0.96],
      ] as const) {
        const bone = vrm.humanoid.getRawBoneNode(boneName);
        const end = vrm.humanoid.getRawBoneNode(endName);
        const group = mesh.geometry.groups.find((candidate) => parts[candidate.materialIndex ?? -1]?.bone === boneName);
        if (!bone || !end || !group) throw new Error(`${item}에 ${boneName} 소매가 없습니다`);
        const origin = bone.getWorldPosition(new THREE.Vector3());
        const axis = end.getWorldPosition(new THREE.Vector3()).sub(origin);
        const vertices = new Set<number>();
        for (let i = group.start; i < group.start + group.count; i++) vertices.add(index.getX(i));
        const before = samples.length;
        for (const vertex of vertices) {
          const world = mesh.localToWorld(mesh.getVertexPosition(vertex, new THREE.Vector3()));
          const alongArm = world.clone().sub(origin).dot(axis) / axis.lengthSq();
          if (alongArm >= from && alongArm <= to) samples.push({ index: vertex, bone, local: bone.worldToLocal(world) });
        }
        expect(samples.length).toBeGreaterThan(before);
      }
    }
    for (const bend of [Math.PI / 2, 2.2, 0]) {
      for (const side of ["left", "right"] as const) {
        const elbow = vrm.humanoid.getNormalizedBoneNode(`${side}LowerArm`);
        const hand = vrm.humanoid.getNormalizedBoneNode(`${side}Hand`);
        if (!elbow || !hand) throw new Error(`${side} 팔 리그가 없습니다`);
        elbow.rotation.y = side === "left" ? bend : -bend;
        hand.rotation.z = bend * 0.5;
      }
      vrm.update(0);
      vrm.scene.updateMatrixWorld(true);
      let maximumDrift = 0;
      for (const sample of samples) {
        const actual = mesh.localToWorld(mesh.getVertexPosition(sample.index, new THREE.Vector3()));
        maximumDrift = Math.max(maximumDrift, actual.distanceTo(sample.bone.localToWorld(sample.local.clone())));
      }
      expect(maximumDrift, `${item}, 팔꿈치 각도 ${bend}`).toBeLessThan(0.003);
    }
    mesh.removeFromParent();
    disposeStudioVrmSkinnedGarment(built.surface);
    materials.forEach((material) => material.dispose());
  }
  VRMUtils.deepDispose(vrm.scene);
});

it.each(["sample.vrm", "Sendagaya_Shino.vrm"])("%s 셔츠 위의 가디건은 팔을 내리거나 굽혀도 소매를 덮는다", async filename => {
  const vrm = await loadFixtureVrm(filename);
  const metrics = measureStudioVrmWardrobeMetrics(vrm);
  function sew(item: "shirt" | "cardigan") {
    const parts = buildGarmentParts(item, metrics, 1);
    const materials = parts.map(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const { surface } = buildStudioVrmSkinnedGarment({
      name: item === "shirt" ? "wardrobe:top:shirt" : "wardrobe:outer:cardigan",
      root: vrm.scene, parts, materials, resolveBone: name => vrm.humanoid.getRawBoneNode(name),
    });
    if (!surface) throw new Error(`${item} 소매 메시를 생성하지 못했습니다.`);
    vrm.scene.add(surface.mesh);
    return { surface, parts, materials };
  }
  const shirt = sew("shirt"), cardigan = sew("cardigan");
  const ray = new THREE.Raycaster();
  function radius(layer: ReturnType<typeof sew>, bone: string) {
    const hit = ray.intersectObject(layer.surface.mesh, false).find(({ face }) => {
      const part = face && layer.parts[face.materialIndex];
      return part && part.bone === bone && part.shape.kind === "cylinder";
    });
    if (!hit) throw new Error(`${bone}의 소매 단면이 열려 있습니다.`);
    return hit.distance;
  }
  try {
    for (const [arm, bend] of [[0, 0], [1.22, 0], [1.2, Math.PI / 2], [0.16, 2.2]] as const) {
      for (const side of ["left", "right"] as const) {
        const sign = side === "left" ? 1 : -1;
        vrm.humanoid.getNormalizedBoneNode(`${side}UpperArm`)!.rotation.z = -sign * arm;
        vrm.humanoid.getNormalizedBoneNode(`${side}LowerArm`)!.rotation.y = sign * bend;
      }
      vrm.update(0);
      vrm.scene.updateMatrixWorld(true);
      for (const layer of [shirt, cardigan]) layer.surface.mesh.computeBoundingSphere();
      for (const side of ["left", "right"] as const) {
        for (const [start, end, stops] of [
          [`${side}UpperArm`, `${side}LowerArm`, [0.32, 0.54, 0.7]],
          [`${side}LowerArm`, `${side}Hand`, [0.34, 0.63, 0.84]],
        ] as const) {
          const a = vrm.humanoid.getRawBoneNode(start)!.getWorldPosition(new THREE.Vector3());
          const b = vrm.humanoid.getRawBoneNode(end)!.getWorldPosition(new THREE.Vector3());
          const axis = b.clone().sub(a).normalize();
          const normal = new THREE.Vector3(0, 1, 0).cross(axis).normalize();
          const tangent = axis.clone().cross(normal);
          let gap = Infinity;
          for (const along of stops) {
            const origin = a.clone().lerp(b, along);
            for (const direction of [normal, tangent, normal.clone().negate(), tangent.clone().negate()]) {
              ray.set(origin, direction);
              gap = Math.min(gap, radius(cardigan, start) - radius(shirt, start));
            }
          }
          expect(gap, `${start}, 팔 ${arm}, 팔꿈치 ${bend}`).toBeGreaterThan(0.003);
        }
      }
    }
  } finally {
    for (const { surface, materials } of [shirt, cardigan]) {
      surface.mesh.removeFromParent();
      disposeStudioVrmSkinnedGarment(surface);
      materials.forEach(material => material.dispose());
    }
    VRMUtils.deepDispose(vrm.scene);
  }
});

it.each(["sample.vrm", "Sendagaya_Shino.vrm"])("%s의 반팔과 겉소매가 포즈를 바꿔도 어깨 중심과 굽힘을 공유한다", async filename => {
  const vrm = await loadFixtureVrm(filename);
  const metrics = measureStudioVrmWardrobeMetrics(vrm);
  function mount(itemId: string) {
    const outer = itemId === "cardigan";
    const neighbor = { itemId: outer ? "tshirt" : "cardigan", effectiveFit: 1 };
    const parts = buildGarmentParts(itemId, metrics, 1, neighbor);
    const materials = parts.map(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const { surface } = buildStudioVrmSkinnedGarment({
      name: `wardrobe:${outer ? "outer" : "top"}:${itemId}`,
      root: vrm.scene, parts, materials, resolveBone: name => vrm.humanoid.getRawBoneNode(name),
    });
    if (!surface) throw new Error(`${itemId} 의상 생성 실패`);
    const { mesh } = surface;
    vrm.scene.add(mesh);
    function ring(bone: "leftUpperArm" | "rightUpperArm", level: number) {
      const { groups, index } = mesh.geometry;
      const group = groups.find(({ materialIndex }) => materialIndex !== undefined
        && parts[materialIndex]?.bone === bone && parts[materialIndex]?.shape.kind === "cylinder");
      if (!index || !group) throw new Error("위팔 단면 누락");
      // 한 바퀴는 이음매 한 점이 중복되는 32구간이다. 가슴·팔의 혼합 비율이 같은 단면끼리 비교한다.
      const start = index.getX(group.start) + level * 33;
      const center = new THREE.Vector3();
      const points = Array.from({ length: 32 }, (_, i) => mesh.getVertexPosition(start + i, new THREE.Vector3()));
      for (const point of points) center.add(point);
      center.divideScalar(points.length);
      const radii = points.map(point => point.distanceTo(center));
      return { center, radius: radii.reduce((sum, r) => sum + r, 0) / radii.length };
    }
    return { surface, materials, ring, itemId };
  }
  const outer = mount("cardigan");
  const layers = ["tshirt", "sailor", "scrubs", "dress"].map(mount);
  try {
    for (const arm of [0, 0.6, 1.25]) {
      for (const side of ["left", "right"] as const) {
        const joint = vrm.humanoid.getNormalizedBoneNode(`${side}UpperArm`);
        if (!joint) throw new Error("위팔 본 누락");
        joint.rotation.z = side === "left" ? -arm : arm;
      }
      vrm.update(0);
      vrm.scene.updateMatrixWorld(true);
      for (const bone of ["leftUpperArm", "rightUpperArm"] as const) {
        for (const level of [0, 1, 2]) {
          const jacket = outer.ring(bone, level);
          for (const layer of layers) {
            const sleeve = layer.ring(bone, level);
            const label = `${layer.itemId} ${bone} ${arm}rad 단면 ${level}`;
            expect(sleeve.center.distanceTo(jacket.center), label).toBeLessThan(0.00001);
            expect(jacket.radius - sleeve.radius, label).toBeGreaterThan(0.001);
          }
        }
      }
    }
  } finally {
    for (const { surface, materials } of [outer, ...layers]) {
      surface.mesh.removeFromParent();
      disposeStudioVrmSkinnedGarment(surface);
      materials.forEach(material => material.dispose());
    }
    VRMUtils.deepDispose(vrm.scene);
  }
});
