// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioNormalLightingPanel } from "./StudioNormalLightingPanel";
import { DEFAULT_NORMAL_LIGHTING } from "./studio-normal-lighting";
import { requestStudioShadingAssistOpen, takeStudioShadingAssistRequest } from "./studio-shading-assist-open-request";

import type { El, ImageEl } from "../studio-element-model";
import type { StudioImageDataLike } from "../studio-filters";
import type { StudioShadingCommitRequest, StudioShadingCommitOutcome } from "./studio-shading-layer-commit-plan";
import type { NormalLightingResult } from "./studio-normal-lighting";

import { useI18n } from "@/shared/lib/i18n";

const runtime = vi.hoisted(() => ({ load: vi.fn(), file: vi.fn(), encode: vi.fn(), render: vi.fn() }));
vi.mock("./studio-normal-lighting-runtime", () => ({
  loadNormalLightingImage: runtime.load, loadNormalLightingFile: runtime.file,
  encodeNormalLightingImage: runtime.encode, renderNormalLighting: runtime.render,
}));
const pixels: StudioImageDataLike = { width: 1, height: 1, data: new Uint8ClampedArray([100, 120, 180, 255]) };
const result: NormalLightingResult = { shadow: pixels, light: pixels, baked: pixels, canSplit: true };
const target: ImageEl = { id: "art", type: "image", src: "data:original", x: 0, y: 0, width: 100, height: 100, rotation: 0 };
function deferred<T>() {
  let complete: (value: T) => void = () => { throw new Error("uninitialized"); };
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, complete };
}
beforeEach(() => {
  vi.resetAllMocks(); useI18n.setState({ lang: "ko" });
  runtime.load.mockResolvedValue(pixels); runtime.render.mockResolvedValue(result);
  runtime.encode.mockReturnValue("data:image/png;base64,OUTPUT");
});
afterEach(() => { cleanup(); takeStudioShadingAssistRequest(); });
async function ready() {
  await waitFor(() => expect(screen.getByRole("button", { name: "원본 보존 합성" }).hasAttribute("disabled")).toBe(false));
}

