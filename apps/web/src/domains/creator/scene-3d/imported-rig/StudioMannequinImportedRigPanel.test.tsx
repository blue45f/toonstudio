// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { normalizeStudioBg3dGlbAttachment } from "../../bg3d/studio-bg3d-scene-document";
import { createStudioMannequinImportedCandidate, type StudioMannequinImportedCandidate } from "./studio-mannequin-imported-candidate";
import type { StudioMannequinImportedLoadOptions } from "./studio-mannequin-imported-loader";
import { importedRigSkinFixture } from "./studio-mannequin-imported-rig-test-fixture";
import type { StudioMannequinImportedSceneApi } from "./studio-mannequin-imported-scene";
import type { StudioMannequinImportedState } from "./studio-mannequin-imported-state";
import StudioMannequinImportedRigPanel from "./StudioMannequinImportedRigPanel";

const calls = vi.hoisted(() => ({ lang: "ko", load: vi.fn<(files: readonly File[], options: StudioMannequinImportedLoadOptions) => Promise<StudioMannequinImportedCandidate>>() }));
vi.mock("@/shared/lib/i18n", () => ({ useI18n: (selector: (state: { lang: string }) => unknown) => selector(calls) }));
vi.mock("./studio-mannequin-imported-loader-lazy", () => ({ importStudioMannequinModelFiles: calls.load }));
const release: (() => void)[] = [];
beforeEach(() => { calls.lang = "ko"; calls.load.mockReset(); });
afterEach(() => { cleanup(); for (const dispose of release.splice(0).reverse()) dispose(); });
function candidate() {
  const skin = importedRigSkinFixture(), dispose = vi.fn(skin.dispose);
  const model = normalizeStudioBg3dGlbAttachment({ id: "model-1", name: "직접 만든 모델.glb", mime: "model/gltf-binary", byteSize: 2_000,
    hash: "sha256:" + "a".repeat(64), rights: { status: "owned", commercialUse: true, attributionRequired: false }, source: "upload" });
  if (!model) throw new Error("Invalid test model");
  const value = createStudioMannequinImportedCandidate({ root: skin.root, model, dispose, maximumModelBytes: 10_000 });
  release.push(value.dispose); return { value, dispose };
}
function setup() {
  let models: StudioMannequinImportedState | undefined, revision = 0;
  const apply = vi.fn<StudioMannequinImportedSceneApi["apply"]>((id, value, joints) => {
    const result = value.attach(joints, (_rig, descriptor, dispose) => { release.push(dispose); return descriptor; });
    models = { ...models, [id]: result }; return result;
  });
  const api: StudioMannequinImportedSceneApi = {
    getState: () => models, hasFigure: id => id === "lead", canEditJoint: () => true,
    loadContext: () => ({ host: document.createElement("div") }), apply,
    remove: vi.fn(() => { models = undefined; }), restore: vi.fn(),
  };
  const onModelsChange = vi.fn(), onBusyChange = vi.fn();
  const props = { getScene: () => ({ importedModels: api }), contextKey: "document:a", getRevision: () => revision,
    disabled: false, onModelsChange, onBusyChange };
  const view = render(<StudioMannequinImportedRigPanel {...props} />);
  return { ...view, props, api, apply, onModelsChange, onBusyChange, edit: () => { revision += 1; } };
}
function choose() {
  fireEvent.click(screen.getByRole("checkbox", { name: "이 모델을 사용할 권한을 확인했어요" }));
  const file = new File(["synthetic fixture"], "figure.glb", { type: "model/gltf-binary" });
  fireEvent.change(screen.getByLabelText("모델과 연결 파일 선택"), { target: { files: [file] } });
  return file;
}

