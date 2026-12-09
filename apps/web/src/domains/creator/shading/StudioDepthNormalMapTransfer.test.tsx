// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioDocumentRuntimeContext } from "../studio-router/studio-document-runtime-context";
import { StudioDepthNormalMapTransfer } from "./StudioDepthNormalMapTransfer";
import { StudioNormalLightingPanel } from "./StudioNormalLightingPanel";
import { StudioNormalMapTransferProvider } from "./StudioNormalMapTransferProvider";
import { takeStudioShadingAssistRequest } from "./studio-shading-assist-open-request";

import type { ImageEl } from "../studio-element-model";
import type { StudioImageDataLike } from "../studio-filters";
import type { StudioNormalMapTransferImage } from "./studio-normal-map-transfer-context";
import type { NormalLightingResult } from "./studio-normal-lighting";
import type { StudioShadingCommitOutcome, StudioShadingCommitRequest } from "./studio-shading-layer-commit-plan";

import { useI18n } from "@/shared/lib/i18n";

const runtime = vi.hoisted(() => ({ load: vi.fn(), file: vi.fn(), encode: vi.fn(), render: vi.fn(), create: vi.fn() }));
vi.mock("./studio-normal-lighting-runtime", () => ({
  loadNormalLightingImage: runtime.load, loadNormalLightingFile: runtime.file,
  encodeNormalLightingImage: runtime.encode, renderNormalLighting: runtime.render,
}));
vi.mock("./studio-depth-normal-map", () => ({ createStudioDepthNormalMap: runtime.create }));
const pixels: StudioImageDataLike = { width: 3, height: 2, data: new Uint8ClampedArray(24).fill(255) };
const result: NormalLightingResult = { shadow: pixels, light: pixels, baked: pixels, canSplit: true };
const map: StudioNormalMapTransferImage = { image: pixels, src: "data:image/png;base64,NORMAL", convention: "opengl" };
const geometry = { width: 1, height: 1, normals: new Float32Array([0, 0.6, 0.8]) };
const natural = { width: 3, height: 2 };
const target: ImageEl = { id: "art", type: "image", src: "data:original", x: 0, y: 0, width: 30, height: 20, rotation: 0 };
function deferred<T>() {
  let complete: (value: T) => void = () => { throw new Error("uninitialized"); };
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, complete };
}
interface Props {
  selected?: ImageEl; pageId?: string; documentKey?: string; instanceId?: string;
  commit: (request: StudioShadingCommitRequest) => StudioShadingCommitOutcome;
}
function Workflow({ selected = target, pageId = "page-a", documentKey = "doc-a", instanceId = "session-a", commit }: Props) {
  const layers = { elements: [selected], groups: [], pageId };
  return <StudioDocumentRuntimeContext.Provider value={{ documentKey, instanceId }}>
    <StudioNormalMapTransferProvider selected={selected} shadingLayers={layers}>
      <StudioDepthNormalMapTransfer geometry={geometry} natural={natural} disabled={false} />
      <StudioNormalLightingPanel selected={selected} shadingLayers={layers} onCommitShading={commit} />
    </StudioNormalMapTransferProvider>
  </StudioDocumentRuntimeContext.Provider>;
}
beforeEach(() => {
  vi.resetAllMocks(); useI18n.setState({ lang: "ko" });
  runtime.load.mockResolvedValue(pixels); runtime.render.mockResolvedValue(result); runtime.create.mockResolvedValue(map);
  runtime.encode.mockReturnValue("data:image/png;base64,OUTPUT");
});
afterEach(() => { cleanup(); takeStudioShadingAssistRequest(); });
async function ready() {
  await waitFor(() => expect(screen.getByRole("button", { name: "원본 보존 합성" }).hasAttribute("disabled")).toBe(false));
}
async function start() {
  fireEvent.click(screen.getByRole("button", { name: "읽은 형태를 노멀맵으로 사용" }));
  await waitFor(() => expect(runtime.create).toHaveBeenCalledTimes(1));
}
async function received() {
  await waitFor(() => expect(screen.getByText("읽은 형태의 RGB 노멀맵을 받았어요. OpenGL · Y 위로 조명을 미리 보고 있어요.")).toBeTruthy());
}
function createCommit() {
  return vi.fn<(request: StudioShadingCommitRequest) => StudioShadingCommitOutcome>(() => ({ ok: true, kind: "bake" }));
}

