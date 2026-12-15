// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioColorMatchSection, type StudioColorMatchAuthority } from "./StudioColorMatchSection";
import { encodeStudioColorMatchImage, loadStudioColorMatchImage } from "./studio-color-match-image";
import type { StudioAdvancedColorRgbaImage } from "../filter/advanced-color-filter-kernels";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { ImageEl } from "../studio-element-model";

const auth = vi.hoisted(() => ({ revision: 0, listeners: new Set<() => void>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSessionRevision: () => auth.revision,
  listeners: auth.listeners,
}));
vi.mock("@/shared/lib/i18n", () => ({ useT: () => (key: string) => key }));
vi.mock("./studio-color-match-image", () => ({
  loadStudioColorMatchImage: vi.fn(),
  encodeStudioColorMatchImage: vi.fn(),
  StudioColorMatchImageError: class extends Error { constructor(readonly code: string) { super(code); } },
}));
vi.mock("../StudioColorMatchPanel", () => ({
  StudioColorMatchPanel: ({ sourceImage, onApply }: {
    sourceImage: StudioAdvancedColorRgbaImage;
    onApply: (image: StudioAdvancedColorRgbaImage) => void;
  }) => <button type="button" data-testid="matched-source" data-pixels={Array.from(sourceImage.data).join(",")}
    onClick={() => onApply(sourceImage)}>색감 적용</button>,
}));

