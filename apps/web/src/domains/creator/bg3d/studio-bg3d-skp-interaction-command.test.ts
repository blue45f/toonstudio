import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { cloneBgCustomModelInstances, duplicateBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dGlbAttachment,
  parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { commitStudioBg3dSkpInteraction, type StudioBg3dSkpInteractionCommandHost } from "./studio-bg3d-skp-interaction-command";
import { STUDIO_BG3D_SKP_NODE_SOURCE_KEY } from "./studio-bg3d-skp-node-source";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import { createStudioBg3dDollyZoomFixture } from "./studio-bg3d-dolly-zoom.test-fixture";

function fixture() {
  const root = new THREE.Group(), part = new THREE.Group(); root.add(part);
  part.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY] = {
    version: 1, path: "0.1", definitionName: "문", guid: "", tag: "", hidden: false,
    properties: { onclick: 'ANIMATE("RotZ",0,90)', rotz: "0" },
  };
  const model: BgCustomModelInstance = { id: "door", modelId: "stored-door", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  const attachment = normalizeStudioBg3dGlbAttachment({ id: "door-glb", name: "문.glb", mime: "model/gltf-binary",
    byteSize: 1024, hash: `sha256:${"a".repeat(64)}`, source: "local-library", rights: { status: "owned", commercialUse: true, attributionRequired: false } });
  if (!attachment) throw new Error("첨부 파일 fixture가 올바르지 않아요.");
  const attachments = { current: new Map([[model.modelId, attachment]]) };
  const document = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels: [model],
    baseDocument: createDefaultStudioBg3dSceneDocument(), attachmentByStorageModelId: attachments.current }).document;
  const live: { current: StudioBg3dCanonicalDocumentSnapshot } = { current: { revision: 0, primitives: [], customModels: [model], document } };
  const commitHistory = vi.fn<StudioBg3dSkpInteractionCommandHost["commitHistory"]>();
  const replace = vi.fn<StudioBg3dSkpInteractionCommandHost["replace"]>((mutation) => {
    live.current = { ...live.current, ...mutation, revision: live.current.revision + 1,
      primitives: [...(mutation.primitives ?? live.current.primitives)], customModels: [...(mutation.customModels ?? live.current.customModels)] };
    return live.current;
  });
  const session: { current: object | null } = { current: {} };
  const isAvailable = vi.fn(() => true), modelRoot = vi.fn<StudioBg3dSkpInteractionCommandHost["modelRoot"]>(() => root);
  const host: StudioBg3dSkpInteractionCommandHost = { live, attachments, session, isAvailable, modelRoot, commitHistory, replace };
  const step = (reset = false) => commitStudioBg3dSkpInteraction(host, { instanceId: model.id, path: "0.1", reset, expectedRevision: live.current.revision });
  return { host, live, root, part, model, attachment, session, attachments, commitHistory, replace, isAvailable, modelRoot, step };
}

