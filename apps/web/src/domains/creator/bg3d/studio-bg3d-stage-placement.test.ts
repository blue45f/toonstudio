import { describe, expect, it } from "vitest";

import { cloneBgCustomModelInstances, duplicateBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory,
  stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { readStudioBg3dRuntimeNodeExtras, studioBg3dNodeRuntimeExtras } from "./studio-bg3d-runtime-organization";
import {
  STUDIO_BG3D_GLB_MIME, normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument, type StudioBg3dModelAttachment, type StudioBg3dStagePlacement,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";

const attachment: StudioBg3dModelAttachment = {
  id: "cafe-glb", name: "카페.glb", mime: STUDIO_BG3D_GLB_MIME, byteSize: 1_000,
  hash: "sha256:" + "a".repeat(64), source: "bundled",
  rights: { status: "owned", commercialUse: true, attributionRequired: false },
};
const modelId = "stored-cafe";
const stage: StudioBg3dStagePlacement = {
  ownerId: "cafe-set", sceneId: "cafe-01",
  position: [2, 0, -1], rotation: [-0.22, Math.PI, 0], scale: [0.5, 1, 1.5],
};

function cafe(id: string, stagePlacement?: StudioBg3dStagePlacement): BgCustomModelInstance {
  return {
    id, modelId, name: "카페", position: [...stage.position], rotation: [...stage.rotation], scale: [...stage.scale],
    ...(stagePlacement ? { stagePlacement } : {}),
  };
}

function save(...customModels: BgCustomModelInstance[]) {
  const result = adaptStudioBg3dRuntimeToDocument({
    primitives: [], customModels, attachmentByStorageModelId: new Map([[modelId, attachment]]),
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.counts.emittedCustomModels).toBe(customModels.length);
  return result;
}

describe("장면을 넣을 때 함께 배치한 모델", () => {
  it("같은 카페를 직접 놓은 소품과 구분하고 이동·저장·재열기 뒤에도 최초 배치를 보존한다", () => {
    const model = cafe(stage.ownerId, stage);
    const initial = save(model).document.nodes[0];
    if (initial?.kind !== "model") throw new Error("카페 모델이 없습니다.");
    expect(initial.stagePlacement).toEqual({ ...stage, ...initial.transform });
    expect(initial.stagePlacement?.rotation[1]).toBe(-Math.PI);
    model.position[0] += 3;
    model.rotation[1] = 0;
    model.scale[2] = 2;
    const saved = save(model, cafe("prop"));
    const document = parseStudioBg3dSceneDocument(saved.serialized);
    if (!document) throw new Error("저장한 장면을 열 수 없습니다.");
    expect(serializeStudioBg3dSceneDocument(document)).toBe(saved.serialized);
    expect(document.attachments).toHaveLength(1);
    expect(document.nodes[1]).not.toHaveProperty("stagePlacement");
    const restored = hydrateStudioBg3dDocumentToRuntime({
      document, storageModelIdByAttachmentId: new Map([[attachment.id, modelId]]),
    });
    expect(restored.ok).toBe(true);
    const [set, prop] = restored.customModels;
    expect(set?.position).toEqual(model.position);
    expect(set?.stagePlacement).toEqual(initial.stagePlacement);
    expect(prop).not.toHaveProperty("stagePlacement");
    const node = document.nodes[0];
    if (node?.kind !== "model") throw new Error("복원한 장면에 카페가 없습니다.");
    for (const key of ["position", "rotation", "scale"] as const) {
      expect(Object.isFrozen(node.stagePlacement?.[key])).toBe(true);
      expect(set?.stagePlacement?.[key]).not.toBe(node.stagePlacement?.[key]);
    }
    expect(save(...restored.customModels).serialized).toBe(saved.serialized);
    expect(save(cafe("prop")).serialized).not.toContain("stagePlacement");
  });

  it("이력 사본은 독립된 초기 좌표를 갖고, 새 ID를 받은 일반·연결 복제본은 장면에 속하지 않는다", () => {
    const source = cafe(stage.ownerId, stage);
    const [snapshot] = cloneBgCustomModelInstances([source]);
    expect(snapshot?.stagePlacement?.ownerId).toBe(stage.ownerId);
    for (const key of ["position", "rotation", "scale"] as const) {
      expect(snapshot?.stagePlacement?.[key]).not.toBe(stage[key]);
    }
    const copy = duplicateBgCustomModelInstance(source);
    expect(copy).not.toHaveProperty("stagePlacement");
    const linked = { ...source, id: "linked-copy", linkedSourceId: source.id };
    expect(readStudioBg3dRuntimeNodeExtras(linked)).not.toHaveProperty("stagePlacement");
    const { nodes } = save(source, copy, linked).document;
    expect(nodes[0]).toHaveProperty("stagePlacement");
    expect(nodes[1]).not.toHaveProperty("stagePlacement");
    expect(nodes[2]).not.toHaveProperty("stagePlacement");
    expect(nodes[2]?.linkedSourceId).toBe(source.id);
  });

  it("소유자·장면 ID·좌표가 틀리면 편집 중에는 모델만 남기고 엄격 저장·파싱에서는 거절한다", () => {
    const model = cafe(stage.ownerId);
    const { document } = save(model);
    const invalid = [
      null, false, [], {}, { ...stage, ownerId: "another" },
      ...["", "A", "카페", "cafe_1", "cafe ", "a".repeat(65)].map(sceneId => ({ ...stage, sceneId })),
      { ...stage, position: [0, 0] }, { ...stage, position: [0, 0, 0, 0] },
      { ...stage, position: [0, 10_001, 0] }, { ...stage, position: [NaN, 0, 0] },
      { ...stage, rotation: [0, -Math.PI - 0.001, 0] }, { ...stage, rotation: [0, Infinity, 0] },
      { ...stage, scale: [0, 1, 1] }, { ...stage, scale: [1, 1, 1_001] }, { ...stage, scale: ["1", 1, 1] },
    ];
    for (const stagePlacement of invalid) {
      const raw = { ...document, nodes: [{ ...document.nodes[0], stagePlacement }] };
      expect(readStudioBg3dRuntimeNodeExtras({ ...model, stagePlacement })).not.toHaveProperty("stagePlacement");
      expect(normalizeStudioBg3dSceneDocument(raw)).toEqual(document);
      expect(serializeStudioBg3dSceneDocument(raw)).toBeNull();
      expect(parseStudioBg3dSceneDocument(JSON.stringify(raw))).toBeNull();
    }
    expect(save(cafe(model.id, { ...stage, ownerId: "another" })).document).toEqual(document);
    expect(studioBg3dNodeRuntimeExtras({ kind: "model", id: "copy", stagePlacement: stage })).not.toHaveProperty("stagePlacement");
    expect(studioBg3dNodeRuntimeExtras({ kind: "primitive", id: model.id, stagePlacement: stage })).not.toHaveProperty("stagePlacement");
    expect(readStudioBg3dRuntimeNodeExtras({ id: model.id, stagePlacement: stage })).not.toHaveProperty("stagePlacement");
  });

  it("장면 ID·좌표·회전·축척의 경곗값은 그대로 허용한다", () => {
    const placement: StudioBg3dStagePlacement = {
      ownerId: stage.ownerId, sceneId: "c".repeat(64), position: [-10_000, 0, 10_000],
      rotation: [-Math.PI, 0, -Math.PI], scale: [0.001, 1, 1_000],
    };
    const { document } = save(cafe(stage.ownerId, placement));
    expect(document.nodes[0]).toMatchObject({ stagePlacement: placement });
  });

  it("같은 모델의 장면 소속만 바뀌어도 한 번의 실행 취소와 다시 실행으로 원고와 화면이 함께 복원된다", () => {
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    const snapshot = (model: BgCustomModelInstance) => createStudioBg3dHistorySnapshot({
      primitives: [], customModels: [model], document: save(model).document,
    });
    const before = snapshot(cafe(stage.ownerId));
    const after = snapshot(cafe(stage.ownerId, stage));
    resetStudioBg3dCommandHistory(refs, before);
    const receipt = commitStudioBg3dHistoryTransition(refs, { before, after });
    expect(receipt.pendingCommit).toBeNull();
    expect(receipt.commandCommit.status).toBe("applied");
    expect(refs.historyRef.current).toHaveLength(2);
    const undo = stepStudioBg3dCommandHistory(refs, "undo")?.state;
    expect(undo).toEqual(before);
    expect(undo?.customModels[0]).not.toHaveProperty("stagePlacement");
    const redo = stepStudioBg3dCommandHistory(refs, "redo")?.state;
    expect(redo).toEqual(after);
    expect(redo?.customModels[0]?.stagePlacement?.sceneId).toBe(stage.sceneId);
  });
});
