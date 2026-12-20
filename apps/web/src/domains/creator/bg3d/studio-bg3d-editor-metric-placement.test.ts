import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { create as createSkpBuilder } from "openskp";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { applyOrDeferStudioBg3dHistoryCamera, type StudioBg3dPendingCameraTarget } from "./studio-bg3d-camera-history-transition";
import { createStudioBg3dHistorySnapshot, studioBg3dHistoryDocumentAtView } from "./studio-bg3d-editor-derivations";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import {
  commitStudioBg3dHistoryTransition,
  resetStudioBg3dCommandHistory,
  stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { attachStudioBg3dEditorPlacementHost } from "./studio-bg3d-editor-placement-host";
import { loadStudioBg3dMetricAttachment, resolveStudioBg3dMetricPlacementScale } from "./studio-bg3d-model-metric-placement";
import { StudioBg3dModelMetricPolicyError } from "./studio-bg3d-model-metric-policy";
import { convertStudioBg3dModelFilesToGlb } from "./studio-bg3d-model-import";
import { StudioBg3dModelPlacementAdmissionError, assertStudioBg3dModelAttachmentAdmission } from "./studio-bg3d-model-placement-admission";
import { computeStudioBg3dAutoFitScale } from "./studio-bg3d-model-scale-contract";
import { createStudioBg3dPlacementSession, transitionStudioBg3dPlacementSession } from "./studio-bg3d-placement-session";
import { createDefaultStudioBg3dSceneDocument, STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS, STUDIO_BG3D_GLB_MIME, normalizeStudioBg3dGlbAttachment } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { readStudioBg3dSkpMetricImport } from "./studio-bg3d-skp-metric-provenance";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

vi.mock("./studio-bg3d-editor-runtime-bindings", async () => {
  const { readStudioBg3dModelCacheEntry } = await import("./studio-bg3d-model-material-variant");
  return { readStudioBg3dModelCacheEntry };
});
afterEach(() => { vi.unstubAllGlobals(); });

class MetricFileReader {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob): void {
    void blob.arrayBuffer().then((buffer) => { this.result = buffer; this.onloadend?.(); }, () => this.onerror?.());
  }
}

async function convertedSkpCache(extentInches: number) {
  vi.stubGlobal("FileReader", MetricFileReader);
  const builder = createSkpBuilder();
  builder.addFace([[0, 0, 0], [extentInches, 0, 0], [extentInches, extentInches, 0], [0, extentInches, 0]]);
  builder.addFace([[0, 0, extentInches], [extentInches, 0, extentInches], [extentInches, extentInches, extentInches], [0, extentInches, extentInches]]);
  const bytes = new Uint8Array(builder.toBytes());
  const converted = await convertStudioBg3dModelFilesToGlb([new File([bytes], "room.skp")], {
    executionBackend: "direct", skp: { resolveUnit: async () => ({ kind: "keep" }) },
  });
  const loaded = await new GLTFLoader().parseAsync(await converted[0].arrayBuffer(), "");
  const authoredSize = new THREE.Box3().setFromObject(loaded.scene, true).getSize(new THREE.Vector3());
  const normalizationScale = computeStudioBg3dAutoFitScale([authoredSize.x, authoredSize.y, authoredSize.z]);
  loaded.scene.scale.setScalar(normalizationScale);
  return { cached: { root: loaded.scene, normalizationScale }, authoredSize };
}