describe("구성요소 조작의 실제 정본·히스토리 연결", () => {
  it("실제 돌리 미리보기 중 구성요소 조작은 정본을 유지하고 취소 후 실행한다", () => {
    const f = fixture(), dolly = createStudioBg3dDollyZoomFixture(), original = f.live.current;
    f.isAvailable.mockImplementation(() => !dolly.controller.isActive());
    dolly.controller.arm(); dolly.controller.begin([0, 1, 0], 0, 400); dolly.controller.move(-100);
    expect(f.step).toThrow(); expect(f.live.current).toBe(original); expect(f.commitHistory).not.toHaveBeenCalled();
    dolly.controller.cancel(); f.step(); expect(f.commitHistory).toHaveBeenCalledOnce(); expect(f.live.current.customModels[0]?.skpInteractions).toBeDefined();
  });
  it("한 클릭은 한 명령·한 revision이며 저장/재열기·복제·undo 사본에 보존된다", () => {
    const f = fixture(); f.step();
    expect(f.commitHistory).toHaveBeenCalledTimes(1); expect(f.replace).toHaveBeenCalledTimes(1); expect(f.live.current.revision).toBe(1);
    const state = f.live.current.customModels[0]?.skpInteractions;
    expect(state).toEqual({ version: 1, components: [{ path: "0.1", clicks: 1 }] });
    expect(f.model.skpInteractions).toBeUndefined(); expect(f.part.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    const serialized = serializeStudioBg3dSceneDocument(f.live.current.document); if (!serialized) throw new Error("저장 실패");
    const parsed = parseStudioBg3dSceneDocument(serialized); if (!parsed) throw new Error("재열기 실패");
    const restored = hydrateStudioBg3dDocumentToRuntime({ document: parsed, storageModelIdByAttachmentId: new Map([[f.attachment.id, f.model.modelId]]) });
    expect(restored.ok).toBe(true); expect(restored.customModels[0]?.skpInteractions).toEqual(state);
    const model = restored.customModels[0]; if (!model) throw new Error("복원 모델 없음");
    for (const copy of [duplicateBgCustomModelInstance(model), ...cloneBgCustomModelInstances([model])]) {
      expect(copy.skpInteractions).toEqual(state); expect(copy.skpInteractions).not.toBe(model.skpInteractions);
      expect(copy.skpInteractions?.components[0]).not.toBe(model.skpInteractions?.components[0]);
    }
    const before = f.commitHistory.mock.calls[0]?.[3];
    expect(before?.customModels[0]?.skpInteractions).toBeUndefined();
    f.step(true); expect(f.live.current.customModels[0]?.skpInteractions).toBeUndefined();
    expect(serializeStudioBg3dSceneDocument(f.live.current.document)).not.toContain("skpInteractions");
  });

  it.each(["busy", "stale", "locked", "hidden", "source-missing", "unsupported"] as const)("%s일 때 history와 장면을 변경하지 않는다", (reason) => {
    const f = fixture();
    if (reason === "busy") f.isAvailable.mockReturnValue(false);
    if (reason === "stale") f.live.current = { ...f.live.current, revision: 1 };
    if (reason === "locked") f.live.current = { ...f.live.current, customModels: [{ ...f.model, locked: true }] };
    if (reason === "hidden") f.part.visible = false;
    if (reason === "source-missing") f.modelRoot.mockReturnValue(null);
    if (reason === "unsupported") f.part.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY].properties.onclick = 'ANIMATE("RotZ",0,parent!angle)';
    expect(() => commitStudioBg3dSkpInteraction(f.host, { instanceId: f.model.id, path: "0.1", expectedRevision: 0 })).toThrow();
    expect(f.commitHistory).not.toHaveBeenCalled(); expect(f.replace).not.toHaveBeenCalled();
  });

  it("최종 캐시 재검사에서 세션 또는 revision이 바뀌어도 쓰지 않는다", () => {
    for (const kind of ["session", "revision"] as const) {
      const f = fixture(); let reads = 0;
      f.modelRoot.mockImplementation(() => {
        reads += 1;
        if (reads === 2) {
          if (kind === "session") f.session.current = {};
          else f.live.current = { ...f.live.current, revision: 3 };
        }
        return f.root;
      });
      expect(f.step).toThrow(/검증 중/u); expect(f.commitHistory).not.toHaveBeenCalled(); expect(f.replace).not.toHaveBeenCalled();
    }
  });

  it("잘못된 상태와 프리미티브의 잘못된 조작 키는 엄격 저장에서 거부한다", () => {
    const f = fixture();
    const bad = { ...f.live.current.document, nodes: f.live.current.document.nodes.map((node) => ({ ...node, skpInteractions: { version: 1, components: [{ path: "0.1", clicks: -1 }] } })) };
    expect(serializeStudioBg3dSceneDocument(bad)).toBeNull();
    const primitive = { id: "box", name: "상자", kind: "primitive", primitiveKind: "box", color: "#ffffff",
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, parentId: null, visible: true, locked: false,
      castsShadow: true, receivesShadow: true, skpInteractions: { version: 1, components: [] } };
    expect(serializeStudioBg3dSceneDocument({ ...f.live.current.document, nodes: [primitive] })).toBeNull();
  });
});
