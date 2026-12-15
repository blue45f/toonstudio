// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoryMultimodalComposerBar, type StoryMultimodalComposerBarProps } from "./StoryMultimodalComposerBar";

const actor = vi.hoisted(() => ({ owner: "author-a", revision: 0, listeners: new Set<() => void>() }));
const reader = vi.hoisted(() => vi.fn<(file: File, signal: AbortSignal) => Promise<string>>());
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => actor.owner, getAuthSessionRevision: () => actor.revision, listeners: actor.listeners,
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./story-asset-snapshot-vault", () => ({ computeOklchSwatchFromChannels: () => "oklch(0.5 0 0)", deriveDeterministicOklchSwatch: () => "oklch(0.5 0 0)" }));
vi.mock("./story-manuscript-import", async (original) => ({ ...await original<typeof import("./story-manuscript-import")>(), readStoryManuscript: reader }));

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("아직 초기화되지 않음"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function props(overrides: Partial<StoryMultimodalComposerBarProps> = {}): StoryMultimodalComposerBarProps {
  return { onAttachManuscript: vi.fn().mockResolvedValue(true), onAttachReferenceImage: vi.fn().mockResolvedValue(true), onVoiceTranscript: vi.fn(), speechPreviewText: "",
    attachmentScope: { ownerId: "author-a", projectId: "project-a" }, ...overrides };
}
function choose(name = "회차.pdf") {
  fireEvent.change(screen.getByTestId("story-multimodal-file-input"), { target: { files: [new File(["source"], name)] } });
}
beforeEach(() => { reader.mockReset().mockResolvedValue("가져온 대본"); actor.owner = "author-a"; actor.revision = 0; actor.listeners.clear(); });
afterEach(() => { cleanup(); });

describe("원고 파일의 실제 적용 상태와 수명", () => {
  it("File.arrayBuffer가 없는 브라우저에서도 실제 FileReader로 UTF-8 원고를 읽는다", async () => {
    const actual = await vi.importActual<typeof import("./story-manuscript-import")>("./story-manuscript-import");
    reader.mockImplementation(actual.readStoryManuscript);
    const onAttachManuscript = vi.fn().mockResolvedValue(true);
    render(<StoryMultimodalComposerBar {...props({ onAttachManuscript })} />);
    const file = new File(["첫 장\r\n민지: 안녕"], "회차.txt", { type: "text/plain" });
    Object.defineProperty(file, "arrayBuffer", { value: undefined });
    fireEvent.change(screen.getByTestId("story-multimodal-file-input"), { target: { files: [file] } });
    await waitFor(() => expect(onAttachManuscript).toHaveBeenCalledWith("첫 장\n민지: 안녕", "회차.txt", expect.any(Function)));
  });

  it("PDF를 선택할 수 있고 적용 완료 전에는 성공을 표시하지 않는다", async () => {
    const applied = deferred<boolean>();
    const onAttachManuscript = vi.fn(() => applied.promise);
    render(<StoryMultimodalComposerBar {...props({ onAttachManuscript })} />);
    expect(screen.getByTestId("story-multimodal-file-input").getAttribute("accept")).toContain("application/pdf");
    choose();
    await waitFor(() => expect(onAttachManuscript).toHaveBeenCalledOnce());
    expect(screen.getByRole("status").textContent).not.toContain("불러왔어요");
    await act(async () => { applied.resolve(true); });
    expect(screen.getByRole("status").textContent).toContain("불러왔어요");
    expect(onAttachManuscript).toHaveBeenCalledWith("가져온 대본", "회차.pdf", expect.any(Function));
  });

  it("백업·교체 거절을 성공으로 표시하지 않는다", async () => {
    render(<StoryMultimodalComposerBar {...props({ onAttachManuscript: async () => false })} />);
    choose("회차.txt");
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("적용하지 않았어요"));
    expect(screen.getByRole("status").textContent).not.toContain("불러왔어요");
  });

  it("적용 중 예외를 파일 읽기 성공이나 형식 오류로 표시하지 않는다", async () => {
    render(<StoryMultimodalComposerBar {...props({ onAttachManuscript: async () => { throw new Error("저장 오류"); } })} />);
    choose();
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("파일을 적용하지 못했어요"));
    expect(screen.queryByRole("button", { name: "가져오기 취소" })).toBeNull();
  });

  it("읽는 사이 수동 편집한 원고를 덮어쓰지 않는다", async () => {
    const read = deferred<string>(); reader.mockReturnValue(read.promise);
    let revision = 0; const onAttachManuscript = vi.fn().mockResolvedValue(true);
    render(<StoryMultimodalComposerBar {...props({ onAttachManuscript, captureAttachmentTarget: () => { const before = revision; return () => revision === before; } })} />);
    choose(); revision += 1;
    await act(async () => { read.resolve("이전 선택"); });
    expect(onAttachManuscript).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("적용하지 않았어요");
  });

  it("연속 선택에서는 먼저 선택한 파일의 늦은 결과를 폐기한다", async () => {
    const first = deferred<string>(); reader.mockReturnValueOnce(first.promise).mockResolvedValueOnce("두 번째");
    const onAttachManuscript = vi.fn().mockResolvedValue(true);
    render(<StoryMultimodalComposerBar {...props({ onAttachManuscript })} />);
    choose("첫.pdf"); const firstSignal = reader.mock.calls[0]?.[1]; choose("둘.txt");
    await waitFor(() => expect(onAttachManuscript).toHaveBeenCalledOnce());
    await act(async () => { first.resolve("첫 번째"); });
    expect(firstSignal?.aborted).toBe(true);
    expect(onAttachManuscript).toHaveBeenCalledOnce();
    expect(onAttachManuscript).toHaveBeenCalledWith("두 번째", "둘.txt", expect.any(Function));
  });

  it("가져오기 취소는 읽기와 적용 대기 모두에 전달된다", async () => {
    const applied = deferred<boolean>();
    let applyGuard: (() => boolean) | undefined;
    const onAttachManuscript = vi.fn((_text: string, _name: string, guard: () => boolean) => { applyGuard = guard; return applied.promise; });
    render(<StoryMultimodalComposerBar {...props({ onAttachManuscript })} />);
    choose(); await waitFor(() => expect(onAttachManuscript).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "가져오기 취소" }));
    expect(applyGuard?.()).toBe(false);
    await act(async () => { applied.resolve(false); });
    expect(screen.getByRole("status").textContent).toBe("파일 가져오기를 취소했어요.");
  });

  it("작품을 바꿨다 돌아와도 이전 파일 결과를 적용하지 않는다", async () => {
    const first = deferred<string>(); reader.mockReturnValue(first.promise);
    const base = props(); const view = render(<StoryMultimodalComposerBar {...base} />);
    choose(); view.rerender(<StoryMultimodalComposerBar {...base} attachmentScope={{ ownerId: "author-a", projectId: "project-b" }} />);
    view.rerender(<StoryMultimodalComposerBar {...base} />);
    await act(async () => { first.resolve("다른 작품에서 끝난 원고"); });
    expect(base.onAttachManuscript).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("렌더 전 A→B→A 재로그인도 이전 작업을 무효화한다", async () => {
    const first = deferred<string>(); reader.mockReturnValue(first.promise);
    const base = props(); render(<StoryMultimodalComposerBar {...base} />); choose();
    act(() => {
      actor.owner = "author-b"; actor.revision += 1; actor.listeners.forEach((listener) => listener());
      actor.owner = "author-a"; actor.revision += 1; actor.listeners.forEach((listener) => listener());
    });
    await act(async () => { first.resolve("이전 계정 세션"); });
    expect(base.onAttachManuscript).not.toHaveBeenCalled();
  });

  it("화면이 닫히면 파일 결과를 적용하지 않는다", async () => {
    const first = deferred<string>(); reader.mockReturnValue(first.promise);
    const base = props(); const view = render(<StoryMultimodalComposerBar {...base} />); choose();
    const signal = reader.mock.calls[0]?.[1]; view.unmount();
    await act(async () => { first.resolve("늦은 결과"); });
    expect(signal?.aborted).toBe(true); expect(base.onAttachManuscript).not.toHaveBeenCalled();
  });
});