function modelAttachment(metricPolicy?: "authored-metres") {
  const attachment = normalizeStudioBg3dGlbAttachment({
    id: "metric-attachment", name: "방.glb", hash: `sha256:${"a".repeat(64)}`,
    mime: STUDIO_BG3D_GLB_MIME, byteSize: 1024, source: "upload", metricPolicy,
    rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!attachment) throw new Error("모델 연결 정보가 올바르지 않습니다.");
  return attachment;
}

function host(instanceScale?: readonly [number, number, number], locationHash?: `sha256:${string}`) {
  const begun = transitionStudioBg3dPlacementSession(createStudioBg3dPlacementSession(), {
    type: "begin", assetId: "metric-asset", storageId: "storage-model", placementToken: "metric-placement",
    sourceKind: "asset-library", floorPoint: [0, 0],
  });
  if (!begun.ok) throw new Error("배치 세션을 시작하지 못했습니다.");
  const sourceRef: { current: StudioBg3dCanonicalDocumentSnapshot } = { current: { primitives: [], customModels: [], document: createDefaultStudioBg3dSceneDocument(), revision: 0 } };
  const replace = vi.fn<(mutation: { customModels: readonly BgCustomModelInstance[] }) => void>(mutation => {
    sourceRef.current = { ...sourceRef.current, customModels: [...mutation.customModels], revision: sourceRef.current.revision + 1 };
  });
  const history = vi.fn<StudioBg3dEditorHostBag["commitImmediateHistoryTransition"]>();
  const pendingInitialCameraRef: StudioBg3dPendingCameraTarget = { current: null };
  const attachment = modelAttachment("authored-metres");
  const record = createStudioBg3dCacheTestRecord("storage-model", locationHash);
  const error = vi.fn();
  const bag: Record<string, unknown> = {
    THREE, createBgCustomModelInstance, transitionStudioBg3dPlacementSession, assertStudioBg3dModelAttachmentAdmission,
    StudioBg3dModelPlacementAdmissionError, STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
    operation: "insert", viewportApiRef: { current: null }, pendingInitialCameraRef,
    applyOrDeferStudioBg3dHistoryCamera, studioBg3dHistoryDocumentAtView,
    placementSessionRef: { current: begun.state }, canAdmitSceneNodes: () => true,
    placementTokenSequenceRef: { current: 1 },
    modelRootCacheRef: { current: new Map([[studioBg3dModelCacheKey("storage-model", "webgl"), createStudioBg3dCacheTestEntry(record)]]) },
    placementPreviewAsset: { modelId: "storage-model", name: "방", size: [20, 12, 8], localInsertionPoint: [3, -2, 5], instanceScale },
    physicsRuntimeSourceRef: sourceRef,
    attachmentByStorageModelIdRef: { current: new Map([["storage-model", { ...attachment, hash: record.contentHash }]]) },
    commitImmediateHistoryTransition: history, replaceCanonicalDocumentState: replace, setError: error,
    setPlacementSession: vi.fn(), setSelectedIds: vi.fn(), setRefTick: vi.fn(), setPlacementPreviewAsset: vi.fn(), setSurfaceSnapStatus: vi.fn(),
  };
  attachStudioBg3dEditorPlacementHost(bag as unknown as StudioBg3dEditorHostBag);
  return { bag, replace, history, error, pendingInitialCameraRef };
}

function callHost(bag: Record<string, unknown>, name: string, ...args: readonly unknown[]) {
  const callback = bag[name];
  if (typeof callback !== "function") throw new Error(`호스트 함수가 없습니다: ${name}`);
  callback(...args);
}

describe("에디터의 원본 미터 모델 배치", () => {
  const cases: readonly { readonly scale?: readonly [number, number, number] }[] = [{ scale: [10, 10, 10] }, {}];
  it.each(cases)("최종 배율 $scale를 실제 포인터 배치·즉시 이력·문서 변경에 전달한다", ({ scale }) => {
    const { bag, replace, history, error } = host(scale);
    callHost(bag, "rotateCustomModelPlacement", 90);
    callHost(bag, "commitCustomModelPlacement", { floorPoint: [30, 40] }, false);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledTimes(1);
    const placed = replace.mock.calls[0]?.[0].customModels[0];
    if (!placed) throw new Error("배치한 모델이 없습니다.");
    expect(placed.scale).toEqual(scale ?? [1, 1, 1]);
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...placed.rotation));
    const insertionPoint = new THREE.Vector3(3, -2, 5).applyQuaternion(orientation).add(new THREE.Vector3(...placed.position));
    expect(insertionPoint.distanceTo(new THREE.Vector3(30, 0.01, 40))).toBeLessThan(1e-10);
    expect(error).toHaveBeenLastCalledWith(null);
  });

  it("첫 승강장 배치와 추천 구도·조명을 한 번에 기록하고 되돌린다", () => {
    const location = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "seoul_subway_platform.glb");
    if (!location) throw new Error("승강장 배경이 없습니다.");
    const { bag, history, replace, pendingInitialCameraRef } = host(undefined, location.sha256);
    callHost(bag, "commitCustomModelPlacement");
    expect(history).toHaveBeenCalledOnce();
    const [primitives, customModels, document, before, options] = history.mock.calls[0];
    if (!before || !options?.preserveBeforeCamera) throw new Error("배치 전 구도와 이력이 없습니다.");
    expect(replace).toHaveBeenCalledExactlyOnceWith({ customModels, document });
    expect(document.camera).toBe(pendingInitialCameraRef.current);
    expect(document.camera).not.toEqual(before.document.camera);
    expect(document.lighting).not.toEqual(before.document.lighting);
    expect(document.background).toMatchObject({ mode: "color", fogEnabled: true });
    expect(document.render).toEqual(before.document.render);
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    const after = createStudioBg3dHistorySnapshot({ primitives, customModels, document });
    resetStudioBg3dCommandHistory(refs, before);
    commitStudioBg3dHistoryTransition(refs, { before, after, commandId: options.commandId });
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toEqual(createStudioBg3dHistorySnapshot(before));
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toEqual(after);
  });

  it("잘못된 미리보기 배율은 클릭해도 이력이나 실제 장면을 변경하지 않는다", () => {
    const { bag, replace, history, error } = host([1001, 1001, 1001]);
    callHost(bag, "commitCustomModelPlacement", { floorPoint: [30, 40] }, false);
    expect(replace).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining("배율 범위"));
  });

  it("사용자 배율·벽 법선 이동을 보존해 Ctrl 반복 클릭마다 하나의 모델과 하나의 이력만 추가한다", () => {
    const { bag, replace, history } = host([10, 10, 10]);
    callHost(bag, "moveCustomModelPlacement", { surfaceHit: { point: [3, 4, 5], normal: [1, 0, 0] } }, false);
    callHost(bag, "scaleCustomModelPlacement", 2); callHost(bag, "offsetCustomModelPlacement", 0.3);
    expect(history).not.toHaveBeenCalled();
    callHost(bag, "commitCustomModelPlacement", undefined, false, true);
    callHost(bag, "commitCustomModelPlacement");
    callHost(bag, "commitCustomModelPlacement");
    expect(replace).toHaveBeenCalledTimes(2); expect(history).toHaveBeenCalledTimes(2);
    const models = replace.mock.calls[1]?.[0].customModels; expect(models).toHaveLength(2);
    for (const model of models ?? []) {
      expect(model.scale).toEqual([20, 20, 20]);
      const bottom = new THREE.Vector3(3, -2, 5).multiplyScalar(2).applyEuler(new THREE.Euler(...model.rotation)).add(new THREE.Vector3(...model.position));
      expect(bottom.distanceTo(new THREE.Vector3(3.31, 4, 5))).toBeLessThan(1e-9);
    }
    expect(models?.[0].id).not.toBe(models?.[1].id);
  });

  it("실제 SKP 바이트→GLB→공유 캐시→문서 복원 후 원본 2.54m 형상을 유지한다", async () => {
    const { cached, authoredSize } = await convertedSkpCache(100);
    expect(readStudioBg3dSkpMetricImport(cached.root)).toBe("authored-metres");
    expect(authoredSize.toArray()).toEqual([expect.closeTo(2.54, 5), expect.closeTo(2.54, 5), expect.closeTo(2.54, 5)]);
    const base = modelAttachment();
    const attachment = await loadStudioBg3dMetricAttachment(base, undefined, base.hash, cached);
    const scale = resolveStudioBg3dMetricPlacementScale(attachment, cached);
    const saved = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels: [createBgCustomModelInstance("storage-model", 0, scale)], attachmentByStorageModelId: new Map([["storage-model", attachment]]) });
    const restored = hydrateStudioBg3dDocumentToRuntime({ document: saved.document, storageModelIdByAttachmentId: new Map([[attachment.id, "restored-model"]]) });
    const instance = restored.customModels[0];
    if (!instance) throw new Error("원본 미터 모델을 복원하지 못했습니다.");
    const instanceRoot = new THREE.Group();
    instanceRoot.scale.fromArray(instance.scale);
    instanceRoot.add(cached.root);
    const finalSize = new THREE.Box3().setFromObject(instanceRoot, true).getSize(new THREE.Vector3());
    expect(finalSize.distanceTo(authoredSize)).toBeLessThan(1e-10);
  });

  it("배치 실패 후 남은 실제 SKP GLB도 편의 메타데이터 없이 정책을 읽어 2m 재배치를 거부한다", async () => {
    const { cached, authoredSize } = await convertedSkpCache(100_000);
    expect(authoredSize.x).toBeCloseTo(2540, 3);
    expect(() => resolveStudioBg3dMetricPlacementScale(modelAttachment("authored-metres"), cached)).toThrow(StudioBg3dModelMetricPolicyError);
    const base = modelAttachment();
    const retryAttachment = await loadStudioBg3dMetricAttachment(base, undefined, base.hash, cached);
    expect(retryAttachment.metricPolicy).toBe("authored-metres");
    expect(() => resolveStudioBg3dMetricPlacementScale(retryAttachment, cached)).toThrow(StudioBg3dModelMetricPolicyError);
  });

  it("마지막 미리보기 좌표와 회전을 확인할 때 정본 및 이력을 한 번만 갱신한다", () => {
    const { bag, replace, history } = host();
    callHost(bag, "moveCustomModelPlacement", { floorPoint: [25, 11] }, false);
    callHost(bag, "moveCustomModelPlacement", { floorPoint: [7, -4] }, false);
    callHost(bag, "rotateCustomModelPlacement", "clockwise");
    expect(replace).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();

    callHost(bag, "commitCustomModelPlacement");
    callHost(bag, "commitCustomModelPlacement");
    expect(replace).toHaveBeenCalledOnce();
    expect(history).toHaveBeenCalledOnce();
    const placed = replace.mock.calls[0]?.[0].customModels[0];
    if (!placed) throw new Error("배치한 모델이 없습니다.");
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...placed.rotation));
    const insertionPoint = new THREE.Vector3(3, -2, 5).applyQuaternion(orientation).add(new THREE.Vector3(...placed.position));
    expect(insertionPoint.distanceTo(new THREE.Vector3(7, 0.01, -4))).toBeLessThan(1e-10);
    expect(THREE.MathUtils.radToDeg(placed.rotation[1])).toBeCloseTo(-15);
  });

  it("바깥쪽 모서리가 한계를 넘으면 배치를 보류하고 장면 안에서 다시 확정할 수 있다", () => {
    const { bag, replace, history, error } = host();
    callHost(bag, "commitCustomModelPlacement", { floorPoint: [9999, 0] }, false);
    expect(error).toHaveBeenCalledWith("위치 또는 배율 범위를 벗어나 배치를 확정하지 않았어요.");
    expect(replace).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();
    callHost(bag, "commitCustomModelPlacement", { floorPoint: [30, 40] }, false);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledTimes(1);
  });

  it("미리보기를 취소하면 이어서 확정을 눌러도 정본과 이력을 바꾸지 않는다", () => {
    const { bag, replace, history } = host();
    callHost(bag, "moveCustomModelPlacement", { floorPoint: [7, -4] }, false);
    callHost(bag, "cancelCustomModelPlacement");
    callHost(bag, "commitCustomModelPlacement");
    expect(replace).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();
  });
});
