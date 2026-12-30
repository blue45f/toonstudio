// @vitest-environment jsdom
import { createHash, webcrypto } from "node:crypto";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Box3, BoxGeometry, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StudioBg3dAssetLibraryPanel } from "./StudioBg3dAssetLibraryPanel";
import { isVerifiedBg3dModelRecord, normalizeBg3dModelRights } from "./bg3d-model-library";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { createStudioBg3dModelImportActions, type StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { createModelImportContext } from "./studio-bg3d-model-import.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { createStudioBg3dPlacementSession } from "./studio-bg3d-placement-session";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";

// 파일 검증·보관함·GPU만 대역으로 두고, 화면의 파일 선택부터 첨부·이력까지 실제 경로를 쓴다.
const runtime = vi.hoisted(() => ({
  convert: vi.fn<typeof import("./studio-bg3d-model-import").convertStudioBg3dModelFilesToGlb>(),
  save: vi.fn<typeof import("./studio-bg3d-model-library-loader").importVerifiedBg3dModelsAtomicallyV12>(),
  get: vi.fn<typeof import("./studio-bg3d-model-library-loader").getStoredBg3dModelV12>(),
  list: vi.fn<typeof import("./studio-bg3d-model-library-loader").listBg3dModelLibraryEntriesV12>(),
  admit: vi.fn<typeof import("./studio-bg3d-model-runtime-admission").admitAndCacheStudioBg3dModel>(),
}));
vi.mock("./studio-bg3d-model-import", async original => ({
  ...(await original<typeof import("./studio-bg3d-model-import")>()),
  convertStudioBg3dModelFilesToGlb: runtime.convert,
}));
vi.mock("./studio-bg3d-model-library-loader", async original => ({
  ...(await original<typeof import("./studio-bg3d-model-library-loader")>()),
  importVerifiedBg3dModelsAtomicallyV12: runtime.save, getStoredBg3dModelV12: runtime.get, listBg3dModelLibraryEntriesV12: runtime.list,
}));
vi.mock("./studio-bg3d-model-runtime-admission", async original => ({
  ...(await original<typeof import("./studio-bg3d-model-runtime-admission")>()), admitAndCacheStudioBg3dModel: runtime.admit,
}));

const release: Array<() => void> = [];
beforeEach(() => { vi.resetAllMocks(); vi.stubGlobal("crypto", webcrypto); });
afterEach(async () => {
  cleanup();
  for (const dispose of release.splice(0)) dispose();
  await studioBg3dModalOperationCoordinator.waitForSceneMutationLane();
  vi.unstubAllGlobals();
});

function file(i: number, name = `prop-${i}.glb`) {
  const bytes = new Uint8Array(32).fill(i);
  return Object.assign(new File([bytes], name, { type: "model/gltf-binary" }), { arrayBuffer: async () => bytes.buffer });
}

function setup(count = 2) {
  const document = createDefaultStudioBg3dSceneDocument();
  const mocks = createModelImportContext();
  const session = studioBg3dModalOperationCoordinator.beginSession();
  release.push(() => studioBg3dModalOperationCoordinator.endSession(session));
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const commit = vi.fn<StudioBg3dModelImportActionsContext["commitImmediateHistoryTransition"]>(
    (primitives, customModels, next, before, meta) => {
      if (!before) throw new Error("가져오기 전 장면이 필요합니다.");
      commitStudioBg3dHistoryTransition(history, { before, ...meta,
        after: createStudioBg3dHistorySnapshot({ primitives: [...primitives], customModels: [...customModels], document: next }) });
    },
  );
  const objects = new Map<string, Mesh>();
  const ctx: StudioBg3dModelImportActionsContext = {
    ...mocks, primitiveObjectsRef: { current: objects }, modalAssetSessionRef: { current: session },
    isModalAssetSessionCurrent: value => studioBg3dModalOperationCoordinator.isCurrent(value),
    physicsRuntimeSourceRef: { current: { primitives: [], customModels: [], document } },
    placementSessionRef: { current: createStudioBg3dPlacementSession() },
    destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() },
    deviceQuality: resolveStudioBg3dDeviceQuality({ document, mode: "edit", signals: {} }),
    sceneBaseDocument: document, commitImmediateHistoryTransition: commit, materialBackend: "webgl",
  };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(ctx.physicsRuntimeSourceRef.current));
  const files = Array.from({ length: count }, (_, i) => file(i));
  const records = files.map((blob, i) => {
    const cached = createStudioBg3dCacheTestRecord(`prop-${i}`,
      `sha256:${createHash("sha256").update(new Uint8Array(32).fill(i)).digest("hex")}`);
    // 캐시 대역의 빈 출처 문구는 실제 보관함에서 생략된다. 첨부 검증에는 저장 형식과 같은 기록을 쓴다.
    const record = { ...cached, blob, rights: normalizeBg3dModelRights(cached.rights) };
    expect(isVerifiedBg3dModelRecord(record)).toBe(true);
    return record;
  });
  const entries = records.map((record, i) => {
    const normalizationScale = i % 2 ? 2 : 0.25;
    const entry = { ...createStudioBg3dCacheTestEntry(record), normalizationScale };
    const mesh = new Mesh(new BoxGeometry(0.5 + 0.2 * (i % 6), 0.25 + i * 0.3, 1.5 - (i % 4) * 0.4), new MeshBasicMaterial());
    mesh.position.set(0.33 + i, -2 + i, 1.5 - i);
    entry.root.add(mesh);
    entry.root.scale.setScalar(normalizationScale);
    release.push(() => { mesh.geometry.dispose(); mesh.material.dispose(); });
    return entry;
  });
  const onAdmission = vi.fn<(index: number) => void>();
  runtime.convert.mockImplementation(async files => [...files]);
  runtime.save.mockResolvedValue(records);
  runtime.get.mockImplementation(async id => records.find(record => record.id === id) ?? null);
  runtime.list.mockResolvedValue([]);
  runtime.admit.mockImplementation(async args => {
    const i = records.findIndex(record => record === args.record);
    const entry = entries[i];
    if (!entry) throw new Error("보관한 모델을 찾지 못했습니다.");
    args.cache.set(studioBg3dModelCacheKey(args.record.id, "webgl"), entry);
    args.onCacheEntryCreated?.(args.record.id, entry);
    onAdmission(i);
    return entry;
  });
  const actions = createStudioBg3dModelImportActions(ctx);
  let running: Promise<void> | undefined;
  render(<StudioBg3dAssetLibraryPanel entries={[]} libraryStatus="ready" isUploading={false} importProgress={null}
    isRestoringScene={false} deletingModelId={null} deviceProfileLabel="데스크톱" onCancelImport={vi.fn()}
    onFileChange={(event, rights, mode) => { running = actions.handleUploadModelFiles(event, rights, mode); }}
    onAdd={vi.fn()} onDelete={vi.fn()} />);
  const pick = async (button: string, selected: File[] = files) => {
    running = undefined;
    fireEvent.click(screen.getByRole("button", { name: button }));
    fireEvent.change(screen.getByLabelText("보관하거나 펼쳐 놓을 GLB 선택"), { target: { files: selected } });
    if (!running) throw new Error("파일 선택이 가져오기로 이어지지 않았습니다.");
    await running;
  };
  return { ctx, mocks, history, commit, actions, pick, objects, entries, files, onAdmission };
}

