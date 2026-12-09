// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioDocumentRuntimeContext } from "../studio-router/studio-document-runtime-context";
import { StudioNormalLightingPanel } from "./StudioNormalLightingPanel";
import { DEFAULT_NORMAL_LIGHTING } from "./studio-normal-lighting";

import type { El } from "../studio-element-model";
import type { StudioImageDataLike } from "../studio-filters";
import type { NormalLightingResult } from "./studio-normal-lighting";
import type { StudioShadingCommitOutcome, StudioShadingCommitRequest } from "./studio-shading-layer-commit-plan";

import { useI18n } from "@/shared/lib/i18n";

type ImageLayer = Extract<El, { type: "image" }>;

const runtime = vi.hoisted(() => ({ load: vi.fn(), file: vi.fn(), encode: vi.fn(), render: vi.fn() }));
vi.mock("./studio-normal-lighting-runtime", () => ({
  loadNormalLightingImage: runtime.load, loadNormalLightingFile: runtime.file,
  encodeNormalLightingImage: runtime.encode, renderNormalLighting: runtime.render,
}));
const pixels: StudioImageDataLike = { width: 1, height: 1, data: new Uint8ClampedArray([100, 120, 180, 255]) };
const output: NormalLightingResult = { shadow: pixels, light: pixels, baked: pixels, canSplit: true };
const target: ImageLayer = { id: "art", type: "image", src: "data:original", x: 0, y: 0, width: 100, height: 100, rotation: 0 };
function deferred<T>() {
  let complete: (value: T) => void = () => { throw new Error("uninitialized"); };
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, complete };
}
function commitSpy() {
  return vi.fn<(request: StudioShadingCommitRequest) => StudioShadingCommitOutcome>(() => ({ ok: true, kind: "bake" }));
}
const undo = () => screen.getByRole("button", { name: "조명 설정 실행 취소" });
const redo = () => screen.getByRole("button", { name: "조명 설정 다시 실행" });
const ambient = () => screen.getByLabelText("주변광 세기").getAttribute("value");
async function ready() {
  await waitFor(() => expect(screen.getByRole("button", { name: "원본 보존 합성" }).hasAttribute("disabled")).toBe(false));
}
beforeEach(() => {
  vi.resetAllMocks(); useI18n.setState({ lang: "ko" });
  runtime.load.mockResolvedValue(pixels); runtime.render.mockResolvedValue(output);
  runtime.encode.mockReturnValue("data:image/png;base64,OUTPUT");
});
afterEach(cleanup);

