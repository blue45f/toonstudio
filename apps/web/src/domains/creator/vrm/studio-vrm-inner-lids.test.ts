import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Box3, BufferAttribute, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, SkinnedMesh, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioBg3dGltfLoader } from "../bg3d/studio-bg3d-gltf-loader";
import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { prepareStudioVrmExpressionContours } from "./studio-vrm-expression-contours";
import { prepareStudioVrmInnerLids } from "./studio-vrm-inner-lids";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";

beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.unstubAllGlobals(); });

function model(file: string) {
  const bundledUrl = "/vrm/toonstudio-hero-v1/" + file + ".vrm";
  const data = Uint8Array.from(readFileSync(join(process.cwd(), "apps/web/public", bundledUrl)));
  return { data, bundledUrl, contentHash: "sha256:" + createHash("sha256").update(data).digest("hex") };
}

function parse(loader: GLTFLoader, data: Uint8Array<ArrayBuffer>) {
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  return loader.parseAsync(data.buffer, "");
}

function part(root: Object3D, name: string) {
  const mesh = root.getObjectByName(name);
  if (!(mesh instanceof SkinnedMesh)) throw new Error(name + " 메시가 필요합니다.");
  return mesh;
}

// 카메라를 정면에 두고 스킨 변환 전 좌표에서 표정만 적용한 삼각형의 깊이를 비교한다.
function depth(mesh: SkinnedMesh, x: number, y: number): number {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  try {
    const surface = new Mesh(mesh.geometry, material);
    surface.morphTargetInfluences = mesh.morphTargetInfluences;
    const hit = new Raycaster(new Vector3(x, y, 1), new Vector3(0, 0, -1)).intersectObject(surface, false)[0];
    if (!hit) throw new Error(mesh.name + "의 표면을 찾을 수 없습니다.");
    return hit.point.z;
  } finally {
    material.dispose();
  }
}

// 한 단면의 여섯 정점이 함께 움직이는 윗속눈썹이다. 정면에서 이웃한 단면 사이의 급격한 꺾임을 찾는다.
function largestLashStep(lashes: SkinnedMesh, center: Vector3, radius: number): number {
  const mesh = new Mesh(lashes.geometry, lashes.material);
  mesh.morphTargetInfluences = lashes.morphTargetInfluences;
  const position = mesh.geometry.attributes.position;
  const point = new Vector3();
  const arc: number[] = [];
  for (let i = 0; i < position.count; i += 6) {
    if (position.getX(i) * center.x <= 0 || position.getY(i) <= center.y) continue;
    let y = 0;
    for (let j = 0; j < 6; j++) y += mesh.getVertexPosition(i + j, point).y;
    arc.push(y / 6);
  }
  expect(arc).toHaveLength(18);
  return Math.max(...arc.slice(1).map((y, i) => Math.abs(y - arc[i]) / radius));
}