it("보관함만 추가할 때 권리 입력을 공유하고 장면 예산·이력·선택·GPU를 사용하지 않는다", async () => {
  const f = setup();
  f.mocks.canAdmitSceneNodes.mockReturnValue(false);
  fireEvent.click(screen.getByText("이용 권리 기록"));
  fireEvent.click(screen.getByRole("radio", { name: /구매·허가/ }));
  for (const name of ["보관함에만 추가", "바닥에 펼쳐 놓기"]) {
    expect(screen.getByRole("button", { name }).matches(":disabled")).toBe(true);
  }
  fireEvent.change(screen.getByLabelText(/라이선스·구매처 이름/), { target: { value: "CC BY 4.0" } });
  fireEvent.click(screen.getByLabelText("작품에 출처 표기가 필요함"));
  fireEvent.change(screen.getByLabelText(/출처 표기 문구/), { target: { value: "작가 · 소품 · CC BY 4.0" } });
  await f.pick("보관함에만 추가");
  expect(runtime.save).toHaveBeenCalledOnce();
  const inputs = runtime.save.mock.calls[0]?.[0];
  expect(inputs).toHaveLength(2);
  for (const input of inputs ?? []) {
    if (!("file" in input)) throw new Error("소품 파일에 이용 범위가 없습니다.");
    expect(input.rights).toMatchObject({ status: "licensed", licenseName: "CC BY 4.0", attributionRequired: true,
      attribution: "작가 · 소품 · CC BY 4.0" });
    expect(input.ingress).toEqual({ kind: "user-file", modelFileExport: "allowed" });
  }
  expect(f.mocks.setModelLibrary).toHaveBeenCalledWith([]);
  expect(f.mocks.setModelLibraryStatus).toHaveBeenCalledWith("ready");
  expect(f.mocks.setSurfaceSnapStatus).toHaveBeenCalledWith(expect.objectContaining({ tone: "success" }));
  expect(f.mocks.canAdmitSceneNodes).not.toHaveBeenCalled();
  expect(runtime.admit).not.toHaveBeenCalled();
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.mocks.setSelectedIds).not.toHaveBeenCalled();
  expect(f.mocks.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  expect(f.ctx.attachmentByStorageModelIdRef.current.size).toBe(0);
});

