// @vitest-environment jsdom

import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dAssetLibraryPanel } from "../bg3d/StudioBg3dAssetLibraryPanel";
import {
  requestStudioGenerated3dArtifact,
  STUDIO_GENERATED_3D_STATUS_EVENT,
  useStudioGenerated3dHostBridge,
} from "./studio-generated-3d-product-bridge";

// 파일 전달은 실제 패널로 검증하고 관련 없는 번들 환경 자산만 비운다.
vi.mock("../bg3d/studio-bg3d-environment-catalog", () => ({
  getStudioBg3dEnvironmentAsset: () => undefined,
  isStudioBg3dEnvironmentAssetId: () => false,
}));

function Harness({ openObjectInsert }: { readonly openObjectInsert: () => void }) {
  useStudioGenerated3dHostBridge({ ownerId: "test-host", openObjectInsert });
  return null;
}

const addedInputs: HTMLInputElement[] = [];
afterEach(() => { cleanup(); addedInputs.splice(0).forEach((input) => input.remove()); vi.unstubAllGlobals(); });

function requestGeneratedFile() {
  requestStudioGenerated3dArtifact({ intent: "insert", revisionId: `3drev_${"a".repeat(24)}`,
    blob: new Blob([new Uint8Array(32).fill(1)], { type: "model/gltf-binary" }) });
}

function importer(onFileChange = vi.fn(), isRestoringScene = false) {
  return <StudioBg3dAssetLibraryPanel entries={[]} libraryStatus="ready" deletingModelId={null}
    isUploading={false} importProgress={null} isRestoringScene={isRestoringScene} deviceProfileLabel="데스크톱"
    onFileChange={onFileChange} onCancelImport={vi.fn()} onAdd={vi.fn()} onDelete={vi.fn()} />;
}

function animationFrames() {
  const pending: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => { pending.push(callback); return pending.length; }));
  return async () => { await act(async () => { pending.splice(0).forEach((callback) => callback(0)); }); };
}

function fileInput(element: HTMLElement): HTMLInputElement {
  if (!(element instanceof HTMLInputElement) || element.type !== "file") throw new Error("파일 입력이 필요합니다.");
  return element;
}

describe("generated 3D product bridge", () => {
  it("opens the existing importer and dispatches a GLB file change", async () => {
    const openObjectInsert = vi.fn(() => {
      const input = document.createElement("input");
      input.type = "file";
      input.dataset.studioBg3dModelImport = "ready";
      input.accept = ".glb,model/gltf-binary";
      document.body.append(input);
      addedInputs.push(input);
    });
    const status = vi.fn();
    globalThis.addEventListener(STUDIO_GENERATED_3D_STATUS_EVENT, status);
    render(<Harness openObjectInsert={openObjectInsert} />);

    act(() => {
      requestStudioGenerated3dArtifact({
        intent: "insert",
        revisionId: `3drev_${"a".repeat(24)}`,
        blob: new Blob([new Uint8Array(32).fill(1)], { type: "model/gltf-binary" }),
      });
    });

    await waitFor(() => expect(openObjectInsert).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      const input = document.querySelector<HTMLInputElement>('input[type="file"]');
      expect(input?.dataset.generated3dIntent).toBe("insert");
      expect(input?.files?.[0]?.name).toMatch(/^3drev_.*\.glb$/u);
    });
    globalThis.removeEventListener(STUDIO_GENERATED_3D_STATUS_EVENT, status);
  });

  it("AI 재질 입력을 보존하고 늦게 열린 실제 BG3D 가져오기에만 GLB를 전달한다", async () => {
    const frame = animationFrames();
    const openObjectInsert = vi.fn(), onFileChange = vi.fn(), aiChange = vi.fn();
    const view = render(<><input type="file" accept=".glb,model/gltf-binary" aria-label="AI 재질 원본 모델" onChange={aiChange} />
      <Harness openObjectInsert={openObjectInsert} /></>);
    const aiInput = fileInput(view.getByLabelText("AI 재질 원본 모델"));
    const original = new File(["original"], "original.glb");
    Object.defineProperty(aiInput, "files", { configurable: true, value: [original] });
    await act(async () => { requestGeneratedFile(); });
    expect(aiChange).not.toHaveBeenCalled();
    expect(aiInput.files?.[0]).toBe(original);
    expect(openObjectInsert).toHaveBeenCalledOnce();

    view.rerender(<><input type="file" accept=".glb,model/gltf-binary" aria-label="AI 재질 원본 모델" onChange={aiChange} />
      <Harness openObjectInsert={openObjectInsert} />{importer(onFileChange)}</>);
    const destination = fileInput(view.getByLabelText("3D 모델 및 연결 파일 선택"));
    const inputEvent = vi.fn(); destination.addEventListener("input", inputEvent);
    await frame();
    expect(onFileChange).toHaveBeenCalledOnce();
    expect(inputEvent).toHaveBeenCalledOnce();
    expect(destination.files?.[0]?.name).toBe(`3drev_${"a".repeat(24)}.glb`);
    expect(destination.dataset.generated3dIntent).toBe("insert");
    expect(aiChange).not.toHaveBeenCalled();
    expect(aiInput.files?.[0]).toBe(original);
    expect(aiInput.dataset.generated3dRevision).toBeUndefined();
  });

  it("장면 복원 중에는 기다리고 준비된 뒤에만 실제 가져오기 이벤트를 보낸다", async () => {
    const frame = animationFrames(), onFileChange = vi.fn(), openObjectInsert = vi.fn();
    const view = render(<><Harness openObjectInsert={openObjectInsert} />{importer(onFileChange, true)}</>);
    await act(async () => { requestGeneratedFile(); });
    await frame();
    expect(onFileChange).not.toHaveBeenCalled();
    view.rerender(<><Harness openObjectInsert={openObjectInsert} />{importer(onFileChange)}</>);
    await frame();
    expect(onFileChange).toHaveBeenCalledOnce();
  });

  it("가져오기를 기다리던 호스트를 닫으면 나중에 열린 입력을 변경하지 않는다", async () => {
    const frame = animationFrames(), onFileChange = vi.fn();
    const host = render(<Harness openObjectInsert={vi.fn()} />);
    await act(async () => { requestGeneratedFile(); });
    host.unmount();
    const view = render(importer(onFileChange));
    await frame();
    expect(onFileChange).not.toHaveBeenCalled();
    expect(fileInput(view.getByLabelText("3D 모델 및 연결 파일 선택")).files?.length).toBe(0);
  });

  it("여러 BG3D 목적지가 동시에 있으면 임의의 입력을 고르지 않는다", async () => {
    const onFileChange = vi.fn();
    const view = render(<><Harness openObjectInsert={vi.fn()} />{importer(onFileChange)}{importer(onFileChange)}</>);
    await act(async () => { requestGeneratedFile(); });
    expect(onFileChange).not.toHaveBeenCalled();
    for (const input of view.getAllByLabelText("3D 모델 및 연결 파일 선택")) expect(fileInput(input).files?.length).toBe(0);
  });

  it("rejects invalid revisions before opening the product importer", () => {
    render(<Harness openObjectInsert={vi.fn()} />);
    expect(() =>
      requestStudioGenerated3dArtifact({
        intent: "insert",
        revisionId: "invalid",
        blob: new Blob([new Uint8Array(32)]),
      }),
    ).toThrow(/revision identity/u);
  });
});
