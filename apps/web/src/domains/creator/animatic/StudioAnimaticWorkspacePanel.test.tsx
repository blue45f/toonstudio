// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { exportStudioAnimaticVideo } from "./studio-animatic-video-export";
import { createStudioAnimaticWorkspace, type StudioAnimaticWorkspaceDocument } from "./studio-animatic-workspace";
import { StudioAnimaticWorkspacePanel } from "./StudioAnimaticWorkspacePanel";

const mockRepo = vi.hoisted(() => ({
  load: vi.fn(async (): Promise<StudioAnimaticWorkspaceDocument | null> => null),
  putAsset: vi.fn(async (bytes: Uint8Array, mime: string) => ({ hash: `sha256:${"a".repeat(64)}` as const, bytes: bytes.byteLength, mime })),
}));

vi.mock("./studio-animatic-video-export", () => ({ exportStudioAnimaticVideo: vi.fn() }));
vi.mock("./studio-animatic-workspace-persistence", () => ({
  createStudioAnimaticWorkspaceRepository: () => mockRepo,
}));
vi.mock("./use-studio-animatic-media", () => ({
  useStudioAnimaticMedia: () => ({ images: new Map(), audio: new Map(), busy: false, error: null }),
  decodeStudioAnimaticAudio: vi.fn(),
}));
vi.mock("./StudioAnimaticCanvas", () => ({ StudioAnimaticCanvas: () => <div /> }));

beforeEach(() => {
  vi.clearAllMocks();
  mockRepo.load.mockResolvedValue(null);
  mockRepo.putAsset.mockImplementation(async (bytes: Uint8Array, mime: string) => ({ hash: `sha256:${"a".repeat(64)}` as const, bytes: bytes.byteLength, mime }));
});
afterEach(cleanup);

function renderWorkspace() {
  const pages = [{ id: "page-1", name: "도입", canvasH: 1080 }];
  const workspace = createStudioAnimaticWorkspace(pages, "work-1");
  return render(<StudioAnimaticWorkspacePanel workScope="work-1" pages={pages} workspace={workspace}
    persistenceStatus={{ busy: false, error: null }} onHydrate={vi.fn()} onCommit={() => true}
    capturePages={vi.fn()} />);
}

