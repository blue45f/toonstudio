import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Euler, FileLoader, Quaternion, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";

import {
  applyCharacterPoseRuntimeV3,
  captureCharacterPoseRuntimeV3,
  readCharacterPoseRuntimeSource,
} from "../character-platform/pose-document/character-pose-runtime-adapter";
import { disposeStudioVrmAsset, loadStudioVrmAsset } from "./studio-vrm-asset-runtime";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import { applyRotationToVrm, createStudioVrmProportionPoseTransaction } from "./StudioVrmViewportUtils";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function loadManuscriptModel(file: string, tilted = false) {
  // 파일 전송과 텍스처 디코딩만 대체하고 설치할 때와 같은 VRM 로더로 실제 모델을 준비한다.
  vi.stubGlobal("self", globalThis);
  const bytes = readFileSync(join(process.cwd(), "apps/web/public/vrm", file));
  vi.spyOn(FileLoader.prototype, "loadAsync").mockResolvedValue(Uint8Array.from(bytes).buffer);
  const parse = GLTFLoader.prototype.parseAsync;
  vi.spyOn(GLTFLoader.prototype, "parseAsync").mockImplementation(async function (this: GLTFLoader, data, path) {
    this.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
    const gltf = await parse.call(this, data, path);
    if (tilted) gltf.scene.rotation.set(0.24, -2.1, 0.16);
    return gltf;
  });

  return loadStudioVrmAsset("blob:manuscript-fixture");
}

it.each([
  { file: "AliciaSolid.vrm", version: "0", tilted: false },
  { file: "sample.vrm", version: "1", tilted: false },
  { file: "sample.vrm", version: "1", tilted: true },
])("$file (기울기 $tilted)의 V3 복원과 턴테이블 재적용이 루트 방향을 보존한다", async ({ file, version, tilted }) => {
  const vrm = await loadManuscriptModel(file, tilted);
  try {
    expect(vrm.meta.metaVersion).toBe(version);
    const source = readCharacterPoseRuntimeSource(vrm);
    if (!source) throw new Error("정규화된 캐릭터 뼈대가 필요합니다.");
    const base = tilted ? new Quaternion().setFromEuler(new Euler(0.24, -2.1, 0.16))
      : new Quaternion().setFromEuler(new Euler(0, version === "0" ? Math.PI : 0, 0));
    const up = new Vector3(0, 1, 0);
    for (const turn of [0, Math.PI / 2, -Math.PI * 0.8, 0]) {
      const expected = new Quaternion().setFromAxisAngle(up, turn).multiply(base);
      applyRotationToVrm(vrm, turn);
      expect(vrm.scene.quaternion.angleTo(expected)).toBeLessThan(1e-7);
      const saved = captureCharacterPoseRuntimeV3({ source, poseId: "manuscript", generationId: 1 });
      applyRotationToVrm(vrm, turn + 0.3);
      applyCharacterPoseRuntimeV3(source, saved);
      for (let repeat = 0; repeat < 2; repeat++) {
        applyRotationToVrm(vrm, turn);
        expect(vrm.scene.quaternion.angleTo(expected)).toBeLessThan(1e-7);
      }
    }
  } finally {
    disposeStudioVrmAsset(vrm);
  }
});

it("체형 측정 후 앞뒤 방향을 가진 팔을 원고의 월드 좌표에 복원한다", async () => {
  const vrm = await loadManuscriptModel("AliciaSolid.vrm");
  try {
    const shoulder = vrm.humanoid.getRawBoneNode("rightUpperArm");
    const elbow = vrm.humanoid.getRawBoneNode("rightLowerArm");
    if (!shoulder || !elbow) throw new Error("팔 충돌체의 원본 뼈대가 필요합니다.");
    const direction = new Vector3(-0.3, -0.9, 0.4).normalize();
    // 체형 런타임이 VRM 0.x의 루트 보정을 벗긴 채 재적용 콜백으로 넘긴다.
    vrm.scene.quaternion.identity();
    vrm.scene.updateMatrixWorld(true);
    const transaction = createStudioVrmProportionPoseTransaction(vrm, {
      bones: { rightUpperArm: { direction: direction.toArray() } },
      yOffset: 0, poseTranslations: EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, fingerEdits: {},
      bodyScale: { height: 1, width: 1 }, bodyRotation: 0, expressionWeights: {},
    });
    transaction.reapply();
    const actual = elbow.getWorldPosition(new Vector3()).sub(shoulder.getWorldPosition(new Vector3())).normalize();
    expect(actual.distanceTo(direction)).toBeLessThan(1e-5);
  } finally {
    disposeStudioVrmAsset(vrm);
  }
});