describe("조명 설정의 적용 전 실행 취소", () => {
  it("실행 취소·다시 실행한 설정을 미리보기에 반영하고 문서 명령은 보내지 않는다", async () => {
    const commit = commitSpy();
    render(<StudioNormalLightingPanel selected={target} onCommitShading={commit} />);
    await ready();
    expect(undo().hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("주변광 세기"), { target: { value: "0.8" } });
    await waitFor(() => expect(runtime.render).toHaveBeenLastCalledWith(expect.anything(), null, expect.objectContaining({ ambient: 0.8 }), expect.any(AbortSignal)));
    fireEvent.click(undo());
    expect(ambient()).toBe("0.35");
    await waitFor(() => expect(runtime.render).toHaveBeenLastCalledWith(expect.anything(), null, expect.objectContaining({ ambient: 0.35 }), expect.any(AbortSignal)));
    fireEvent.click(redo());
    expect(ambient()).toBe("0.8");
    await waitFor(() => expect(runtime.render).toHaveBeenLastCalledWith(expect.anything(), null, expect.objectContaining({ ambient: 0.8 }), expect.any(AbortSignal)));
    expect(commit).not.toHaveBeenCalled();
  });
  it("광원 추가·삭제·프리셋·초기화를 각각 한 번에 되돌리고 다시 실행한다", async () => {
    render(<StudioNormalLightingPanel selected={target} onCommitShading={commitSpy()} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "광원 추가 (최대 8개)" }));
    expect(screen.getAllByLabelText("광원 종류")).toHaveLength(2);
    fireEvent.click(undo()); expect(screen.getAllByLabelText("광원 종류")).toHaveLength(1);
    fireEvent.click(redo()); expect(screen.getAllByLabelText("광원 종류")).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "광원 삭제" })[1]);
    expect(screen.getAllByLabelText("광원 종류")).toHaveLength(1);
    fireEvent.click(undo()); expect(screen.getAllByLabelText("광원 종류")).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: /^오른쪽$/u })[0]);
    expect(screen.getAllByLabelText("방위 (°)")[0]?.getAttribute("value")).toBe("90");
    fireEvent.click(undo()); expect(screen.getAllByLabelText("방위 (°)")[0]?.getAttribute("value")).toBe("315");
    fireEvent.click(redo()); expect(screen.getAllByLabelText("방위 (°)")[0]?.getAttribute("value")).toBe("90");
    fireEvent.click(screen.getByRole("button", { name: "광원 기본값으로" }));
    expect(screen.getAllByLabelText("광원 종류")).toHaveLength(1);
    expect(screen.getByLabelText("방위 (°)").getAttribute("value")).toBe("315");
    fireEvent.click(undo());
    expect(screen.getAllByLabelText("광원 종류")).toHaveLength(2);
    expect(screen.getAllByLabelText("방위 (°)")[0]?.getAttribute("value")).toBe("90");
    fireEvent.click(redo()); expect(screen.getAllByLabelText("광원 종류")).toHaveLength(1);
  });
  it("노멀 방향 변경도 기록하고 되돌린 설정만 문서 적용에 보낸다", async () => {
    const commit = commitSpy();
    render(<StudioNormalLightingPanel selected={target} onCommitShading={commit} />);
    await ready();
    fireEvent.change(screen.getByLabelText("노멀맵 Y 방향"), { target: { value: "directx" } });
    fireEvent.click(undo());
    expect(screen.getByLabelText("노멀맵 Y 방향")).toHaveProperty("value", "opengl");
    fireEvent.click(screen.getByRole("button", { name: "원본 보존 합성" }));
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    expect(commit.mock.calls[0]?.[0]).toMatchObject({ normalLighting: { settings: { convention: "opengl" } } });
  });
  it("동일 이미지 id/src인 다른 원고로 바꾸면 이전 출력 적용을 취소하고 기록을 비운다", async () => {
    const pending = deferred<NormalLightingResult>();
    const commit = commitSpy();
    const panel = (documentKey: string) => <StudioDocumentRuntimeContext.Provider value={{ documentKey, instanceId: documentKey + "-instance" }}>
      <StudioNormalLightingPanel selected={target} onCommitShading={commit} />
    </StudioDocumentRuntimeContext.Provider>;
    const view = render(panel("document-a")); await ready();
    fireEvent.change(screen.getByLabelText("주변광 세기"), { target: { value: "0.8" } });
    runtime.render.mockReturnValueOnce(pending.promise);
    fireEvent.click(screen.getByRole("button", { name: "원본 보존 합성" }));
    const oldOperation = runtime.render.mock.calls.at(-1);
    view.rerender(panel("document-b")); await ready();
    expect(ambient()).toBe("0.35");
    expect(undo().hasAttribute("disabled")).toBe(true);
    expect(redo().hasAttribute("disabled")).toBe(true);
    await act(async () => { pending.complete(output); await pending.promise; });
    expect(oldOperation?.[3].aborted).toBe(true);
    expect(commit).not.toHaveBeenCalled();
  });
  it("이전 원본의 늦은 디코드가 새 원본에서 복원하고 편집한 설정을 덮지 않는다", async () => {
    const old = deferred<StudioImageDataLike>();
    runtime.load.mockReturnValueOnce(old.promise);
    const original: ImageLayer = { ...target, id: "original", hidden: true, locked: true,
      normalLightingAttachment: { ownerId: "art", role: "source" } };
    const saved = (src: string, amount: number): ImageLayer => ({ ...target, src, normalLighting: {
      kind: "studio-normal-lighting", version: 1, sourceLayerId: "original", normalLayerId: null,
      output: "bake", outputLayerIds: [], settings: { ...DEFAULT_NORMAL_LIGHTING, ambient: amount },
    } });
    const commit = commitSpy();
    const first = saved("data:first", 0.7);
    const view = render(<StudioNormalLightingPanel selected={first} shadingLayers={{ elements: [first, original], groups: [] }} onCommitShading={commit} />);
    const second = saved("data:second", 0.4);
    view.rerender(<StudioNormalLightingPanel selected={second} shadingLayers={{ elements: [second, original], groups: [] }} onCommitShading={commit} />);
    await ready();
    expect(ambient()).toBe("0.4");
    expect(undo().hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("주변광 세기"), { target: { value: "0.6" } });
    await act(async () => { old.complete(pixels); await old.promise; });
    expect(runtime.load.mock.calls[0]?.[1].aborted).toBe(true);
    expect(ambient()).toBe("0.6");
    fireEvent.click(undo()); expect(ambient()).toBe("0.4");
  });
  it("영어 이름과 44px 터치 영역으로 문서 실행 취소와 구분한다", async () => {
    useI18n.setState({ lang: "en" });
    render(<StudioNormalLightingPanel selected={target} onCommitShading={commitSpy()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Compose with original backup" }).hasAttribute("disabled")).toBe(false));
    for (const name of ["Undo lighting settings", "Redo lighting settings"]) {
      const control = screen.getByRole("button", { name });
      expect(control.classList.contains("min-h-11")).toBe(true);
      expect(control.classList.contains("min-w-11")).toBe(true);
      expect(control.hasAttribute("disabled")).toBe(true);
    }
  });
});
