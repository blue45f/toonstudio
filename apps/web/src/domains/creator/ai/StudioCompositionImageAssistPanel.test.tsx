// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompositionGenerationRequest, CompositionGenerationSnapshot } from "./studio-composition-generation-brief";
import { StudioCompositionImageAssistPanel } from "./StudioCompositionImageAssistPanel";
import { STUDIO_COMPOSITION_GENERATION_TIMEOUT_MS } from "./studio-composition-reference-generation";

const calls = vi.hoisted(() => ({ generate: vi.fn(), ready: true }));
vi.mock("../studio-server-ai-client", () => ({ useStudioServerFreeImageStatus: () => null }));
vi.mock("./studio-composition-reference-runtime", () => ({
  generateStudioCompositionReferenceImage: calls.generate,
  measureStudioCompositionImage: async () => ({ width: 1, height: 1 }),
  studioCompositionReferenceProviderReady: () => calls.ready,
}));
const request: CompositionGenerationRequest = { version: 1, prompt: "composition", briefKo: "구도", consistencyKeys: [], requiresCompositionReference: true, negativePrompt: "", aspectHint: "square", fallback: "insert-capture-as-is" };
vi.mock("./StudioCompositionGenerationBriefPanel", () => ({
  StudioCompositionGenerationBriefPanel: ({ onRequestGeneration, onInsertCaptureFallback }: { onRequestGeneration?: (request: CompositionGenerationRequest) => void; onInsertCaptureFallback: () => void }) => (
    <div>{onRequestGeneration ? <button type="button" onClick={() => onRequestGeneration(request)}>구도로 생성</button> : null}<button type="button" onClick={onInsertCaptureFallback}>캡처</button></div>
  ),
}));
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const PROVENANCE = { action: "generated" as const, provider: "images.example", model: "image-fixture", transport: "byok" as const, promptVersion: 1 as const, createdAt: "2026-12-08T18:00:00.000Z" };
const snapshot: CompositionGenerationSnapshot = { characterId: "mannequin", camera: { fovDegrees: 45, azimuthDegrees: 0, elevationDegrees: 0, framing: "full-body" } };

function setup() {
  const captureReference = vi.fn(async () => ({ pngDataUrl: PNG, width: 1, height: 1 }));
  const onInsert = vi.fn(() => true);
  const onBusyChange = vi.fn();
  const captureOpenPoseReference = vi.fn(async () => ({ pngDataUrl: PNG, width: 1, height: 1 }));
  const props = { snapshot, captureReference, captureOpenPoseReference, onInsert, onBusyChange, onInsertCaptureFallback: vi.fn() };
  const view = render(<MemoryRouter><StudioCompositionImageAssistPanel {...props} contextKey="document-a:page-a" /></MemoryRouter>);
  return { ...view, ...props, rerenderContext: (contextKey: string) => view.rerender(<MemoryRouter><StudioCompositionImageAssistPanel {...props} contextKey={contextKey} /></MemoryRouter>) };
}

