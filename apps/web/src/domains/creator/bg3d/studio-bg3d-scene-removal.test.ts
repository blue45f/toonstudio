import { describe, expect, it, vi } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { attachStudioBg3dEditorSceneOpsHost } from "./studio-bg3d-editor-scene-ops-host";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, parseStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import {
  planStudioBg3dDeletedAttachmentReconciliation,
  planStudioBg3dSceneEntityRemoval,
  preflightAndDeleteStudioBg3dPersistedModel,
  type StudioBg3dLiveSceneSnapshot,
} from "./studio-bg3d-scene-removal";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { calculateStudioBg3dThreeWorldMatrix } from "./studio-bg3d-three-hierarchy";
import { loadStageActor } from "./studio-stage-actor.test-fixture";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import type {
  StudioBg3dJointPoseOverride,
  StudioBg3dModelAttachment,
  StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";

vi.mock("./studio-bg3d-editor-runtime-bindings", async () => ({
  planStudioBg3dSceneEntityRemoval: (await import("./studio-bg3d-scene-removal")).planStudioBg3dSceneEntityRemoval,
  readStudioBg3dModelCacheEntry: (await import("./studio-bg3d-model-material-variant")).readStudioBg3dModelCacheEntry,
}));

const ATTACHMENT: StudioBg3dModelAttachment = {
  id: "attachment-model-a",
  name: "model-a.glb",
  mime: "model/gltf-binary",
  byteSize: 64,
  hash: `sha256:${"a".repeat(64)}`,
  rights: {
    status: "owned",
    commercialUse: true,
    attributionRequired: false,
  },
  source: "local-library",
};

function parentModel(): BgCustomModelInstance {
  return {
    id: "model-parent",
    modelId: "storage-model-a",
    position: [5, 2, -3],
    rotation: [0, Math.PI / 2, 0],
    scale: [1, 1, 1],
  };
}

function childPrimitive(): BgPrimitive {
  return {
    id: "child-box",
    kind: "box",
    position: [1, 0.5, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: "#ffffff",
    parentId: "model-parent",
  };
}

function sceneDocument(): StudioBg3dSceneDocument {
  const parent = parentModel();
  const child = childPrimitive();
  return {
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    attachments: [ATTACHMENT],
    nodes: [
      {
        id: parent.id,
        name: "Parent model",
        kind: "model",
        attachmentId: ATTACHMENT.id,
        transform: {
          position: parent.position,
          rotation: parent.rotation,
          scale: parent.scale,
        },
        visible: true,
        locked: false,
        castsShadow: true,
        receivesShadow: true,
      },
      {
        id: child.id,
        name: "Child box",
        kind: "primitive",
        primitiveKind: "box",
        color: child.color,
        parentId: parent.id,
        transform: {
          position: child.position,
          rotation: child.rotation,
          scale: child.scale,
        },
        visible: true,
        locked: false,
        castsShadow: true,
        receivesShadow: true,
      },
    ],
    shots: [{
      id: "shot-main",
      name: "Main",
      nodeVisibility: [
        { nodeId: parent.id, visible: false },
        { nodeId: child.id, visible: true },
      ],
    }],
  };
}

function heldItem(side: "left" | "right", before: StudioBg3dJointPoseOverride[] = []): BgCustomModelInstance {
  return {
    id: "held-" + side, modelId: "prop-storage", parentId: parentModel().id, handGrip: { side, before },
    position: [side === "left" ? 0.21 : -0.18, 1.1, 0.24], rotation: [0, 0.12, 0], scale: [0.1, 0.1, 0.1],
  };
}

function heldScene(customModels: BgCustomModelInstance[], actorAttachment = ATTACHMENT) {
  const propAttachment = { ...ATTACHMENT, id: "attachment-prop", name: "prop.glb", hash: "sha256:" + "b".repeat(64) };
  const attachmentByStorageModelId = new Map([[parentModel().modelId, actorAttachment], ["prop-storage", propAttachment]]);
  const stored = adaptStudioBg3dRuntimeToDocument({ customModels, primitives: [], attachmentByStorageModelId });
  expect(stored.diagnostics).toEqual([]);
  return { customModels, primitives: [], document: stored.document };
}

describe("손 소품 삭제와 팔 복원", () => {
  it("실제 관절로 한쪽씩 또는 양쪽을 한 번에 복원하고 원고 재개방과 실행 취소·다시 실행에 반영한다", async () => {
    const { root, entry } = await loadStageActor("hajun", "mobile");
    const joints = createStudioBg3dThreePoseController(root).joints;
    const rotation = (name: string, angle: number): StudioBg3dJointPoseOverride => {
      const joint = joints.find(item => item.name.endsWith(name));
      if (!joint) throw new Error(name + " 관절을 찾지 못했어요.");
      return { jointKey: joint.canonicalKey, rotationOffset: [0, Math.sin(angle), 0, Math.cos(angle)] };
    };
    const body = rotation("Hips", 0.1);
    const actor = parentModel();
    const left = heldItem("left", [rotation("LeftHand", 0.2)]);
    const right = heldItem("right", [rotation("RightHandIndex1", 0.26)]);
    const leftGrip = [rotation("LeftHand", 0.45), rotation("LeftHandIndex1", 0.33)];
    const rightGrip = [rotation("RightHand", 0.34), rotation("RightHandIndex1", 0.39)];
    actor.pose = { enabled: true, weight: 1, joints: [body, ...leftGrip, ...rightGrip] };
    const contentHash = "sha256:" + entry.sha256;
    const snapshot = heldScene([actor, left, right], { ...ATTACHMENT, hash: contentHash, byteSize: entry.byteLength });
    const cache = new Map([[studioBg3dModelCacheKey(actor.modelId, "webgl"), {
      root, record: { id: actor.modelId, contentHash }, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    }]]);
    for (const removed of [[left.id], [right.id], [left.id, right.id]]) {
      const history: StudioBg3dHistoryCommandRefs = {
        historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
      };
      const replace = vi.fn<(scene: StudioBg3dLiveSceneSnapshot) => void>();
      const h: Record<string, unknown> & { removeSceneEntities?: (ids: ReadonlySet<string>) => boolean } = {
        ...history, open: true, modelRenderer: {}, useRef: <T>(current: T) => ({ current }),
        customModels: snapshot.customModels, primitives: [], sceneBaseDocument: snapshot.document,
        selectedIds: new Set(removed), physicsRuntimeSourceRef: { current: snapshot }, modelRootCacheRef: { current: cache },
        createStudioBg3dHistorySnapshot, replaceCanonicalDocumentState: replace, setCanUndo: vi.fn(), setCanRedo: vi.fn(), setError: vi.fn(),
      };
      resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(snapshot));
      attachStudioBg3dEditorSceneOpsHost(h as unknown as StudioBg3dEditorHostBag);
      expect(h.removeSceneEntities?.(new Set(removed))).toBe(true);
      expect(replace).toHaveBeenCalledOnce();
      const result = replace.mock.calls[0][0];
      const expected = [body,
        ...(removed.includes(left.id) ? left.handGrip?.before ?? [] : leftGrip),
        ...(removed.includes(right.id) ? right.handGrip?.before ?? [] : rightGrip)];
      const pose = result.customModels[0].pose;
      expect(pose?.joints).toHaveLength(expected.length);
      expect(pose?.joints).toEqual(expect.arrayContaining(expected));
      expect(result.customModels.slice(1)).toEqual([left, right].filter(item => !removed.includes(item.id)));
      const document = parseStudioBg3dSceneDocument(JSON.stringify(result.document));
      if (!document) throw new Error("손 소품을 삭제한 원고를 열 수 없어요.");
      const opened = hydrateStudioBg3dDocumentToRuntime({
        document, storageModelIdByAttachmentId: new Map(document.attachments.map(item => [item.id, "loaded-" + item.id])),
      });
      expect(opened.diagnostics).toEqual([]);
      expect(opened.customModels.find(item => item.id === actor.id)?.pose).toEqual(pose);
      for (const id of removed) expect(opened.customModels.some(item => item.id === id)).toBe(false);
      expect(stepStudioBg3dCommandHistory(history, "undo")?.state.customModels).toEqual(snapshot.customModels);
      expect(stepStudioBg3dCommandHistory(history, "redo")?.state.customModels).toEqual(result.customModels);
    }
    expect(actor.pose.joints).toEqual([body, ...leftGrip, ...rightGrip]);
  });

  it("인물과 일부 소품을 함께 지우면 남은 소품의 잠금과 월드 위치를 유지하고 양쪽 연결을 해제한다", () => {
    const actor = parentModel(), left = heldItem("left"), right = heldItem("right");
    right.locked = true;
    const snapshot = heldScene([actor, left, right]);
    const before = calculateStudioBg3dThreeWorldMatrix(snapshot.customModels, right.id);
    const releaseHeldArm = vi.fn(() => null);
    for (const removed of [[actor.id], [actor.id, left.id], [actor.id, left.id, right.id]]) {
      const plan = planStudioBg3dSceneEntityRemoval({ snapshot, entityIds: new Set(removed), releaseHeldArm });
      if (!plan.ok) throw new Error(plan.reason);
      expect(plan.snapshot.customModels.map(item => item.id)).toEqual([left.id, right.id].filter(id => !removed.includes(id)));
      for (const item of plan.snapshot.customModels) {
        expect(item.parentId).toBeNull();
        expect(item.handGrip).toBeUndefined();
        const node = plan.snapshot.document.nodes.find(node => node.id === item.id);
        expect(node?.parentId).toBeNull();
        expect(node?.kind === "model" && node.handGrip).toBeUndefined();
        if (item.id !== right.id) continue;
        expect(item.locked).toBe(true);
        expect(node?.locked).toBe(true);
        const after = calculateStudioBg3dThreeWorldMatrix(plan.snapshot.customModels, right.id);
        before?.elements.forEach((value, i) => expect(after?.elements[i]).toBeCloseTo(value, 8));
      }
    }
    expect(releaseHeldArm).not.toHaveBeenCalled();
  });

  it("인물 잠금, 소품 잠금 또는 리그 확인 실패 시 일부만 삭제하지 않는다", () => {
    const actor = parentModel(), prop = heldItem("left");
    const entityIds = new Set([prop.id]);
    const releaseHeldArm = vi.fn(() => actor);
    for (const snapshot of [heldScene([{ ...actor, locked: true }, prop]), heldScene([actor, { ...prop, locked: true }])]) {
      expect(planStudioBg3dSceneEntityRemoval({ snapshot, entityIds, releaseHeldArm })).toMatchObject({
        ok: false, reason: "hand-grip-unavailable", entityId: prop.id,
      });
    }
    expect(releaseHeldArm).not.toHaveBeenCalled();
    const snapshot = heldScene([actor, prop]);
    expect(planStudioBg3dSceneEntityRemoval({ snapshot, entityIds })).toMatchObject({ ok: false });
    expect(planStudioBg3dSceneEntityRemoval({ snapshot, entityIds, releaseHeldArm: () => null })).toMatchObject({ ok: false });
    expect(snapshot.customModels).toEqual([actor, prop]);
  });
});

describe("Studio BG3D persistent model scene-removal preflight", () => {
  it("preserves retained child world transforms and removes every dangling document reference", async () => {
    const parent = parentModel();
    const child = childPrimitive();
    const document = sceneDocument();
    const deletePersistedModel = vi.fn(async () => undefined);
    const beforeWorld = calculateStudioBg3dThreeWorldMatrix([parent, child], child.id);

    const result = await preflightAndDeleteStudioBg3dPersistedModel({
      snapshot: { primitives: [child], customModels: [parent], document },
      storageModelId: parent.modelId,
      attachmentId: ATTACHMENT.id,
      deletePersistedModel,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(deletePersistedModel).toHaveBeenCalledExactlyOnceWith(parent.modelId);
    expect(result.snapshot.customModels).toEqual([]);
    expect(result.snapshot.primitives).toHaveLength(1);
    expect(result.snapshot.primitives[0]?.parentId).toBeNull();
    const afterWorld = calculateStudioBg3dThreeWorldMatrix(
      result.snapshot.primitives,
      child.id,
    );
    expect(afterWorld?.elements).toEqual(beforeWorld?.elements);
    expect(result.snapshot.document.attachments).toEqual([]);
    expect(result.snapshot.document.nodes.map((node) => node.id)).toEqual([child.id]);
    expect(result.snapshot.document.nodes[0]?.parentId).toBeNull();
    expect(result.snapshot.document.nodes[0]?.transform.position).toEqual(
      result.snapshot.primitives[0]?.position,
    );
    expect(result.snapshot.document.shots?.[0]?.nodeVisibility).toEqual([
      { nodeId: child.id, visible: true },
    ]);
  });

  it("replays a durable deletion receipt before hydration with the same lossless detachment", () => {
    const child = childPrimitive();
    const beforeWorld = calculateStudioBg3dThreeWorldMatrix(
      [parentModel(), child],
      child.id,
    );

    const result = planStudioBg3dDeletedAttachmentReconciliation({
      document: sceneDocument(),
      attachmentIds: new Set([ATTACHMENT.id]),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.document.attachments).toEqual([]);
    expect(result.snapshot.document.nodes.map((node) => node.id)).toEqual([child.id]);
    const retainedNode = result.snapshot.document.nodes[0];
    expect(retainedNode?.parentId).toBeNull();
    const afterWorld = retainedNode && calculateStudioBg3dThreeWorldMatrix(
      [{
        ...child,
        parentId: retainedNode.parentId,
        position: [...retainedNode.transform.position],
        rotation: [...retainedNode.transform.rotation],
        scale: [...retainedNode.transform.scale],
      }],
      child.id,
    );
    expect(afterWorld?.elements).toEqual(beforeWorld?.elements);
    expect(result.snapshot.document.shots?.[0]?.nodeVisibility).toEqual([
      { nodeId: child.id, visible: true },
    ]);
  });

  it("does not begin IndexedDB deletion when exact child detachment cannot be preflighted", async () => {
    const parent = parentModel();
    const child = childPrimitive();
    const snapshot = {
      primitives: [child],
      customModels: [parent],
      document: sceneDocument(),
    };
    const deletePersistedModel = vi.fn(async () => undefined);

    const result = await preflightAndDeleteStudioBg3dPersistedModel({
      snapshot,
      storageModelId: parent.modelId,
      attachmentId: ATTACHMENT.id,
      deletePersistedModel,
      resolveReparentTransform: () => null,
    });

    expect(result).toEqual({
      ok: false,
      reason: "detach-transform-unavailable",
      entityId: child.id,
    });
    expect(deletePersistedModel).not.toHaveBeenCalled();
    expect(snapshot.customModels).toEqual([parent]);
    expect(snapshot.primitives).toEqual([child]);
    expect(snapshot.document.attachments).toEqual([ATTACHMENT]);
  });
});
