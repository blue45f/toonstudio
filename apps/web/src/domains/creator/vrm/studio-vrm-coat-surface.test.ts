import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Mesh, Quaternion, Ray, SkinnedMesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioBg3dThreePoseController } from "../bg3d/studio-background-3d-rig";
import { createStudioBg3dGltfLoader } from "../bg3d/studio-bg3d-gltf-loader";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "../bg3d/studio-stage-pose-presets";
import { characterSurfaceTopologyRevision } from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { disposeStudioVrmAsset, loadStudioVrmAsset } from "./studio-vrm-asset-runtime";
import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";

import type { Object3D } from "three";

const bundledUrl = "/vrm/toonstudio-hero-v1/romance-male.vrm";
const bytes = readFileSync(join(process.cwd(), "apps/web/public", bundledUrl));
const contentHash = "sha256:" + createHash("sha256").update(bytes).digest("hex");

beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function parse(loader: GLTFLoader) {
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  return loader.parseAsync(Uint8Array.from(bytes).buffer, "");
}

function coat(root: Object3D) {
  const trim = root.getObjectByName("TS_HeroGar_trench-coat_trim");
  const main = root.getObjectByName("TS_HeroGar_trench-coat_main");
  if (!(trim instanceof SkinnedMesh) || !(main instanceof SkinnedMesh)) throw new Error("도윤의 트렌치코트가 필요합니다.");
  return { trim, main };
}

// 스키닝한 실제 정점으로 견장 중앙의 단면을 잰다. 뒷면 컬링이나 정지 자세의 바운딩 구에 의존하지 않는다.
function section(mesh: SkinnedMesh, ray: Ray) {
  const indices = mesh.geometry.index;
  if (!indices) throw new Error("코트 삼각형이 필요합니다.");
  const point = new Vector3();
  const vertices = Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) =>
    mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
  const hits: number[] = [];
  for (let i = 0; i < indices.count; i += 3) {
    const a = vertices[indices.getX(i)], b = vertices[indices.getX(i + 1)], c = vertices[indices.getX(i + 2)];
    if (ray.intersectTriangle(a, b, c, false, point)) hits.push(point.y);
  }
  return hits.sort((a, b) => b - a);
}

function shoulder(root: Object3D, offset: number) {
  root.updateMatrixWorld(true);
  const { trim, main } = coat(root);
  const center = new Vector3();
  for (const i of [685, 687, 697, 699]) center.add(trim.getVertexPosition(i + offset, new Vector3()));
  center.multiplyScalar(0.25).applyMatrix4(trim.matrixWorld);
  center.y += 0.15;
  const ray = new Ray(center, new Vector3(0, -1, 0));
  const [top, bottom] = section(trim, ray);
  const [fabric] = section(main, ray);
  return { top, clearance: bottom - fabric };
}

it("T 자세·서기·대화·양팔 들기에서 도윤의 원래 양쪽 어깨선을 유지하며 견장과 옷감이 맞닿는다", async () => {
  const { scene } = await parse(new GLTFLoader());
  const { scene: corrected } = await parse(await createStudioBg3dGltfLoader({ verifiedSha256: contentHash }));
  const rigs = [scene, corrected].map(createStudioBg3dThreePoseController);
  for (const id of ["rest", "relaxed-stand", "dialogue-explain", "raised"]) {
    for (const rig of rigs) {
      const joints = rig.joints.filter(joint => joint.canonicalKey === joint.key);
      if (id === "rest") rig.applyFromRestPose(undefined);
      else if (id === "raised") {
        const arms = joints.filter(joint => /(?:Left|Right)Arm$/u.test(joint.name)).map(joint => {
          if (!joint.restWorldRotation) throw new Error("위팔의 기준 회전이 필요합니다.");
          const rest = new Quaternion().fromArray(joint.restWorldRotation);
          const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (joint.name.endsWith("LeftArm") ? 1 : -1) * Math.PI / 3);
          const rotationOffset = rest.clone().invert().multiply(turn).multiply(rest).toArray();
          return { jointKey: joint.key, rotationOffset };
        });
        expect(arms).toHaveLength(2);
        rig.applyFromRestPose({ enabled: true, weight: 1, joints: arms });
      } else {
        const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === id);
        if (!preset) throw new Error("서기 및 대화 포즈가 필요합니다.");
        const pose = buildStagePoseJointOverrides(joints, preset).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
        rig.applyFromRestPose({ enabled: true, weight: 1, joints: pose });
      }
    }
    for (const offset of [0, 46]) {
      const before = shoulder(scene, offset);
      const after = shoulder(corrected, offset);
      expect(before.clearance, id).toBeGreaterThan(id === "raised" ? 0.005 : 0.02);
      expect(after.top, id).toBeCloseTo(before.top, 6);
      expect(after.clearance, id).toBeLessThanOrEqual(0);
    }
  }
});