it.each([
  "academy-female", "academy-female-blazer", "academy-male", "romance-female", "romance-male",
  "rofan-duke", "rofan-empress", "action-hunter", "chibi-mascot",
])("%s의 안쪽 홍채가 눈을 감을 때만 가려지고 다시 나타난다", async file => {
  const { data, bundledUrl, contentHash } = model(file);
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  const gltf = await parse(loader, data);
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("검증할 기본 인물을 읽지 못했습니다.");
  try {
    const head = part(vrm.scene, "TS_Head");
    const eyes = [part(vrm.scene, "TS_Eye_L"), part(vrm.scene, "TS_Eye_R")];
    const manager = vrm.expressionManager;
    if (!manager) throw new Error("눈을 감을 표정 채널이 필요합니다.");
    const samples = eyes.map(eye => {
      const position = eye.geometry.attributes.position;
      if (!(position instanceof BufferAttribute)) throw new Error("안구의 위치 버퍼가 필요합니다.");
      const box = new Box3().setFromBufferAttribute(position);
      const center = box.getCenter(new Vector3());
      const radius = (box.max.y - box.min.y) / 2;
      const x = center.x - Math.sign(center.x) * 0.64 * radius;
      const iris = depth(eye, x, center.y);
      expect(depth(head, x, center.y)).toBeGreaterThan(iris);
      return { x, y: center.y, iris, eye, center, radius };
    });
    prepareStudioVrmPortraitSurface(vrm.scene, { bundledUrl });
    const corrected = head.geometry.attributes.position;
    expect(studioVrmAuthoringPositionRows(head.geometry)).toBeDefined();
    prepareStudioVrmPortraitSurface(vrm.scene, { contentHash });
    expect(head.geometry.attributes.position).toBe(corrected);
    expect(prepareStudioVrmExpressionContours(vrm)).toBe(true);
    const lashes = part(vrm.scene, "TS_Lashes");
    for (const [index, sample] of samples.entries()) {
      const { x, y, iris, eye, center, radius } = sample;
      const open = depth(head, x, y);
      expect(open).toBeLessThan(iris);
      const channel = index === 0 ? "blinkLeft" : "blinkRight";
      manager.setValue(channel, 0.56);
      manager.update();
      expect(largestLashStep(lashes, center, radius)).toBeLessThan(0.13);
      // 반쯤 감으면 눈동자 중앙은 보이지만 위아래는 이미 눈꺼풀에 가려져야 한다.
      expect(depth(head, center.x, y)).toBeLessThan(depth(eye, center.x, y));
      for (const offset of [-0.44, 0.53]) {
        const h = y + radius * offset;
        expect(depth(head, center.x, h)).toBeGreaterThan(depth(eye, center.x, h));
      }
      manager.setValue(channel, 1);
      manager.update();
      expect(largestLashStep(lashes, center, radius)).toBeLessThan(0.13);
      expect(depth(head, x, y)).toBeGreaterThan(iris);
      const other = samples[1 - index];
      expect(depth(head, other.x, other.y)).toBeLessThan(other.iris);
      manager.setValue(channel, 0);
      manager.update();
      expect(depth(head, x, y)).toBeCloseTo(open, 7);
    }
    // 눈썹을 강하게 움직이는 표정에 시선과 감는 정도를 합쳐도 속눈썹이 따로 꺾이거나 누적되지 않는다.
    manager.setValue("lookLeft", 0.45);
    manager.update();
    const eyeBone = vrm.humanoid.getNormalizedBoneNode("leftEye");
    if (!eyeBone) throw new Error("시선을 검증할 왼쪽 안구 본이 필요합니다.");
    const gaze = eyeBone.quaternion.clone();
    for (const expression of ["surprised", "angry", "sad", "happy"]) {
      manager.setValue(expression, 1);
      for (const blink of [0.56, 1]) {
        manager.setValue("blink", blink);
        manager.update();
        const current = lashes.morphTargetInfluences?.slice();
        manager.update();
        expect(lashes.morphTargetInfluences).toEqual(current);
        expect(eyeBone.quaternion.equals(gaze)).toBe(true);
        expect(manager.getValue(expression)).toBe(1);
        expect(manager.getValue("blink")).toBeCloseTo(blink, 6);
        for (const { center, radius } of samples) {
          expect(largestLashStep(lashes, center, radius)).toBeLessThan(0.13);
        }
      }
      manager.setValue(expression, 0);
    }
    manager.resetValues();
    manager.update();
    expect(head.geometry.attributes.position).toBe(corrected);
  } finally {
    VRMUtils.deepDispose(vrm.scene);
  }
});

it("일반 장면은 검증된 해시와 원본 형상일 때만 보정하고 펜선 기준점을 보존한다", async () => {
  const { data, contentHash } = model("romance-female");
  const raw = await parse(await createStudioBg3dGltfLoader(), data);
  const verified = await parse(await createStudioBg3dGltfLoader({ verifiedSha256: contentHash }), data);
  try {
    const head = part(raw.scene, "TS_Head");
    const original = head.geometry.attributes.position;
    const corrected = part(verified.scene, "TS_Head").geometry;
    const rows = studioVrmAuthoringPositionRows(corrected);
    if (!rows?.length) throw new Error("보정 전 위치를 보관해야 합니다.");
    const restored = corrected.attributes.position.clone();
    for (let i = 0; i < rows.length; i += 4) {
      restored.setXYZ(rows[i], rows[i + 1], rows[i + 2], rows[i + 3]);
    }
    expect(restored.array).toEqual(original.array);
    prepareStudioVrmInnerLids(raw.scene, { bundledUrl: "/uploads/romance-female.vrm" });
    prepareStudioVrmInnerLids(raw.scene, { contentHash: model("action-hunter").contentHash });
    expect(head.geometry.attributes.position).toBe(original);
    const sibling = new Mesh(head.geometry, head.material);
    raw.scene.add(sibling);
    prepareStudioVrmInnerLids(raw.scene, { contentHash });
    expect(head.geometry.attributes.position).toBe(original);
    raw.scene.remove(sibling);
    const eye = part(raw.scene, "TS_Eye_R").geometry.attributes.position;
    eye.setX(0, eye.getX(0) + 0.0001);
    prepareStudioVrmInnerLids(raw.scene, { contentHash });
    expect(head.geometry.attributes.position).toBe(original);
  } finally {
    VRMUtils.deepDispose(raw.scene);
    VRMUtils.deepDispose(verified.scene);
  }
});