it("14개 소품과 이름만 다른 중복을 한 번에 접지하고 원본 크기·재열기·실행 취소를 보존한다", async () => {
  const f = setup(14);
  await f.pick("바닥에 펼쳐 놓기", [...f.files, file(0, "duplicate.glb")]);
  expect(runtime.save).toHaveBeenCalledOnce();
  expect(f.mocks.canAdmitSceneNodes).toHaveBeenCalledWith(14);
  expect(f.commit).toHaveBeenCalledOnce();
  const models = f.commit.mock.calls[0][1];
  expect(models).toHaveLength(14);
  const boxes = models.map((model, i) => {
    const cached = f.entries[i];
    expect(model.modelId).toBe(cached.record.id);
    expect(model.scale).toEqual(Array(3).fill(1 / cached.normalizationScale));
    const box = new Box3().setFromObject(cached.root, true);
    box.min.multiplyScalar(model.scale[0]);
    box.max.multiplyScalar(model.scale[0]);
    box.translate(new Vector3(...model.position));
    expect(box.min.y).toBeCloseTo(0, 6);
    return box;
  });
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) expect(a.intersectsBox(b)).toBe(false);
  }
  expect(boxes[0].min.z).toBeGreaterThan(boxes[13].max.z);
  const saved = adaptStudioBg3dRuntimeToDocument({
    primitives: [], customModels: [...models], baseDocument: f.ctx.sceneBaseDocument,
    attachmentByStorageModelId: f.ctx.attachmentByStorageModelIdRef.current,
  });
  expect(saved.diagnostics).toEqual([]);
  const restored = hydrateStudioBg3dDocumentToRuntime({
    document: saved.document, storageModelIdByAttachmentId: f.ctx.storageModelIdByAttachmentIdRef.current,
  });
  expect(restored.diagnostics).toEqual([]);
  expect(restored.customModels.map(m => [m.id, m.position, m.scale])).toEqual(models.map(m => [m.id, m.position, m.scale]));
  expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.customModels).toEqual([]);
  expect(stepStudioBg3dCommandHistory(f.history, "redo")?.state.customModels).toEqual(models);
});