describe("실제 원고 노멀 조명 패널", () => {
  it("원본·설정·노멀 참조와 함께 실제 shading 명령을 한 번 보낸다", async () => {
    const commit = vi.fn<(request: StudioShadingCommitRequest) => StudioShadingCommitOutcome>(() => ({ ok: true, kind: "bake" }));
    render(<StudioNormalLightingPanel selected={target} onCommitShading={commit} />);
    await ready();
    fireEvent.change(screen.getByLabelText("주변광 세기"), { target: { value: "0.8" } });
    fireEvent.click(screen.getByRole("button", { name: "원본 보존 합성" }));
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    expect(commit.mock.calls[0]?.[0]).toMatchObject({ kind: "bake", targetId: target.id, expectedSrc: target.src,
      normalLighting: { sourceSrc: target.src, settings: { ambient: 0.8 }, normalSrc: null } });
    expect(screen.getByText("조명과 설정을 문서에 저장했어요. 되돌리기 한 번으로 복원할 수 있어요.")).toBeTruthy();
  });
  it("문서가 커밋을 거절하면 저장 성공을 표시하지 않는다", async () => {
    render(<StudioNormalLightingPanel selected={target} onCommitShading={() => ({ ok: false, reason: "refused" })} />);
    await ready(); fireEvent.click(screen.getByRole("button", { name: "원본 보존 합성" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("지금 문서를 수정할 수 없어"));
    expect(screen.queryByText("조명과 설정을 문서에 저장했어요. 되돌리기 한 번으로 복원할 수 있어요.")).toBeNull();
  });
  it("노멀맵 디코드가 역순으로 끝나도 마지막 선택만 적용한다", async () => {
    const old = deferred<{ image: StudioImageDataLike; src: string }>(), recent = deferred<{ image: StudioImageDataLike; src: string }>();
    runtime.file.mockReturnValueOnce(old.promise).mockReturnValueOnce(recent.promise);
    const commit = vi.fn<(request: StudioShadingCommitRequest) => StudioShadingCommitOutcome>(() => ({ ok: true, kind: "bake" }));
    render(<StudioNormalLightingPanel selected={target} onCommitShading={commit} />);
    await ready();
    const chooser = screen.getByLabelText("RGB 노멀맵 불러오기");
    fireEvent.change(chooser, { target: { files: [new File(["old"], "old.png", { type: "image/png" })] } });
    fireEvent.change(chooser, { target: { files: [new File(["new"], "new.png", { type: "image/png" })] } });
    await act(async () => { recent.complete({ image: pixels, src: "data:recent" }); await recent.promise; });
    await act(async () => { old.complete({ image: pixels, src: "data:old" }); await old.promise; });
    expect(runtime.file.mock.calls[0]?.[2].aborted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "원본 보존 합성" }));
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    expect(commit.mock.calls[0]?.[0]).toMatchObject({ normalLighting: { normalSrc: "data:recent" } });
  });
  it("원본 변경은 진행 중 출력과 노멀 업로드를 취소하고 오래된 결과를 커밋하지 않는다", async () => {
    const pending = deferred<NormalLightingResult>(), normal = deferred<{ image: StudioImageDataLike; src: string }>();
    const commit = vi.fn<(request: StudioShadingCommitRequest) => StudioShadingCommitOutcome>(() => ({ ok: true, kind: "bake" }));
    const view = render(<StudioNormalLightingPanel selected={target} onCommitShading={commit} />);
    await ready();
    runtime.render.mockReturnValue(pending.promise);
    fireEvent.click(screen.getByRole("button", { name: "원본 보존 합성" }));
    const operation = runtime.render.mock.calls.at(-1);
    view.rerender(<StudioNormalLightingPanel selected={{ ...target, src: "data:changed" }} onCommitShading={commit} />);
    await act(async () => { pending.complete(result); await pending.promise; });
    expect(operation?.[3].aborted).toBe(true); expect(commit).not.toHaveBeenCalled();
    await ready(); runtime.file.mockReturnValue(normal.promise);
    fireEvent.change(screen.getByLabelText("RGB 노멀맵 불러오기"), { target: { files: [new File(["map"], "map.png", { type: "image/png" })] } });
    view.rerender(<StudioNormalLightingPanel selected={{ ...target, id: "other", src: "data:other" }} onCommitShading={commit} />);
    await act(async () => { normal.complete({ image: pixels, src: "data:stale-map" }); await normal.promise; });
    expect(runtime.file.mock.calls[0]?.[2].aborted).toBe(true);
    expect(screen.queryByRole("button", { name: "노멀맵 해제 · 평면 사용" })).toBeNull();
  });
  it("저장한 원본·노멀·광원을 복원하며 normal-map 요청은 패널로 초점을 옮긴다", async () => {
    const selected: ImageEl = { ...target, src: "data:baked", normalLighting: { kind: "studio-normal-lighting", version: 1,
      sourceLayerId: "original", normalLayerId: "normal", output: "bake", outputLayerIds: [],
      settings: { ...DEFAULT_NORMAL_LIGHTING, ambient: 0.7 } } };
    const original: Extract<El, { type: "image" }> = { ...target, id: "original", hidden: true, locked: true,
      normalLightingAttachment: { ownerId: "art", role: "source" } };
    const map: ImageEl = { ...original, id: "normal", src: "data:normal", normalLightingAttachment: { ownerId: "art", role: "normal" } };
    render(<StudioNormalLightingPanel selected={selected} shadingLayers={{ elements: [selected, original, map], groups: [] }}
      onCommitShading={() => ({ ok: true, kind: "bake" })} />);
    await ready();
    expect(runtime.load).toHaveBeenCalledWith("data:original", expect.any(AbortSignal));
    expect(runtime.load).toHaveBeenCalledWith("data:normal", expect.any(AbortSignal));
    expect(screen.getByLabelText("주변광 세기").getAttribute("value")).toBe("0.7");
    act(() => { requestStudioShadingAssistOpen("normal-map"); });
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "노멀맵 · 다중 광원" }));
  });
});
