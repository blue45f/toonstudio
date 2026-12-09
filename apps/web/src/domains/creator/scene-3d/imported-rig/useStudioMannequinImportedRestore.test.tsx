// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, STUDIO_MANNEQUIN_JOINT_IDS } from "../studio-mannequin-model";
import { createStudioMannequinRestPose, type StudioMannequinPersistentState } from "../studio-mannequin-poses";
import type { StudioMannequinImportedCandidate } from "./studio-mannequin-imported-candidate";
import type { StudioMannequinImportedLoadOptions } from "./studio-mannequin-imported-loader";
import type { StudioMannequinImportedSceneApi } from "./studio-mannequin-imported-scene";
import { parseStudioMannequinImportedActorState, type StudioMannequinImportedActorState, type StudioMannequinImportedState } from "./studio-mannequin-imported-state";
import { useStudioMannequinImportedRestore } from "./useStudioMannequinImportedRestore";

const calls = vi.hoisted(() => ({ restore: vi.fn<(descriptor: StudioMannequinImportedActorState, options: StudioMannequinImportedLoadOptions) => Promise<StudioMannequinImportedCandidate>>() }));
vi.mock("./studio-mannequin-imported-loader-lazy", () => ({ restoreStudioMannequinImportedModel: calls.restore }));
beforeEach(() => { calls.restore.mockReset(); });
afterEach(cleanup);
function actor() {
  const value = parseStudioMannequinImportedActorState({ version: 1, calibration: "canonical-rest-v1",
    model: { id: "model-1", name: "model.glb", mime: "model/gltf-binary", byteSize: 2000, hash: "sha256:" + "a".repeat(64),
      rights: { status: "unknown", commercialUse: false, attributionRequired: false }, source: "upload" },
    joints: Object.fromEntries(STUDIO_MANNEQUIN_JOINT_IDS.map((id, index) => [id, "0/" + index])),
  });
  if (!value) throw new Error("Invalid descriptor"); return value;
}
function candidate(): StudioMannequinImportedCandidate {
  return { model: actor().model, maximumModelBytes: 10000, choices: [], available: true, dispose: vi.fn(),
    attach() { throw new Error("This hook test must not attach geometry"); } };
}
function setup() {
  let revision = 0, context = "document:a", models: StudioMannequinImportedState | undefined;
  const base: StudioMannequinPersistentState = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: createStudioMannequinRestPose() };
  const loaded = { ...base, imported: { lead: actor() } };
  const applyBase = vi.fn((_state: StudioMannequinPersistentState, userEdit: boolean) => { if (userEdit) revision += 1; });
  const setModels = vi.fn((next: StudioMannequinImportedState | undefined) => { models = next; });
  const api: StudioMannequinImportedSceneApi = {
    getState: () => models, hasFigure: () => true, canEditJoint: () => true,
    loadContext: () => ({ host: document.createElement("div") }),
    apply() { throw new Error("Not an apply test"); }, remove: vi.fn(),
    restore: vi.fn((_request, beforeCommit) => { beforeCommit?.(); models = loaded.imported; }),
  };
  const hook = renderHook(() => useStudioMannequinImportedRestore({ active: true, getContextKey: () => context,
    getScene: () => ({ importedModels: api }), getRevision: () => revision, createSpec: buildStudioMannequinSpec,
    applyBase, setModels }));
  return { ...hook, base, loaded, api, applyBase, setModels, edit: () => { revision += 1; }, switchContext: () => { context = "document:b"; } };
}
describe("저장 모델 복원의 취소·revision·원자적 상태 경계", () => {
  it("기존 인형은 Promise 대기 없이 동기 완료하여 같은 turn의 unmount 저장 순서를 유지한다", () => {
    const s = setup(), beforeCommit = vi.fn();
    act(() => {
      const revision = s.result.current.hydrateLoadedMannequinState(s.base, false, beforeCommit);
      expect(revision).toBe(0);
      expect(s.applyBase).toHaveBeenCalledWith(s.base, false);
      expect(beforeCommit).toHaveBeenCalledTimes(1);
    });
    expect(calls.restore).not.toHaveBeenCalled(); expect(s.result.current.restoring).toBe(false);
  });
  it.each(["edit", "context", "unmount"] as const)("자산을 읽는 동안 %s가 발생하면 늦은 후보를 해제하고 history·장면·state를 바꾸지 않는다", async reason => {
    const s = setup(), value = candidate(), beforeCommit = vi.fn();
    let finish: ((candidate: StudioMannequinImportedCandidate) => void) | undefined;
    calls.restore.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    let result: Promise<unknown> | undefined;
    act(() => { result = Promise.resolve(s.result.current.hydrateLoadedMannequinState(s.loaded, true, beforeCommit)).catch(cause => cause); });
    if (reason === "edit") s.edit(); else if (reason === "context") s.switchContext(); else s.unmount();
    const resolve = finish; if (!resolve) throw new Error("Restore did not start");
    await act(async () => { resolve(value); expect(await result).toMatchObject({ name: "AbortError" }); });
    expect(value.dispose).toHaveBeenCalledTimes(1); expect(s.api.restore).not.toHaveBeenCalled();
    expect(s.applyBase).not.toHaveBeenCalled(); expect(s.setModels).not.toHaveBeenCalled(); expect(beforeCommit).not.toHaveBeenCalled();
  });
  it("실제 Scene 준비가 실패하면 history와 문서 snapshot을 기록하지 않는다", async () => {
    const s = setup(), value = candidate(), beforeCommit = vi.fn(); calls.restore.mockResolvedValue(value);
    vi.mocked(s.api.restore).mockImplementation(() => { throw new Error("Invalid second rig"); });
    await act(async () => { await expect(s.result.current.hydrateLoadedMannequinState(s.loaded, true, beforeCommit)).rejects.toThrow("Invalid second rig"); });
    expect(value.dispose).toHaveBeenCalledTimes(1); expect(beforeCommit).not.toHaveBeenCalled();
    expect(s.applyBase).not.toHaveBeenCalled(); expect(s.setModels).not.toHaveBeenCalled();
  });
  it("모든 준비 뒤 Scene commit이 history를 한 번 호출하고 canonical 모델과 pose를 함께 반영한다", async () => {
    const s = setup(), value = candidate(), beforeCommit = vi.fn(); calls.restore.mockResolvedValue(value);
    await act(async () => { expect(await s.result.current.hydrateLoadedMannequinState(s.loaded, true, beforeCommit)).toBe(1); });
    expect(s.api.restore).toHaveBeenCalledTimes(1); expect(beforeCommit).toHaveBeenCalledTimes(1);
    expect(s.setModels).toHaveBeenCalledWith(s.loaded.imported, false);
    expect(s.applyBase).toHaveBeenCalledWith(s.loaded, true);
    expect(s.result.current.restoring).toBe(false);
  });
});
