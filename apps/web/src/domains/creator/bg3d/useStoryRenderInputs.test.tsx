// @vitest-environment jsdom
import { createRef, useImperativeHandle } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { StoryRenderCapture, referencesForCut, type RenderInput } from "./story-render-input";
import { useStoryRenderInputs } from "./useStoryRenderInputs";

const { status, save, prepare } = vi.hoisted(() => ({
  status: vi.fn(), save: vi.fn(), prepare: vi.fn(async (src: string) => ({ contentType: "image/jpeg", base64: src })),
}));
vi.mock("../workspace/server-ai-client", () => ({ getStudioServerAiStatusQuiet: status }));
vi.mock("../ai/studio-ai-free-image-reference", () => ({ prepareStudioFreeImageReference: prepare }));
vi.mock("../scene-3d/story-image-gallery", () => ({ saveStoryGalleryImage: save }));

const initial = useApp.getState();
afterEach(() => {
  cleanup();
  useApp.setState({ userId: initial.userId, authGeneration: initial.authGeneration });
  vi.clearAllMocks();
});
const ref = createRef<ReturnType<typeof useStoryRenderInputs>>();
function read() {
  if (!ref.current) throw new Error("Missing render inputs");
  return ref.current;
}
function Panel({ cut }: { cut: number }) {
  const inputs = useStoryRenderInputs(cut, false);
  useImperativeHandle(ref, () => inputs);
  return inputs.controls;
}
const panel = (capture: (signal: AbortSignal) => Promise<string>, cut = 1) =>
  <StoryRenderCapture.Provider value={capture}><Panel cut={cut} /></StoryRenderCapture.Provider>;
const captureNow = () => fireEvent.click(screen.getByTestId("story-capture-view"));
const done = () => waitFor(() => expect(read().loading).toBe(false));
const image = (revision: number): RenderInput => ({
  preview: String(revision), revision, image: { contentType: "image/jpeg", base64: String(revision) },
});

describe("장면 참조 범위", () => {
  it("현재 장면에만 구도를 적용하고 공통 캐릭터와 화풍은 순서를 유지한다", () => {
    const inputs = { shots: { 2: image(1) }, character: image(2), style: image(3) };
    expect(referencesForCut(inputs, 1).map(i => i.slot)).toEqual([1, 2]);
    expect(referencesForCut(inputs, 2).map(i => i.slot)).toEqual([0, 1, 2]);
    expect(referencesForCut({ shots: {}, style: inputs.style }, 4).map(i => i.entry.revision)).toEqual([3]);
  });
  it("캡처를 다시 하면 해당 컷의 결과만 오래된 상태로 바뀌며 해제하면 지시문이 남지 않는다", async () => {
    const capture = vi.fn().mockResolvedValueOnce("first").mockResolvedValueOnce("second");
    const view = render(panel(capture));
    captureNow(); await done();
    expect(prepare).toHaveBeenCalledWith("first", 512);
    const key = read().keyForCut(1);
    expect(read().withGuidance(1, "scene")).toMatch(/^Image 0: .*\nscene$/);
    view.rerender(panel(capture, 2));
    expect(read().forCut(2)).toEqual([]);
    expect(read().forCut(1)[0]?.base64).toBe("first");
    view.rerender(panel(capture));
    captureNow(); await done();
    expect(read().keyForCut(1)).not.toBe(key);
    expect(read().forCut(1)[0]?.base64).toBe("second");
    expect(read().keyForCut(2)).toBe("");
    fireEvent.click(screen.getByText(/1컷 장면 해제/));
    expect(read().withGuidance(1, "scene")).toBe("scene");
  });
  it("캡처 도중 컷을 바꾸면 이전 요청이 끝나도 다른 컷에 쓰지 않는다", async () => {
    let finish!: (v: string) => void;
    const capture = vi.fn((_signal: AbortSignal) => new Promise<string>(resolve => { finish = resolve; }));
    const view = render(panel(capture));
    captureNow();
    view.rerender(panel(capture, 2));
    expect(capture.mock.calls[0]?.[0].aborted).toBe(true);
    await act(async () => { finish("obsolete"); });
    await done();
    expect(prepare).not.toHaveBeenCalled();
    expect(read().forCut(1)).toEqual([]);
    expect(read().forCut(2)).toEqual([]);
  });
  it("참조가 없는 대기열은 모델을 조회하지 않으며 지원하지 않는 모델에는 요청하지 않는다", async () => {
    render(panel(async () => "shot"));
    const signal = new AbortController().signal;
    captureNow(); await done();
    await read().checkQueue([2], signal);
    expect(status).not.toHaveBeenCalled();
    status.mockResolvedValueOnce({ images: { references: { configured: false } } });
    await act(async () => { await expect(read().checkQueue([1, 2], signal)).rejects.toThrow("참조"); });
    status.mockResolvedValueOnce({ images: { references: { configured: true, maxReferences: 4, maxEdge: 512 } } });
    await act(async () => { await read().checkQueue([1], signal); });
    expect(status).toHaveBeenCalledTimes(2);
  });
  it("사용자가 선택한 캡처 원본은 모델 출력과 별도 출처로 보관한다", async () => {
    useApp.setState({ userId: "canvas-user" });
    render(panel(async () => "png-original", 2));
    captureNow(); await done();
    fireEvent.click(screen.getByText("장면 보관"));
    await done();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ source: "capture", cut: 2, dataUrl: "png-original" }), expect.anything());
    expect(status).not.toHaveBeenCalled();
  });
});
