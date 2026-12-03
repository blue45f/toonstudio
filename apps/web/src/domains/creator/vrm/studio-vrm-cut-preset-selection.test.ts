import { describe, expect, it } from "vitest";

import { readStudioVrmCutPresetSelection } from "./studio-vrm-cut-preset-selection";
import { buildVrmPoseDataUrlMetadata, stripFingerBones, type FullVrmState } from "./studio-vrm-poser-utils";
import {
  createDefaultStudioVrmSceneDocument, normalizeStudioVrmSceneDocument,
  parseStudioVrmSceneDocument, serializeStudioVrmSceneDocument,
} from "./studio-vrm-scene-document";

const base = createDefaultStudioVrmSceneDocument();
const scene = normalizeStudioVrmSceneDocument({
  ...base,
  model: { source: "bundled", id: "alicia", name: "아리시아" },
  pose: {
    ...base.pose,
    bones: { spine: { rotation: [0.24, -0.1, 0] }, leftIndexProximal: { rotation: [0, 0, 0.7] } },
    fingerOverrides: { leftIndexProximal: [0, 0, 0.32] },
  },
  expressions: { happy: 0.7 },
});
const selection = { poseId: "ni_weight_left", expressionId: "happy" };
const raster = "data:image/png;base64,AA==";

function legacyCut(patch: Partial<FullVrmState> = {}): string {
  // 삽입 PNG에는 이미 파지한 몸통 자세와 사용자가 직접 편집한 손가락을 따로 굽는다.
  const metadata = buildVrmPoseDataUrlMetadata({
    ...selection, modelId: "alicia", bones: stripFingerBones(scene.pose.bones),
    yOffset: scene.pose.yOffset, bodyRotation: scene.pose.bodyRotationY,
    poseTranslations: scene.pose.translations, ikConstraints: scene.pose.ikConstraints,
    fingerOverrides: scene.pose.fingerOverrides, expressionWeights: scene.expressions,
    ...patch,
  }, scene.model.name);
  return raster + "#" + encodeURIComponent(JSON.stringify(metadata));
}

describe("캔버스 원고의 포즈·표정 선택 복원", () => {
  it.each([selection.poseId, "사용자 포즈 A", "manual-pose"])("원고만 다시 열어도 %s 선택과 편집한 손을 보존한다", (poseId) => {
    const presetSelection = { ...selection, poseId };
    const encoded = serializeStudioVrmSceneDocument({ ...scene, presetSelection });
    const saved = encoded && parseStudioVrmSceneDocument(encoded);
    if (!saved) throw new Error("저장한 원고를 읽을 수 없습니다.");
    expect(readStudioVrmCutPresetSelection({ scene: saved }, "alicia")).toEqual(presetSelection);
    expect(readStudioVrmCutPresetSelection({ scene: saved, src: legacyCut() }, "alicia")).toEqual(presetSelection);
    expect(saved.pose.fingerOverrides).toEqual(scene.pose.fingerOverrides);
  });

  it("구형 원고는 같은 레이어의 PNG에 담긴 자연 대기와 표정 ID를 보충한다", () => {
    expect(readStudioVrmCutPresetSelection({ scene, src: legacyCut() }, "alicia")).toEqual(selection);
    const recaptured = legacyCut({ bones: { spine: { rotation: [0.24 + 1e-15, -0.1, 0] } } });
    expect(readStudioVrmCutPresetSelection({ scene, src: recaptured }, "alicia")).toEqual(selection);
    const attached = { ...scene, model: { source: "attachment" as const, hash: "sha256:" + "a".repeat(64),
      byteSize: 128, mime: "model/gltf-binary" as const, name: "내 캐릭터" } };
    const src = legacyCut({ modelId: "local-1", poseId: "custom-1" });
    expect(readStudioVrmCutPresetSelection({ scene: attached, src }, "local-1")?.poseId).toBe("custom-1");
    expect(readStudioVrmCutPresetSelection({ scene: attached, src }, "local-2")).toBeUndefined();
  });

  it("원고와 다른 모델·관절·표정의 PNG 또는 손상된 메타데이터를 선택 상태로 사용하지 않는다", () => {
    for (const src of [
      undefined, raster, raster + "#%zz",
      legacyCut({ modelId: "shino" }), legacyCut({ bones: {} }), legacyCut({ fingerOverrides: {} }),
      legacyCut({ expressionWeights: {} }), legacyCut({ poseId: "invalid\npose" }),
    ]) {
      expect(readStudioVrmCutPresetSelection({ scene, src }, "alicia")).toBeUndefined();
    }
    expect(scene.pose.bones.spine?.rotation).toEqual([0.24, -0.1, 0]);
    expect(readStudioVrmCutPresetSelection({ scene, src: legacyCut() }, "shino")).toBeUndefined();
  });
});
