// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioComicOcrError } from "../../onnx-comic-ocr/studio-comic-ocr-types";
import { StoryMultimodalComposerBar, type StoryMultimodalComposerBarProps } from "./StoryMultimodalComposerBar";
import { MAX_MANUSCRIPT_CHARACTERS } from "./story-manuscript-import";

const runtime = vi.hoisted(() => ({
  actor: { owner: "a", generation: 0, listeners: new Set<() => void>() },
  pdf: vi.fn(), ocr: vi.fn(), create: vi.fn(), release: vi.fn(),
}));
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: { workerSrc: "" }, getDocument: runtime.pdf }));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/pdf-worker.mjs" }));
vi.mock("../../onnx-comic-ocr/studio-comic-ocr-runtime", () => ({ readStudioComicOcrImage: runtime.ocr }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => runtime.actor.owner,
  getAuthSessionRevision: () => runtime.actor.generation,
  listeners: runtime.actor.listeners,
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./story-asset-snapshot-vault", () => ({
  computeOklchSwatchFromChannels: () => "oklch(0.5 0 0)", deriveDeterministicOklchSwatch: () => "oklch(0.5 0 0)",
}));

function recognized(text: string, confidence = 0.9) {
  return { blocks: [{ text, confidence }], skippedEmpty: 0, skippedVertical: 0 };
}

function openPdf(pages: string[], options: Partial<StoryMultimodalComposerBarProps> = {}) {
  const renders: { width: number; height: number; canvas: HTMLCanvasElement }[] = [];
  const tasks = pages.map((text) => ({
    getTextContent: vi.fn().mockResolvedValue({ items: text ? [
      { str: text, transform: [1, 0, 0, 1, 0, 0], width: 25, height: 10, hasEOL: false },
    ] : [] }),
    getViewport: ({ scale }: { scale: number }) => ({ width: 10_000 * scale, height: 9_000 * scale }),
    render: vi.fn(({ canvas }: { canvas: HTMLCanvasElement }) => {
      renders.push({ width: canvas.width, height: canvas.height, canvas });
      return { promise: Promise.resolve(), cancel: vi.fn() };
    }),
    cleanup: vi.fn(),
  }));
  const destroy = vi.fn().mockResolvedValue(undefined);
  runtime.pdf.mockReturnValue({ promise: Promise.resolve({
    numPages: tasks.length, getPage: async (index: number) => tasks[index - 1],
  }), destroy });
  const apply = vi.fn().mockResolvedValue(true);
  const props: StoryMultimodalComposerBarProps = {
    onAttachManuscript: apply, speechPreviewText: "", onVoiceTranscript: vi.fn(), onAttachReferenceImage: vi.fn(),
    attachmentScope: { ownerId: "a", projectId: "one" }, ...options,
  };
  const view = render(<StoryMultimodalComposerBar {...props} />);
  fireEvent.change(screen.getByTestId("story-multimodal-file-input"), {
    target: { files: [new File(["source"], "스캔.pdf", { type: "application/pdf" })] },
  });
  return { tasks, destroy, apply, renders, props, view };
}

async function recognize() {
  fireEvent.click(await screen.findByRole("button", { name: "기기에서 글자 인식" }));
}
const editor = () => screen.findByRole("textbox", { name: "가져올 전체 원고" });