function pending<T>() {
  let resolve: (value: T) => void = () => { throw new Error("대기 중인 요청이 없어요."); };
  let reject: (reason: unknown) => void = () => { throw new Error("대기 중인 요청이 없어요."); };
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const pixels: StudioAdvancedColorRgbaImage = { width: 2, height: 1, data: new Uint8ClampedArray([20, 40, 60, 0, 80, 90, 100, 173]) };
function source(id = "image-a", src = "stable:private-a"): ImageEl {
  return { id, type: "image", src, x: 12, y: 34, width: 400, height: 200, rotation: 15, opacity: 0.7 };
}

describe("선택 원고의 실제 색감 편집 연결", () => {
  let generation: number;
  let allowed: boolean;
  let authority: StudioColorMatchAuthority;
  const patch = vi.fn();

  function view(selected: React.ComponentProps<typeof StudioColorMatchSection>["selected"] = source(), readableImageSrc: string | null = "blob:approved-a", scopeKey = "document-a/page-a") {
    return <StudioColorMatchSection selected={selected} readableImageSrc={readableImageSrc}
      disabledReason={null} authority={{ ...authority, scopeKey }} onPatch={patch} />;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    auth.revision = 0;
    auth.listeners.clear();
    generation = 1;
    allowed = true;
    authority = {
      scopeKey: "document-a/page-a",
      capture: () => ({ authScopeKey: "owner-a", workId: "work-a", accessGeneration: 1, documentGeneration: generation }),
      canApply: (ticket: StudioEditorMutationTicket) => allowed && ticket.documentGeneration === generation,
    };
    vi.mocked(loadStudioColorMatchImage).mockReset().mockResolvedValue(pixels);
    vi.mocked(encodeStudioColorMatchImage).mockReset().mockResolvedValue("data:image/png;base64,bWF0Y2hlZA==");
  });
  afterEach(cleanup);

  it("읽기 허용된 원본을 패널에 전달하고 명시 적용 시 src만 한 번 수정한다", async () => {
    const original = source();
    const saved = structuredClone(original);
    render(view(original));
    const button = await screen.findByRole("button", { name: "색감 적용" });
    expect(loadStudioColorMatchImage).toHaveBeenCalledWith("blob:approved-a", expect.any(AbortSignal));
    expect(button.getAttribute("data-pixels")).toBe(Array.from(pixels.data).join(","));
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch).toHaveBeenCalledWith({ src: "data:image/png;base64,bWF0Y2hlZA==" });
    expect(encodeStudioColorMatchImage).toHaveBeenCalledTimes(1);
    expect(original).toEqual(saved);
  });

  it("해석되지 않은 비공개 원본은 stable src로 우회해 읽지 않는다", () => {
    render(view(source(), null));
    expect(loadStudioColorMatchImage).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "색감 적용" })).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });

  it("잠긴 원고와 비활성 사유가 있는 원고를 읽거나 적용하지 않는다", () => {
    const { rerender } = render(view({ ...source(), locked: true }));
    expect(loadStudioColorMatchImage).not.toHaveBeenCalled();
    rerender(<StudioColorMatchSection selected={source()} readableImageSrc="blob:approved-a"
      disabledReason="원본 편집 잠금" authority={authority} onPatch={patch} />);
    expect(screen.getByRole("status").textContent).toBe("원본 편집 잠금");
    expect(loadStudioColorMatchImage).not.toHaveBeenCalled();
  });

  it.each(["selection", "source", "page"])("%s 변경 뒤 A로 돌아와도 이전 읽기 결과를 버린다", async (kind) => {
    const old = pending<StudioAdvancedColorRgbaImage>();
    vi.mocked(loadStudioColorMatchImage).mockReturnValueOnce(old.promise);
    const { rerender } = render(view());
    const oldSignal = vi.mocked(loadStudioColorMatchImage).mock.calls[0]?.[1];
    rerender(kind === "selection" ? view(source("image-b"))
      : kind === "source" ? view(source("image-a", "stable:b"), "blob:b") : view(source(), "blob:approved-a", "document-a/page-b"));
    rerender(view());
    await screen.findByRole("button", { name: "색감 적용" });
    const oldPixels = { ...pixels, data: new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]) };
    await act(async () => { old.resolve(oldPixels); await old.promise; });
    expect(oldSignal?.aborted).toBe(true);
    expect(screen.getByTestId("matched-source").getAttribute("data-pixels")).toBe(Array.from(pixels.data).join(","));
    expect(patch).not.toHaveBeenCalled();
  });

  it("같은 계정 재로그인 revision은 진행 중 결과와 화면을 즉시 교체한다", async () => {
    const old = pending<string>();
    vi.mocked(encodeStudioColorMatchImage).mockReturnValueOnce(old.promise);
    render(view());
    fireEvent.click(await screen.findByRole("button", { name: "색감 적용" }));
    const oldSignal = vi.mocked(encodeStudioColorMatchImage).mock.calls[0]?.[1];
    await act(async () => { auth.revision += 1; auth.listeners.forEach((notify) => notify()); });
    await act(async () => { old.resolve("data:image/png;base64,b2xk"); await old.promise; });
    expect(oldSignal?.aborted).toBe(true);
    expect(patch).not.toHaveBeenCalled();
    await waitFor(() => expect(loadStudioColorMatchImage).toHaveBeenCalledTimes(2));
  });

  it.each(["document", "permission"])("%s ticket이 달라지면 재렌더 전에도 적용하지 않는다", async (kind) => {
    render(view());
    const button = await screen.findByRole("button", { name: "색감 적용" });
    if (kind === "document") generation += 2;
    else allowed = false;
    fireEvent.click(button);
    expect(encodeStudioColorMatchImage).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("changed");
  });

  it("PNG 인코딩을 기다리는 중 권한이 바뀌면 늦은 결과를 커밋하지 않는다", async () => {
    const encoded = pending<string>();
    vi.mocked(encodeStudioColorMatchImage).mockReturnValueOnce(encoded.promise);
    render(view());
    fireEvent.click(await screen.findByRole("button", { name: "색감 적용" }));
    allowed = false;
    await act(async () => { encoded.resolve("data:image/png;base64,bGF0ZQ=="); await encoded.promise; });
    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("changed");
  });

  it("선택을 바꾸거나 패널을 닫으면 인코딩 중 원본도 다른 원고도 수정하지 않는다", async () => {
    const encoded = pending<string>();
    vi.mocked(encodeStudioColorMatchImage).mockReturnValueOnce(encoded.promise);
    const { rerender, unmount } = render(view());
    fireEvent.click(await screen.findByRole("button", { name: "색감 적용" }));
    const signal = vi.mocked(encodeStudioColorMatchImage).mock.calls[0]?.[1];
    rerender(view(source("image-b")));
    unmount();
    await act(async () => { encoded.resolve("data:image/png;base64,bGF0ZQ=="); await encoded.promise; });
    expect(signal?.aborted).toBe(true);
    expect(patch).not.toHaveBeenCalled();
  });

  it("읽기 취소 후 새로 읽으면 이전 요청의 늦은 성공을 버린다", async () => {
    const old = pending<StudioAdvancedColorRgbaImage>();
    vi.mocked(loadStudioColorMatchImage).mockReturnValueOnce(old.promise);
    render(view());
    fireEvent.click(screen.getByRole("button", { name: "studio.imageAdjustments.colorMatch.cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "studio.imageAdjustments.colorMatch.retry" }));
    await screen.findByRole("button", { name: "색감 적용" });
    await act(async () => { old.resolve({ ...pixels, data: new Uint8ClampedArray(8) }); await old.promise; });
    expect(screen.getByTestId("matched-source").getAttribute("data-pixels")).toBe(Array.from(pixels.data).join(","));
    expect(patch).not.toHaveBeenCalled();
  });

  it("읽기 실패 후 현재 ticket으로 다시 읽고 원본 변경 없이 재시도할 수 있다", async () => {
    vi.mocked(loadStudioColorMatchImage).mockRejectedValueOnce(new Error("decode"));
    render(view());
    await screen.findByRole("alert");
    generation += 1;
    fireEvent.click(screen.getByRole("button", { name: "studio.imageAdjustments.colorMatch.retry" }));
    fireEvent.click(await screen.findByRole("button", { name: "색감 적용" }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
  });
});