describe("포저 생성 명시 실행과 수명", () => {
  beforeEach(() => { calls.ready = true; calls.generate.mockReset(); calls.generate.mockResolvedValue({ ok: true, data: { dataUrl: PNG, aiProvenance: PROVENANCE } }); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("열기만으로 요청하지 않고 중복 클릭을 하나로 제한한다", async () => {
    const s = setup();
    expect(s.captureReference).not.toHaveBeenCalled(); expect(calls.generate).not.toHaveBeenCalled();
    const button = screen.getByRole("button", { name: "구도로 생성" });
    fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(s.onInsert).toHaveBeenCalledOnce());
    expect(s.captureReference).toHaveBeenCalledOnce(); expect(calls.generate).toHaveBeenCalledOnce();
    expect(s.onBusyChange).toHaveBeenCalledWith(false);
    expect(screen.getByText("생성 이미지를 캔버스에 넣었어요.")).toBeTruthy();
  });

  it("취소하면 응답을 기다리지 않고 늦은 결과도 삽입하지 않는다", async () => {
    calls.generate.mockImplementation(() => new Promise(() => undefined));
    const s = setup();
    fireEvent.click(screen.getByRole("button", { name: "구도로 생성" }));
    await waitFor(() => expect(calls.generate).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "생성 취소" }));
    expect(await screen.findByText(/생성을 취소했어요/)).toBeTruthy();
    expect(s.onInsert).not.toHaveBeenCalled();
  });

  it("페이지·문서 범위가 바뀌면 생성 요청을 취소하고 삽입하지 않는다", async () => {
    calls.generate.mockImplementation(() => new Promise(() => undefined));
    const s = setup();
    fireEvent.click(screen.getByRole("button", { name: "구도로 생성" }));
    await waitFor(() => expect(calls.generate).toHaveBeenCalledOnce());
    s.rerenderContext("document-a:page-b");
    expect((await screen.findByRole("alert")).textContent).toContain("문서나 페이지가 바뀌어");
    expect(s.onInsert).not.toHaveBeenCalled();
  });

  it("시간 초과 시 자동 재시도 없이 중단한다", async () => {
    vi.useFakeTimers();
    calls.generate.mockImplementation(() => new Promise(() => undefined));
    const s = setup();
    fireEvent.click(screen.getByRole("button", { name: "구도로 생성" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(STUDIO_COMPOSITION_GENERATION_TIMEOUT_MS + 1); });
    expect(screen.getByRole("alert").textContent).toContain("생성 대기 시간이 지났어요");
    expect(s.onInsert).not.toHaveBeenCalled(); expect(calls.generate).toHaveBeenCalledOnce();
  });

  it("창을 닫으면 요청을 중단하고 연결이 없으면 생성 버튼을 제공하지 않는다", async () => {
    calls.generate.mockImplementation(() => new Promise(() => undefined));
    const s = setup();
    fireEvent.click(screen.getByRole("button", { name: "구도로 생성" }));
    await waitFor(() => expect(calls.generate).toHaveBeenCalledOnce());
    const signal = calls.generate.mock.calls[0]?.[3];
    s.unmount();
    expect(signal?.aborted).toBe(true); expect(s.onInsert).not.toHaveBeenCalled();
    calls.ready = false;
    setup();
    expect(screen.queryByRole("button", { name: "구도로 생성" })).toBeNull();
    expect(screen.getByRole("link", { name: "이미지 AI 설정" })).toBeTruthy();
  });
  it("OpenPose 선택만으로 생성하지 않고 명시 생성 때 선택한 PNG와 signal을 전달한다", async () => {
    const s = setup();
    fireEvent.click(screen.getByRole("radio", { name: "OpenPose 18관절" }));
    expect(s.captureOpenPoseReference).not.toHaveBeenCalled();
    expect(calls.generate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "구도로 생성" }));
    await waitFor(() => expect(s.onInsert).toHaveBeenCalledOnce());
    expect(s.captureReference).not.toHaveBeenCalled();
    expect(s.captureOpenPoseReference).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(calls.generate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ referenceId: "composition-openpose", role: "method", dataUrl: PNG }), expect.any(String), expect.any(AbortSignal));
  });

  it("OpenPose 인코딩 중 취소하면 늦은 PNG로 공급자를 호출하지 않는다", async () => {
    let complete: ((value: { pngDataUrl: string; width: number; height: number }) => void) | undefined;
    const s = setup();
    s.captureOpenPoseReference.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    fireEvent.click(screen.getByRole("radio", { name: "OpenPose 18관절" }));
    fireEvent.click(screen.getByRole("button", { name: "구도로 생성" }));
    fireEvent.click(screen.getByRole("button", { name: "생성 취소" }));
    expect(await screen.findByText(/생성을 취소했어요/)).toBeTruthy();
    const resolve = complete;
    if (!resolve) throw new Error("OpenPose capture was not started");
    await act(async () => { resolve({ pngDataUrl: PNG, width: 1, height: 1 }); });
    expect(calls.generate).not.toHaveBeenCalled();
    expect(s.onInsert).not.toHaveBeenCalled();
  });

});