beforeEach(() => {
  runtime.actor.owner = "a";
  runtime.actor.generation = 0;
  runtime.actor.listeners.clear();
  runtime.ocr.mockReset().mockResolvedValue(recognized("인식한 대사"));
  runtime.create.mockReset().mockReturnValue("blob:page");
  runtime.release.mockClear();
  vi.stubGlobal("URL", class extends URL {
    static override createObjectURL = runtime.create;
    static override revokeObjectURL = runtime.release;
  });
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(new Blob(["png"], { type: "image/png" })));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("스캔 원고 글자 인식과 검토", () => {
  it("혼합 PDF에서 동의 후 스캔한 쪽만 읽고 수정한 전체 원고를 한 번 적용한다", async () => {
    const { tasks, apply, renders, destroy } = openPdf(["시작", " ", "끝"]);
    const start = await screen.findByRole("button", { name: "기기에서 글자 인식" });
    expect(runtime.ocr).not.toHaveBeenCalled();
    expect(renders).toHaveLength(0);
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(start);
    const result = await editor();
    expect((result as HTMLTextAreaElement).value).toBe("시작\n\n인식한 대사\n\n끝");
    expect(runtime.ocr).toHaveBeenCalledOnce();
    expect(runtime.ocr).toHaveBeenCalledWith("blob:page", { signal: expect.any(AbortSignal) });
    expect(tasks[0].render).not.toHaveBeenCalled();
    expect(tasks[1].render).toHaveBeenCalledOnce();
    expect(tasks[2].render).not.toHaveBeenCalled();
    expect(renders[0].width * renders[0].height).toBeLessThanOrEqual(2_500_000);
    expect(renders[0].canvas.width).toBe(0);
    expect(runtime.release).toHaveBeenCalledWith("blob:page");
    expect(destroy).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
    fireEvent.change(result, { target: { value: "오자 수정" } });
    fireEvent.click(screen.getByRole("button", { name: "검토한 원고 적용" }));
    await waitFor(() => expect(apply).toHaveBeenCalledWith("오자 수정", "스캔.pdf", expect.any(Function)));
    expect(apply).toHaveBeenCalledOnce();
  });

  it("혼합 PDF의 스캔 면 제외를 선택하면 이미지·인식기를 사용하지 않는다", async () => {
    const { apply, renders } = openPdf(["원문", ""]);
    fireEvent.click(await screen.findByRole("button", { name: "스캔 쪽을 빼고 가져오기" }));
    await waitFor(() => expect(apply).toHaveBeenCalledWith("원문", "스캔.pdf", expect.any(Function)));
    expect(runtime.ocr).not.toHaveBeenCalled();
    expect(renders).toHaveLength(0);
  });

  it("인식 누락과 낮은 신뢰도를 쪽별로 알리고 빈 원고·과다 입력을 막는다", async () => {
    runtime.ocr.mockRejectedValueOnce(new StudioComicOcrError("noText")).mockResolvedValueOnce(recognized("확인 필요", 0.3));
    const { apply } = openPdf(["", ""]);
    await recognize();
    const result = await editor();
    expect(screen.getByText(/글자를 읽지 못한 쪽/).textContent).toContain("1");
    expect(screen.getByText(/틀리거나 빠질 수 있는 쪽/).textContent).toContain("2");
    const submit = screen.getByRole("button", { name: "검토한 원고 적용" });
    for (const value of ["  ", "가".repeat(MAX_MANUSCRIPT_CHARACTERS + 1)]) {
      fireEvent.change(result, { target: { value } });
      expect(submit.hasAttribute("disabled")).toBe(true);
    }
    fireEvent.click(screen.getByRole("button", { name: "원고 그대로 두기" }));
    expect(apply).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(runtime.release).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["noText", "글자를 찾지 못했어요"],
    ["modelIntegrity", "기기에서 글자를 인식하지 못했어요"],
    ["tooLong", "이미지가 너무 커요"],
  ] as const)("인식 실패 %s에서 잘못된 원고를 전달하지 않는다", async (code, message) => {
    runtime.ocr.mockRejectedValueOnce(new StudioComicOcrError(code));
    const { apply, destroy } = openPdf([""]);
    await recognize();
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain(message));
    expect(apply).not.toHaveBeenCalled();
    expect(runtime.release).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("문자 한도는 기존 텍스트와 인식 결과를 더해서 검사한다", async () => {
    const { apply, destroy } = openPdf(["가".repeat(MAX_MANUSCRIPT_CHARACTERS - 2), ""]);
    await recognize();
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("20만 자"));
    expect(apply).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("분석 전에 취소하면 PDF를 닫고 인식기를 로드하지 않는다", async () => {
    const { apply, destroy } = openPdf([""]);
    fireEvent.click(await screen.findByRole("button", { name: "원고 그대로 두기" }));
    await waitFor(() => expect(destroy).toHaveBeenCalledOnce());
    expect(runtime.ocr).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it("인식 도중 계정이 바뀌면 늦은 응답을 폐기하고 다음 쪽으로 넘어가지 않는다", async () => {
    const source = Promise.withResolvers<ReturnType<typeof recognized>>();
    runtime.ocr.mockReturnValueOnce(source.promise);
    const { apply, destroy } = openPdf(["", ""]);
    await recognize();
    await waitFor(() => expect(runtime.ocr).toHaveBeenCalledOnce());
    act(() => {
      runtime.actor.generation += 1;
      runtime.actor.listeners.forEach((listener) => listener());
    });
    await act(async () => { source.resolve(recognized("늦은 결과")); });
    expect(runtime.ocr).toHaveBeenCalledOnce();
    expect(runtime.release).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("페이지를 그리는 중에 취소하면 렌더 작업과 PDF를 닫고 픽셀을 내보내지 않는다", async () => {
    const { tasks, apply, destroy } = openPdf([""]);
    const rendering = Promise.withResolvers<void>();
    const cancel = vi.fn(() => rendering.reject(new Error("렌더 취소")));
    tasks[0].render.mockReturnValueOnce({ promise: rendering.promise, cancel });
    await recognize();
    await waitFor(() => expect(tasks[0].render).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "가져오기 취소" }));
    await waitFor(() => expect(tasks[0].cleanup).toHaveBeenCalledTimes(2));
    expect(cancel).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledOnce();
    expect(runtime.create).not.toHaveBeenCalled();
    expect(runtime.ocr).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("취소했어요");
  });

  it("검토 창이 열려 있을 때 작품이 바뀌면 초안을 지우고 재진입 후에도 복원하지 않는다", async () => {
    const { view, props, apply } = openPdf([""]);
    await recognize();
    await editor();
    view.rerender(<StoryMultimodalComposerBar {...props} attachmentScope={{ ownerId: "a", projectId: "two" }} />);
    view.rerender(<StoryMultimodalComposerBar {...props} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(apply).not.toHaveBeenCalled();
  });

  it("검토 도중 편집한 현재 원고는 이전 PDF로 교체하지 않는다", async () => {
    let valid = true;
    const { apply } = openPdf([""], { captureAttachmentTarget: () => () => valid });
    await recognize();
    await editor();
    valid = false;
    fireEvent.click(screen.getByRole("button", { name: "검토한 원고 적용" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("적용하지 않았어요"));
    expect(apply).not.toHaveBeenCalled();
  });
});