describe("깊이에서 기존 노멀 조명으로 실제 UI 전달", () => {
  it("원본 치수·OpenGL로 미리 보고 적용할 때만 한 번 문서를 바꾼다", async () => {
    const commit = createCommit();
    render(<Workflow commit={commit} />); await ready();
    fireEvent.change(screen.getByLabelText("노멀맵 Y 방향"), { target: { value: "directx" } });
    await start(); await received();
    expect(runtime.create).toHaveBeenCalledWith(geometry, 3, 2, expect.any(AbortSignal));
    expect(screen.getByLabelText("노멀맵 Y 방향").getAttribute("value") ?? (screen.getByLabelText("노멀맵 Y 방향") as HTMLSelectElement).value).toBe("opengl");
    expect(commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "원본 보존 합성" }));
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    expect(commit.mock.calls[0]?.[0]).toMatchObject({
      targetId: target.id, expectedSrc: target.src,
      normalLighting: { normalSrc: map.src, sourceSrc: target.src, settings: { convention: "opengl" } },
    });
  });
  it("조명 원본의 디코드가 늦어도 입력을 잃지 않는다", async () => {
    const source = deferred<StudioImageDataLike>(); runtime.load.mockReturnValue(source.promise);
    render(<Workflow commit={createCommit()} />);
    await start();
    expect(screen.queryByRole("button", { name: "노멀맵 해제 · 평면 사용" })).toBeNull();
    await act(async () => { source.complete(pixels); await source.promise; });
    await received();
  });
  it.each(["page", "document", "instance", "source", "selection"] as const)("%s를 A → B → A로 바꾸면 옛 변환을 버린다", async (scope) => {
    const pending = deferred<StudioNormalMapTransferImage>(); runtime.create.mockReturnValue(pending.promise);
    const commit = createCommit();
    const view = render(<Workflow commit={commit} />); await ready(); await start();
    const changed: Partial<Props> = scope === "page" ? { pageId: "page-b" }
      : scope === "document" ? { documentKey: "doc-b" }
        : scope === "instance" ? { instanceId: "session-b" }
          : { selected: { ...target, ...(scope === "source" ? { src: "data:changed" } : { id: "other" }) } };
    view.rerender(<Workflow commit={commit} {...changed} />);
    view.rerender(<Workflow commit={commit} />);
    await act(async () => { pending.complete(map); await pending.promise; });
    expect(runtime.create.mock.calls[0]?.[3].aborted).toBe(true);
    expect(screen.queryByRole("button", { name: "노멀맵 해제 · 평면 사용" })).toBeNull();
    expect(commit).not.toHaveBeenCalled();
  });
  it("새 파일을 고르면 진행 중이던 형태 변환이 파일 선택을 덮지 못한다", async () => {
    const pending = deferred<StudioNormalMapTransferImage>(); runtime.create.mockReturnValue(pending.promise);
    runtime.file.mockResolvedValue({ image: pixels, src: "data:manual-normal" });
    const commit = createCommit();
    render(<Workflow commit={commit} />); await ready(); await start();
    fireEvent.change(screen.getByLabelText("RGB 노멀맵 불러오기"), {
      target: { files: [new File(["map"], "manual.png", { type: "image/png" })] },
    });
    await act(async () => { pending.complete(map); await pending.promise; });
    await waitFor(() => expect(screen.getByRole("button", { name: "노멀맵 해제 · 평면 사용" })).toBeTruthy());
    expect(runtime.create.mock.calls[0]?.[3].aborted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "원본 보존 합성" }));
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    expect(commit.mock.calls[0]?.[0]).toMatchObject({ normalLighting: { normalSrc: "data:manual-normal" } });
  });
  it("원본 크기가 다른 전달은 표시하고 문서 변경 없이 거절한다", async () => {
    runtime.create.mockResolvedValue({ ...map, image: { width: 1, height: 1, data: new Uint8ClampedArray(4).fill(255) } });
    const commit = createCommit();
    render(<Workflow commit={commit} />); await ready(); await start();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("픽셀 크기"));
    expect(screen.queryByRole("button", { name: "노멀맵 해제 · 평면 사용" })).toBeNull();
    expect(commit).not.toHaveBeenCalled();
  });
  it("처리 중 권한이 바뀌면 최신 문서 명령이 거절하고 성공으로 표시하지 않는다", async () => {
    const oldCommit = createCommit(), latestCommit = vi.fn<(request: StudioShadingCommitRequest) => StudioShadingCommitOutcome>(() => ({ ok: false, reason: "locked" }));
    const pending = deferred<NormalLightingResult>();
    const view = render(<Workflow commit={oldCommit} />); await ready();
    runtime.render.mockReturnValue(pending.promise);
    fireEvent.click(screen.getByRole("button", { name: "원본 보존 합성" }));
    view.rerender(<Workflow commit={latestCommit} />);
    await act(async () => { pending.complete(result); await pending.promise; });
    await waitFor(() => expect(latestCommit).toHaveBeenCalledTimes(1));
    expect(oldCommit).not.toHaveBeenCalled();
    expect(screen.queryByText("조명과 설정을 문서에 저장했어요. 되돌리기 한 번으로 복원할 수 있어요.")).toBeNull();
  });
});