it("기존 장면의 잠긴 물체와 겹치지 않도록 오른쪽에만 추가한다", async () => {
  const f = setup();
  const obstacle = new Mesh(new BoxGeometry(4, 1, 4), new MeshBasicMaterial());
  obstacle.position.set(2, 0.5, 0);
  release.push(() => { obstacle.geometry.dispose(); obstacle.material.dispose(); });
  f.objects.set("table", obstacle);
  const scene = f.ctx.physicsRuntimeSourceRef.current;
  scene.primitives.push({ id: "table", kind: "box", color: "#ffffff", locked: true,
    position: [2, 0.5, 0], rotation: [0, 0, 0], scale: [4, 1, 4] });
  resetStudioBg3dCommandHistory(f.history, createStudioBg3dHistorySnapshot(scene));
  await f.pick("바닥에 펼쳐 놓기");
  expect(f.commit).toHaveBeenCalledOnce();
  expect(f.commit.mock.calls[0][0]).toEqual(scene.primitives);
  for (const [i, model] of f.commit.mock.calls[0][1].entries()) {
    const local = new Box3().setFromObject(f.entries[i].root, true);
    expect(local.min.x * model.scale[0] + model.position[0]).toBeGreaterThan(4);
  }
});

it.each(["전환", "취소", "촬영", "복원", "디코드 실패", "인물"] as const)("%s 도중 일부만 배치하거나 첨부·캐시를 남기지 않는다", async cause => {
  const f = setup();
  f.onAdmission.mockImplementation(i => {
    if (i !== 1) return;
    if (cause === "전환") f.ctx.physicsRuntimeSourceRef.current = { ...f.ctx.physicsRuntimeSourceRef.current };
    if (cause === "취소") f.ctx.modelImportAbortRef.current?.abort();
    if (cause === "촬영") f.ctx.captureInFlightRef.current = true;
    if (cause === "복원") f.ctx.sceneRestoreAbortRef.current = new AbortController();
    if (cause === "인물") f.mocks.genericModelClassifications.set(f.entries[i].record.id, "character");
    if (cause === "디코드 실패") throw new Error("decode");
  });
  await f.pick("바닥에 펼쳐 놓기");
  expect(runtime.admit).toHaveBeenCalledTimes(2);
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.mocks.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  expect(f.mocks.setSelectedIds).not.toHaveBeenCalled();
  expect(f.ctx.attachmentByStorageModelIdRef.current.size).toBe(0);
  expect(f.ctx.storageModelIdByAttachmentIdRef.current.size).toBe(0);
  expect(f.ctx.modelRootCacheRef.current.size).toBe(0);
  for (const entry of f.entries) expect(entry.dispose).toHaveBeenCalledOnce();
});

it("원본 삭제 중에는 펼치지 않고, 취소할 때 같은 원본의 기존 캐시는 보존한다", async () => {
  const f = setup();
  const guard = f.ctx.destructiveMutationGuardRef.current;
  const lease = guard.begin();
  if (!lease) throw new Error("원본 삭제 잠금 실패");
  await f.pick("바닥에 펼쳐 놓기");
  expect(runtime.save).not.toHaveBeenCalled();
  expect(runtime.admit).not.toHaveBeenCalled();
  guard.finish(lease);
  const retained = createStudioBg3dCacheTestEntry(f.entries[0].record, "webgpu");
  const key = studioBg3dModelCacheKey(retained.record.id, "webgpu");
  f.ctx.modelRootCacheRef.current.set(key, retained);
  f.onAdmission.mockImplementation(() => f.ctx.modelImportAbortRef.current?.abort());
  await f.pick("바닥에 펼쳐 놓기");
  expect(runtime.admit).toHaveBeenCalledOnce();
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.entries[0].dispose).toHaveBeenCalledOnce();
  expect(f.ctx.modelRootCacheRef.current.size).toBe(1);
  expect(f.ctx.modelRootCacheRef.current.get(key)).toBe(retained);
  expect(retained.dispose).not.toHaveBeenCalled();
});