describe("storyboard video preparation cancellation", () => {
  it("exposes cancel before the encoder reports progress and aborts pending audio preparation", async () => {
    let requestedSignal: AbortSignal | undefined;
    vi.mocked(exportStudioAnimaticVideo).mockImplementation(({ signal }) => {
      requestedSignal = signal;
      // AudioContext.resume may wait for permission indefinitely, before the first onProgress.
      return new Promise<Blob>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("내보내기를 취소했어요.", "AbortError")), { once: true });
      });
    });
    renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "오디오 포함 영상 내보내기" }));
    await waitFor(() => expect(exportStudioAnimaticVideo).toHaveBeenCalledOnce());
    const cancel = screen.getByRole("button", { name: "영상 내보내기 취소" });
    expect(screen.getByRole("progressbar", { name: "스토리보드 작업 진행률" }).getAttribute("value")).toBe("0");
    fireEvent.click(cancel);

    await waitFor(() => expect(requestedSignal?.aborted).toBe(true));
    await waitFor(() => expect(screen.queryByRole("button", { name: "영상 내보내기 취소" })).toBeNull());
    expect((screen.getByRole("button", { name: "오디오 포함 영상 내보내기" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("clears the initial preparation progress and permits retry after an early encoder rejection", async () => {
    vi.mocked(exportStudioAnimaticVideo).mockRejectedValueOnce(new Error("codec unavailable"));
    renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "오디오 포함 영상 내보내기" }));

    await waitFor(() => expect(screen.getByText("codec unavailable")).toBeTruthy());
    expect(screen.queryByRole("progressbar", { name: "스토리보드 작업 진행률" })).toBeNull();
    expect(screen.queryByRole("button", { name: "영상 내보내기 취소" })).toBeNull();
    expect((screen.getByRole("button", { name: "오디오 포함 영상 내보내기" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("원고를 캡처하면 그 페이지의 너비를 적어 컷을 제자리에서 자르게 한다", async () => {
    const pages = [{ id: "page-1", name: "도입", canvasW: 1200, canvasH: 1600 }, { id: "page-2", name: "전개", canvasH: 1080 }];
    const onCommit = vi.fn((_before: StudioAnimaticWorkspaceDocument, _after: StudioAnimaticWorkspaceDocument) => true);
    const canvas = { width: 1200, height: 1600, toBlob: (done: (blob: Blob) => void) => done({ arrayBuffer: async () => new ArrayBuffer(4) } as Blob) } as unknown as HTMLCanvasElement;
    render(<StudioAnimaticWorkspacePanel workScope="work-1" pages={pages} workspace={createStudioAnimaticWorkspace(pages, "work-1")}
      persistenceStatus={{ busy: false, error: null }} onHydrate={vi.fn()} onCommit={onCommit} capturePages={async () => [{ ...canvas }]} />);
    fireEvent.click(screen.getByRole("button", { name: "원고 미리보기 갱신" }));
    await waitFor(() => expect(onCommit).toHaveBeenCalled());
    const artwork = onCommit.mock.calls.at(-1)![1].artwork;
    expect(artwork.map(({ documentWidth, documentHeight }) => [documentWidth, documentHeight])).toEqual([[1200, 1600], [720, 1080]]);
    // 컷이 없는 페이지는 한 장 전체가 한 컷이다.
    expect(onCommit.mock.calls.at(-1)![1].timeline.segments.map(({ sourceRect }) => sourceRect.width)).toEqual([1200, 720]);
  });

  it("appends cinematic 3-cut montage segments to workspace timeline via onCommit", () => {
    const pages = [{ id: "page-1", name: "도입", canvasH: 1080 }];
    const workspace = createStudioAnimaticWorkspace(pages, "work-1");
    const onCommit = vi.fn(
      (_before: StudioAnimaticWorkspaceDocument, _after: StudioAnimaticWorkspaceDocument) => true,
    );
    render(
      <StudioAnimaticWorkspacePanel
        workScope="work-1"
        pages={pages}
        workspace={workspace}
        persistenceStatus={{ busy: false, error: null }}
        onHydrate={vi.fn()}
        onCommit={onCommit}
        capturePages={vi.fn()}
      />,
    );

    const disclosure = screen.getByTestId("directing-kit-disclosure") as HTMLDetailsElement;
    disclosure.open = true;
    fireEvent.click(screen.getByTestId("montage-preset-romance-twoshot-cross"));
    fireEvent.click(screen.getByTestId("montage-apply-animatic-btn"));

    expect(onCommit).toHaveBeenCalledTimes(1);
    const call = onCommit.mock.calls[0];
    expect(call).toBeDefined();
    const after = call![1];
    expect(after.timeline.segments.length).toBe(workspace.timeline.segments.length + 3);
  });

  it("hides the video cancel button while capturing artwork progress", async () => {
    const pages = [{ id: "page-1", name: "도입", canvasH: 1080 }, { id: "page-2", name: "전개", canvasH: 1080 }];
    const workspace = createStudioAnimaticWorkspace(pages, "work-1");
    let resolveSecondPage!: (canvases: HTMLCanvasElement[]) => void;
    const makeCanvas = () => ({
      width: 720,
      height: 1080,
      toBlob: (done: (blob: Blob) => void) => done({ arrayBuffer: async () => new ArrayBuffer(4) } as Blob),
    } as unknown as HTMLCanvasElement);
    const capturePages = vi.fn()
      .mockResolvedValueOnce([makeCanvas()])
      .mockImplementationOnce(() => new Promise<HTMLCanvasElement[]>((resolve) => { resolveSecondPage = resolve; }));

    render(
      <StudioAnimaticWorkspacePanel
        workScope="work-1"
        pages={pages}
        workspace={workspace}
        persistenceStatus={{ busy: false, error: null }}
        onHydrate={vi.fn()}
        onCommit={() => true}
        capturePages={capturePages}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "원고 미리보기 갱신" }));
    await waitFor(() => expect(screen.getByRole("progressbar", { name: "스토리보드 작업 진행률" })).toBeTruthy());
    expect(screen.queryByRole("button", { name: "영상 내보내기 취소" })).toBeNull();

    resolveSecondPage([makeCanvas()]);
    await waitFor(() => expect(screen.queryByRole("progressbar", { name: "스토리보드 작업 진행률" })).toBeNull());
  });

  it("does not restart async workspace hydration when onHydrate changes identity on rerender", async () => {
    const pages = [{ id: "page-1", name: "도입", canvasH: 1080 }];
    const loadedWorkspace = createStudioAnimaticWorkspace(pages, "work-1");
    let resolveLoad!: (value: StudioAnimaticWorkspaceDocument | null) => void;
    mockRepo.load.mockImplementationOnce(() => new Promise((resolve) => { resolveLoad = resolve; }));
    const firstHydrate = vi.fn();
    const secondHydrate = vi.fn();

    const { rerender } = render(
      <StudioAnimaticWorkspacePanel
        workScope="work-1"
        pages={pages}
        workspace={null}
        persistenceStatus={{ busy: false, error: null }}
        onHydrate={firstHydrate}
        onCommit={() => true}
        capturePages={vi.fn()}
      />,
    );

    await waitFor(() => expect(mockRepo.load).toHaveBeenCalledTimes(1));
    rerender(
      <StudioAnimaticWorkspacePanel
        workScope="work-1"
        pages={pages}
        workspace={null}
        persistenceStatus={{ busy: false, error: null }}
        onHydrate={secondHydrate}
        onCommit={() => true}
        capturePages={vi.fn()}
      />,
    );
    expect(mockRepo.load).toHaveBeenCalledTimes(1);

    resolveLoad(loadedWorkspace);
    await waitFor(() => expect(secondHydrate).toHaveBeenCalledWith(loadedWorkspace));
    expect(firstHydrate).not.toHaveBeenCalled();
  });
});