it("아랫단 36개 정점만 한 번 바꾸고 공유 원본·기존 펜선·공용 몸판과 스키닝을 유지한다", async () => {
  const { scene } = await parse(new GLTFLoader());
  const { trim, main } = coat(scene);
  const source = trim.geometry, shell = main.geometry;
  const shared = new Mesh(source, trim.material);
  scene.add(shared);
  const revision = characterSurfaceTopologyRevision("coat", trim);
  const original = source.attributes.position.array.slice();
  prepareStudioVrmPortraitSurface(scene, { contentHash });
  const fixed = trim.geometry;
  expect(fixed).not.toBe(source);
  expect(shared.geometry).toBe(source);
  expect(source.attributes.position.array).toEqual(original);
  expect(main.geometry).toBe(shell);
  expect(characterSurfaceTopologyRevision("coat", trim)).toBe(revision);
  expect(studioVrmAuthoringPositionRows(fixed)).toHaveLength(36 * 4);
  for (const key of ["uv", "skinIndex", "skinWeight", "normal"]) {
    expect(fixed.attributes[key].array).toEqual(source.attributes[key].array);
  }
  expect(fixed.index?.array).toEqual(source.index?.array);
  const changed: number[] = [];
  const position = fixed.attributes.position;
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) !== original[3 * i + 1]) changed.push(i);
    else expect(position.getZ(i)).toBe(original[3 * i + 2]);
    expect(position.getX(i)).toBe(original[3 * i]);
  }
  expect(changed).toEqual([706, 717, 752, 763].flatMap(start => Array.from({ length: 9 }, (_, i) => start + i)));
  prepareStudioVrmPortraitSurface(scene, { bundledUrl });
  expect(trim.geometry).toBe(fixed);
});

it("작업실에서 통합 뼈대로 불러온 같은 배포본에도 적용한다", async () => {
  vi.stubGlobal("fetch", undefined);
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(async function (this: GLTFLoader) { return parse(this); });
  const vrm = await loadStudioVrmAsset(bundledUrl);
  try {
    expect(studioVrmAuthoringPositionRows(coat(vrm.scene).trim.geometry)).toHaveLength(36 * 4);
  } finally { disposeStudioVrmAsset(vrm); }
});

it("외부 파일·틀린 해시·수정된 몸판이나 장식은 같은 이름과 정점 수라도 그대로 둔다", async () => {
  const { scene } = await parse(new GLTFLoader());
  const { trim, main } = coat(scene);
  const original = trim.geometry;
  prepareStudioVrmPortraitSurface(scene, { bundledUrl: "https://example.org" + bundledUrl });
  prepareStudioVrmPortraitSurface(scene, { contentHash: "sha256:" + "0".repeat(64) });
  expect(trim.geometry).toBe(original);
  for (const part of [main, trim]) {
    const p = part.geometry.attributes.position;
    const y = p.getY(710);
    p.setY(710, y + 0.001);
    prepareStudioVrmPortraitSurface(scene, { contentHash });
    expect(trim.geometry).toBe(original);
    p.setY(710, y);
  }
});