describe("검증한 사람형 모델의 실제 선택·수동 적용 수명", () => {
  it("열기만으로 읽지 않고 파일·매핑 확인 뒤에만 한 번 명시 적용한다", async () => {
    const f = candidate(), s = setup(); calls.load.mockResolvedValue(f.value);
    expect(calls.load).not.toHaveBeenCalled();
    const fileInput = screen.getByLabelText("모델과 연결 파일 선택");
    if (!(fileInput instanceof HTMLInputElement)) throw new Error("Expected the model file input.");
    expect(fileInput.disabled).toBe(true);
    const file = choose();
    const apply = await screen.findByRole("button", { name: "중립 자세로 모델 적용" });
    expect(calls.load).toHaveBeenCalledWith([file], expect.objectContaining({ signal: expect.any(AbortSignal), cumulativeUsedBytes: 0 }));
    expect(s.apply).not.toHaveBeenCalled(); expect(s.onModelsChange).not.toHaveBeenCalled();
    if (!(apply instanceof HTMLButtonElement)) throw new Error("Expected the model apply button.");
    expect(apply.disabled).toBe(false);
    expect(apply.matches(":disabled")).toBe(false);
    fireEvent.click(apply); fireEvent.click(apply);
    expect(s.apply).toHaveBeenCalledTimes(1); expect(s.onModelsChange).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/검증한 모델을 중립 자세로 적용했어요/u)).toBeTruthy();
    s.unmount(); expect(f.dispose).not.toHaveBeenCalled();
  });
  it("취소 뒤 늦은 로딩은 현재 인물을 바꾸지 않고 소유 자산을 해제한다", async () => {
    const f = candidate(), s = setup();
    let finish: ((value: StudioMannequinImportedCandidate) => void) | undefined;
    calls.load.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    choose(); fireEvent.click(screen.getByRole("button", { name: "모델 가져오기 취소" }));
    const resolve = finish; if (!resolve) throw new Error("Import was not started");
    await act(async () => { resolve(f.value); });
    expect(f.dispose).toHaveBeenCalledTimes(1); expect(s.apply).not.toHaveBeenCalled();
    expect(s.onModelsChange).not.toHaveBeenCalled(); expect(s.onBusyChange).toHaveBeenLastCalledWith(false);
  });
  it("후보를 확인한 뒤 사용 권한 체크를 해제하면 후보를 폐기한다", async () => {
    const f = candidate(), s = setup();
    calls.load.mockResolvedValue(f.value);
    choose();
    await screen.findByRole("button", { name: "중립 자세로 모델 적용" });

    fireEvent.click(screen.getByRole("checkbox", { name: "이 모델을 사용할 권한을 확인했어요" }));

    expect(f.dispose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "중립 자세로 모델 적용" })).toBeNull();
    expect(screen.getByLabelText("모델과 연결 파일 선택").matches(":disabled")).toBe(true);
    expect(s.apply).not.toHaveBeenCalled();
    expect(s.onModelsChange).not.toHaveBeenCalled();
  });
  it("파일을 읽는 중 사용 권한 체크를 해제하면 늦은 결과를 해제한다", async () => {
    const f = candidate(), s = setup();
    let finish: ((value: StudioMannequinImportedCandidate) => void) | undefined;
    calls.load.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    choose();
    const signal = calls.load.mock.calls[0]?.[1].signal;
    expect(signal?.aborted).toBe(false);

    fireEvent.click(screen.getByRole("checkbox", { name: "이 모델을 사용할 권한을 확인했어요" }));

    expect(signal?.aborted).toBe(true);
    const resolve = finish; if (!resolve) throw new Error("Import was not started");
    await act(async () => { resolve(f.value); });
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "중립 자세로 모델 적용" })).toBeNull();
    expect(s.onModelsChange).not.toHaveBeenCalled();
  });
  it.each(["edit", "unmount"] as const)("로딩 중 %s 뒤 응답은 적용하지 않는다", async reason => {
    const f = candidate(), s = setup();
    let finish: ((value: StudioMannequinImportedCandidate) => void) | undefined;
    calls.load.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    choose(); if (reason === "edit") s.edit(); else s.unmount();
    const resolve = finish; if (!resolve) throw new Error("Import was not started");
    await act(async () => { resolve(f.value); });
    expect(f.dispose).toHaveBeenCalledTimes(1); expect(s.apply).not.toHaveBeenCalled();
  });
  it("문서를 전환하면 후보를 버리고 새 문서에서 권한을 다시 확인한다", async () => {
    const f = candidate(), s = setup(); calls.load.mockResolvedValue(f.value); choose();
    await screen.findByRole("button", { name: "중립 자세로 모델 적용" });
    s.rerender(<StudioMannequinImportedRigPanel {...s.props} contextKey="document:b" />);
    await waitFor(() => expect(f.dispose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: "중립 자세로 모델 적용" })).toBeNull();
    expect(screen.getByLabelText("모델과 연결 파일 선택").matches(":disabled")).toBe(true);
    expect(s.apply).not.toHaveBeenCalled();
  });
  it("영문 사용자는 실제 파일 제한과 수동 적용 의미를 읽는다", () => {
    calls.lang = "en"; setup();
    expect(screen.getByRole("heading", { name: "GLB · FBX humanoid" })).toBeTruthy();
    expect(screen.getByText(/Pose JSON stores the public asset reference/u)).toBeTruthy();
    expect(screen.getByText(/OpenPose is unavailable without verified face landmarks/u)).toBeTruthy();
  });
});
