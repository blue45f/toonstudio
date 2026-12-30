import { describe, expect, it } from "vitest";

import {
  DEFAULT_STAGE_BODY_PROPORTIONS, STAGE_BODY_PROPORTION_LIMITS,
  normalizeStageBodyProportions, type StageBodyProportions,
} from "../contracts/studio-stage-body-proportions";
import {
  createBgCustomModelInstance, duplicateBgCustomModelInstance, encodeBg3dSceneWithModelsHash,
  parseBg3dSceneWithModelsFromDataUrl, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory,
  stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import {
  STUDIO_BG3D_GLB_MIME, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument,
  type StudioBg3dModelAttachment,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";

const body: StageBodyProportions = {
  headScale: 1.12345, legRatio: 0.91, torsoRatio: 1.08, shoulderRatio: 1.05, armRatio: 0.96,
};
const attachment: StudioBg3dModelAttachment = {
  id: "actor-glb", name: "배역.glb", mime: STUDIO_BG3D_GLB_MIME, byteSize: 1000,
  hash: "sha256:" + "a".repeat(64), source: "bundled",
  rights: { status: "owned", commercialUse: true, attributionRequired: false },
};
const modelId = "local-actor";

function actor(id: string, bodyProportions?: StageBodyProportions): BgCustomModelInstance {
  return {
    id, modelId, position: [2, 0.25, -1], rotation: [0, 0, 0], scale: [1.2, 1.3, 1.2],
    ...(bodyProportions ? { bodyProportions } : {}),
  };
}

function save(...customModels: BgCustomModelInstance[]) {
  return adaptStudioBg3dRuntimeToDocument({
    primitives: [], customModels, attachmentByStorageModelId: new Map([[modelId, attachment]]),
  });
}

describe("장면에 배치한 인물의 체형", () => {
  it("다섯 부위의 양 끝값을 허용하고 범위 밖 수치와 누락·추가 필드를 거절한다", () => {
    expect(DEFAULT_STAGE_BODY_PROPORTIONS).toEqual({
      headScale: 1, legRatio: 1, torsoRatio: 1, shoulderRatio: 1, armRatio: 1,
    });
    expect(STAGE_BODY_PROPORTION_LIMITS).toEqual({
      headScale: [0.84, 1.28], legRatio: [0.86, 1.16], torsoRatio: [0.92, 1.1],
      shoulderRatio: [0.9, 1.12], armRatio: [0.9, 1.12],
    });
    for (const [key, [min, max]] of Object.entries(STAGE_BODY_PROPORTION_LIMITS)) {
      for (const value of [min, max]) {
        const source = { ...body, [key]: value };
        const normalized = normalizeStageBodyProportions(source);
        expect(normalized).toEqual(source);
        expect(normalized).not.toBe(source);
      }
      for (const value of [min - 0.001, max + 0.001, NaN, Infinity, -Infinity, "1", null, undefined]) {
        expect(normalizeStageBodyProportions({ ...body, [key]: value })).toBeUndefined();
      }
    }
    for (const invalid of [undefined, null, [], {}, { headScale: 1 }, { ...body, heightCm: 180 }]) {
      expect(normalizeStageBodyProportions(invalid)).toBeUndefined();
    }
  });

  it("동일 원본의 두 배역 중 조절한 배역만 저장하며 위치·크기와 원본 참조는 보존한다", () => {
    expect(createBgCustomModelInstance(modelId, 0)).not.toHaveProperty("bodyProportions");
    const first = actor("first", body), second = actor("second");
    const saved = save(first, second);
    expect(saved.diagnostics).toEqual([]);
    expect(saved.serialized).not.toContain(modelId);
    const document = parseStudioBg3dSceneDocument(saved.serialized);
    const node = document?.nodes[0];
    if (!document || node?.kind !== "model") throw new Error("배역을 다시 열 수 없어요.");
    expect(document.attachments).toHaveLength(1);
    expect(node.bodyProportions).toEqual(body);
    expect(Object.isFrozen(node.bodyProportions)).toBe(true);
    expect(document.nodes[1]).not.toHaveProperty("bodyProportions");
    const restored = hydrateStudioBg3dDocumentToRuntime({
      document, storageModelIdByAttachmentId: new Map([[attachment.id, modelId]]),
    });
    expect(restored.diagnostics).toEqual([]);
    expect(restored.customModels[0]).toMatchObject(first);
    expect(restored.customModels[0]?.bodyProportions).not.toBe(node.bodyProportions);
    expect(restored.customModels[1]).not.toHaveProperty("bodyProportions");
    expect(save(...restored.customModels).serialized).toBe(saved.serialized);
    const url = "data:image/png;base64,#" + encodeBg3dSceneWithModelsHash([], [first, second]);
    expect(parseBg3dSceneWithModelsFromDataUrl(url)?.customModels).toEqual([first, second]);
  });

  it("잘못된 체형은 정본이나 PNG에서 받아들이지 않고 런타임에서 저장 오류를 알린다", () => {
    const { document } = save(actor("first"));
    expect(document.nodes[0]).not.toHaveProperty("bodyProportions");
    for (const bodyProportions of [null, { headScale: 1 }, { ...body, headScale: 9 }, { ...body, scale: 1 }]) {
      const invalid = { ...document, nodes: [{ ...document.nodes[0], bodyProportions }] };
      expect(serializeStudioBg3dSceneDocument(invalid)).toBeNull();
      expect(parseStudioBg3dSceneDocument(JSON.stringify(invalid))).toBeNull();
      const metadata = { tool: "bg3d", primitives: [], customModels: [{ ...actor("first"), bodyProportions }] };
      expect(parseBg3dSceneWithModelsFromDataUrl("#" + encodeURIComponent(JSON.stringify(metadata)))).toBeNull();
    }
    const rejected = save(actor("invalid", { ...body, armRatio: NaN }));
    expect(rejected.diagnostics).toMatchObject([{ code: "invalid-custom-model", nodeId: "invalid" }]);
  });

  it("독립 복제와 한 번의 실행 취소·다시 실행에서 체형과 문서가 함께 복원된다", () => {
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    const snapshot = (model: BgCustomModelInstance) => createStudioBg3dHistorySnapshot({
      primitives: [], customModels: [model], document: save(model).document,
    });
    const before = snapshot(actor("first")), edited = actor("first", body), after = snapshot(edited);
    const copy = duplicateBgCustomModelInstance(edited);
    expect(copy.bodyProportions).toEqual(body);
    expect(copy.bodyProportions).not.toBe(body);
    expect(after.customModels[0]?.bodyProportions).not.toBe(body);
    resetStudioBg3dCommandHistory(refs, before);
    const commit = commitStudioBg3dHistoryTransition(refs, { before, after });
    expect(commit.pendingCommit).toBeNull();
    expect(commit.commandCommit.status).toBe("applied");
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toEqual(before);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toEqual(after);
  });
});