it("내용이 같은 모델만 고르면 보관 후 디코드하지 않고 단일 GLB는 일반 배치로 다시 가져온다", async () => {
  const f = setup(1);
  await f.pick("바닥에 펼쳐 놓기", [f.files[0], file(0, "같은-소품.glb")]);
  expect(runtime.save).toHaveBeenCalledOnce();
  expect(runtime.admit).not.toHaveBeenCalled();
  expect(f.mocks.canAdmitSceneNodes).not.toHaveBeenCalled();
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.mocks.setError).toHaveBeenLastCalledWith(expect.stringContaining("서로 다른 소품"));
  expect(await f.actions.importModelFiles(f.files, f.entries[0].record.rights)).toBe(true);
  expect(f.commit).toHaveBeenCalledOnce();
  expect(f.commit.mock.calls[0][1]).toHaveLength(1);
  expect(f.commit.mock.calls[0][1][0].scale).toEqual([1, 1, 1]);
});

it.each(["보관함에만 추가", "바닥에 펼쳐 놓기"])("%s 저장 실패를 임시 배치로 바꾸지 않는다", async button => {
  const f = setup();
  runtime.save.mockRejectedValueOnce(new Error("SqliteUnavailableError: Studio OPFS SQLite is already owned by another page"));
  await f.pick(button);
  expect(runtime.save).toHaveBeenCalledOnce();
  expect(runtime.admit).not.toHaveBeenCalled();
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.mocks.setSurfaceSnapStatus).not.toHaveBeenCalled();
  expect(f.mocks.setError).toHaveBeenLastCalledWith(expect.any(String));
});

it("저장소에서 읽은 모델 하나라도 권리 기록이 손상돼 있으면 첨부와 디코드를 모두 보류한다", async () => {
  const f = setup();
  const [first, second] = f.entries;
  const invalid = { ...second.record, rights: { ...second.record.rights, attribution: "" } };
  expect(isVerifiedBg3dModelRecord(invalid)).toBe(false);
  runtime.get.mockResolvedValueOnce(first.record).mockResolvedValueOnce(invalid);
  await f.pick("바닥에 펼쳐 놓기");
  expect(runtime.save).toHaveBeenCalledOnce();
  expect(runtime.get).toHaveBeenCalledTimes(2);
  expect(runtime.admit).not.toHaveBeenCalled();
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.ctx.attachmentByStorageModelIdRef.current.size).toBe(0);
  expect(f.ctx.storageModelIdByAttachmentIdRef.current.size).toBe(0);
  expect(f.mocks.setError).toHaveBeenLastCalledWith(expect.any(String));
});

it("묶음 전용 동작은 단일 모델·VRM을 받지 않고 직접 지정한 좌표를 바꾸지 않는다", async () => {
  const f = setup();
  await f.pick("바닥에 펼쳐 놓기", [f.files[0]]);
  await f.pick("보관함에만 추가", [file(0, "actor.vrm")]);
  expect(runtime.save).not.toHaveBeenCalled();
  const positions = [[2, 0, 5], [2, 0, -3]] as const;
  expect(await f.actions.importModelFiles(f.files, f.entries[0].record.rights, undefined, undefined,
    positions.map(position => ({ classification: "prop", position })))).toBe(true);
  for (const [i, model] of f.commit.mock.calls[0][1].entries()) {
    const center = new Box3().setFromObject(f.entries[i].root, true).getCenter(new Vector3());
    center.multiplyScalar(model.scale[0]).add(new Vector3(...model.position));
    expect(center.x).toBeCloseTo(positions[i][0]);
    expect(center.z).toBeCloseTo(positions[i][2]);
  }
});
