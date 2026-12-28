import { isWorkVrmCutActorScene } from "@toonstudio/contracts/studio-work-vrm-cut-scene-shape";
import { describe, expect, it } from "vitest";
import { createStudioScene3dDocument } from "../scene-3d/core-runtime/studio-scene3d-document";
import { createStudioScene3dVersionedCut, parseStudioScene3dCutSource } from "../scene-3d/core-runtime/studio-scene3d-shot-versions";
import { buildStudioProjectArchive, importStudioProjectArchive } from "../project/project-archive";
import {
  createDefaultStudioVrmSceneDocument, migrateStudioVrmLegacyMetadata, parseStudioVrmSceneDocument,
  serializeStudioVrmSceneDocument,
} from "./studio-vrm-scene-document";

const original = createDefaultStudioVrmSceneDocument();
const selection = { poseId: "사용자: 고개 숙이기", expressionId: "happy_custom" };
const posed = { ...original, pose: { ...original.pose, fingerOverrides: {
  leftIndexIntermediate: [0, 0, -0.24] as const, rightIndexIntermediate: [0, 0, 0.34] as const,
} } };

describe("포저 프리셋 선택을 보존하는 v6 문서", () => {
  it("포즈 선택 ID와 무관하게 연결된 컷에서 전신 포즈를 따르는 손만 보존한다", () => {
    for (const presetHands of [["left"], ["right"], ["left", "right"]]) {
      const cut = { ...posed, characterDocumentId: "character:hero", presetHands };
      const encoded = serializeStudioVrmSceneDocument(cut);
      if (!encoded) throw new Error("컷의 손을 저장하지 못했습니다.");
      const restored = parseStudioVrmSceneDocument(encoded);
      expect(restored).toEqual(cut);
      expect(Object.isFrozen(restored?.presetHands)).toBe(true);
      expect(isWorkVrmCutActorScene(restored)).toBe(true);
    }
  });

  it("연결·회전이 없거나 손 구분이 잘못된 표시는 원고와 팀 컷에서 모두 거절한다", () => {
    const linked = { ...posed, characterDocumentId: "character:hero" };
    for (const cut of [
      { ...posed, presetHands: ["left"] },
      { ...linked, pose: { ...original.pose, fingerOverrides: { leftIndexIntermediate: [0, 0, 0] } }, presetHands: ["right"] },
      ...[null, {}, "left", [], ["left", "left"], ["right", "left", "right"], ["both"], ["right", 1]]
        .map(presetHands => ({ ...linked, presetHands })),
    ]) {
      expect(serializeStudioVrmSceneDocument(cut)).toBeNull();
      expect(parseStudioVrmSceneDocument(JSON.stringify(cut))).toBeNull();
      expect(isWorkVrmCutActorScene(cut)).toBe(false);
    }
  });

  it.each([selection, { poseId: selection.poseId }, { expressionId: selection.expressionId }])(
    "선택한 항목만 직렬화하고 정규 문서와 팀 컷에서 같은 값으로 읽는다", (presetSelection) => {
      const document = { ...original, characterDocumentId: "character:hero", presetSelection };
      const serialized = serializeStudioVrmSceneDocument(document);
      if (!serialized) throw new Error("선택한 포즈와 표정을 직렬화하지 못했습니다.");
      const restored = parseStudioVrmSceneDocument(serialized);
      expect(restored).toEqual(document);
      expect(isWorkVrmCutActorScene(restored)).toBe(true);
    },
  );

  it.each([null, {}, [], { poseId: "" }, { poseId: 1 }, { poseId: "줄\n바꿈" },
    { poseId: "x".repeat(257) }, { expressionId: "https://example.com" }, { poseId: " p " },
    { ...selection, other: "unused" }])("잘못된 선택 %j을 저장 및 수신 시 거부한다", (presetSelection) => {
    const document = { ...original, presetSelection };
    expect(serializeStudioVrmSceneDocument(document)).toBeNull();
    expect(parseStudioVrmSceneDocument(JSON.stringify(document))).toBeNull();
    expect(isWorkVrmCutActorScene(document)).toBe(false);
  });

  it("선택이 없는 v6는 그대로 유지하고 v1~v5의 기존 필드 목록을 지킨다", () => {
    expect(serializeStudioVrmSceneDocument(original)).toBe(JSON.stringify(original));
    for (const version of [1, 2, 3, 4, 5]) {
      const pose = Object.fromEntries(Object.entries(original.pose).filter(([key]) =>
        (key !== "translations" || version >= 3) && (key !== "ikConstraints" || version >= 4)));
      const historical = Object.fromEntries(Object.entries({ ...original, version, pose }).filter(([key]) =>
        key !== "lightingTone" && (key !== "surfacePaint" || version >= 5) && (key !== "rig" || version >= 2)));
      expect(parseStudioVrmSceneDocument(JSON.stringify(historical))).toEqual(original);
      expect(parseStudioVrmSceneDocument(JSON.stringify({ ...historical, presetSelection: selection }))).toBeNull();
    }
  });

  it("구형 PNG의 포즈·표정 이름과 그 뒤의 자세 수정값을 따로 복원한다", () => {
    const common = { tool: "vrm-poser", modelId: "sample-vrm", ...selection,
      bones: { head: { rotation: [0.1, 0, 0] } }, yOffset: 0, expressionWeights: { happy: 0.33 } };
    const sources = [{ ...common, bodyRotationY: 0 }, { ...common, version: 2, bodyRotation: 0 },
      { ...common, version: 3, bodyRotation: 0, poseTranslations: original.pose.translations, ikConstraints: [] }];
    for (const source of sources) {
      expect(migrateStudioVrmLegacyMetadata(source)).toMatchObject({ status: "resolved", document: {
        presetSelection: selection, pose: { bones: common.bones }, expressions: common.expressionWeights,
      } });
    }
  });

  it("구형 PNG가 선택 이름을 v6에 더할 공간만 부족해도 원래 모델·자세·소품을 보존한다", () => {
    const props = Object.fromEntries(Array.from({ length: 124 }, (_, index) => [`k${index}`, "가".repeat(706)]));
    const source = { tool: "vrm-poser", modelId: "sample-vrm", poseId: "가".repeat(256),
      expressionId: "나".repeat(256), yOffset: 0.4, bones: { head: { rotation: [0.2, 0, 0] } } };
    for (const metadata of [{ ...source, props }, { ...source, version: 2, bodyRotation: 0, vrmProps: props }]) {
      const imported = migrateStudioVrmLegacyMetadata(JSON.stringify(metadata));
      if (imported?.status !== "resolved") throw new Error("기존 원고를 읽지 못했습니다.");
      expect(imported.document).not.toHaveProperty("presetSelection");
      expect(imported.document).toMatchObject({ model: original.model, pose: { yOffset: 0.4, bones: source.bones }, props });
    }
  });

  it("프로젝트 ZIP과 팀 고정 컷의 정본을 왕복한다", async () => {
    const vrmScene = { ...posed, characterDocumentId: "character:hero", presetSelection: selection, presetHands: ["left"] as const };
    const element = { id: "hero", type: "image", src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNYxeDyHwAENAHuKmjE9gAAAABJRU5ErkJggg==", vrmScene };
    const project = { version: "1.0", title: "배우 선택", pages: [
      { id: "p", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [element] },
    ] };
    const archive = await buildStudioProjectArchive({ project }, { crc32ExecutionMode: "direct-headless" });
    const loaded = await importStudioProjectArchive(archive.blob);
    expect(loaded.project.pagesList[0]?.elements[0]).toMatchObject({ vrmScene });
    const cut = createStudioScene3dVersionedCut({
      id: "cut", name: "배우 포즈", scene: createStudioScene3dDocument("team", "2026-11-30T00:00:00Z"), characters: {},
      linkedVrm: { version: 1, documentScope: `sha256:${"b".repeat(64)}`,
        characters: [{ elementId: "hero", label: "배우", stageTransform: { position: [0, 0, 0], rotationY: 0 }, vrmScene }] },
    });
    const linked = parseStudioScene3dCutSource(JSON.parse(JSON.stringify(cut.source))).linkedVrm;
    expect(linked?.characters[0]?.vrmScene).toEqual(vrmScene);
  });
});
