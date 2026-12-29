// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { copyText } from "@/shared/lib/copy-text";

import { CreativeArtifactGallery } from "./CreativeArtifactGallery";
import type { CreativeArtifact } from "./creative-provider-schema";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("@/shared/lib/copy-text", () => ({ copyText: vi.fn() }));

function textArtifact(text: string, read: () => Promise<string> = async () => text): CreativeArtifact {
  const blob = new Blob([text], { type: "text/plain" });
  // jsdom에 없는 Blob.text를 보완하고 실제 읽기의 완료 순서를 제어한다.
  Object.defineProperty(blob, "text", { value: read });
  return { kind: "text", name: "caption.txt", blob };
}
function gallery(artifact: CreativeArtifact) {
  return <CreativeArtifactGallery artifacts={[artifact]} originId="retained-job" onReuse={vi.fn()} onVideo={vi.fn()} onLayer={vi.fn()} />;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(copyText).mockResolvedValue(true);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("같은 이름의 설명 결과를 교체할 때의 비동기 상태", () => {
  it("이미지만 원본 Blob 그대로 창작 보드로 전달한다", () => {
    vi.stubGlobal("URL", { createObjectURL: () => "blob:gallery", revokeObjectURL: vi.fn() });
    const image: CreativeArtifact = { kind: "image", name: "frame.png", blob: new Blob(["frame"], { type: "image/png" }) };
    const video: CreativeArtifact = { kind: "video", name: "turn.webm", blob: new Blob(["turn"], { type: "video/webm" }) };
    const onBoard = vi.fn();
    render(<CreativeArtifactGallery artifacts={[image, video]} originId="output" onReuse={vi.fn()} onVideo={vi.fn()} onLayer={vi.fn()} onBoard={onBoard} />);
    fireEvent.click(screen.getByRole("button", { name: "창작 보드로" }));
    expect(onBoard.mock.calls[0]?.[0]).toBe(image);
  });
  it("새 설명을 읽는 동안 이전 설명을 숨기고 이전 내용을 복사하지 못하게 한다", async () => {
    const nextRead = Promise.withResolvers<string>();
    const view = render(gallery(textArtifact("첫 작업의 설명")));
    await screen.findByText("첫 작업의 설명");
    view.rerender(gallery(textArtifact("다음 작업의 설명", () => nextRead.promise)));
    expect(screen.queryByText("첫 작업의 설명")).toBeNull();
    expect(screen.getByRole("button", { name: "설명 복사" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "다운로드" })).toBeTruthy();
    await act(async () => { nextRead.resolve("다음 작업의 설명"); });
    fireEvent.click(screen.getByRole("button", { name: "설명 복사" }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith("다음 작업의 설명", expect.any(AbortSignal)));
  });

  it("이전 설명의 늦은 복사 완료가 새 설명의 복사 상태를 바꾸지 않는다", async () => {
    const previousCopy = Promise.withResolvers<boolean>();
    vi.mocked(copyText).mockReturnValueOnce(previousCopy.promise);
    const view = render(gallery(textArtifact("첫 설명")));
    await screen.findByText("첫 설명");
    fireEvent.click(screen.getByRole("button", { name: "설명 복사" }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith("첫 설명", expect.any(AbortSignal)));
    const firstSignal = vi.mocked(copyText).mock.calls[0]?.[1];
    view.rerender(gallery(textArtifact("다음 설명")));
    expect(firstSignal?.aborted).toBe(true);
    await screen.findByText("다음 설명");
    fireEvent.click(screen.getByRole("button", { name: "설명 복사" }));
    await screen.findByRole("button", { name: "복사됨" });
    await act(async () => { previousCopy.resolve(false); });
    expect(screen.getByRole("button", { name: "복사됨" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(copyText).toHaveBeenLastCalledWith("다음 설명", expect.any(AbortSignal));
    expect(vi.mocked(copyText).mock.calls[1]?.[1]?.aborted).toBe(false);
  });

  it("설명을 두 번 복사하고 창을 닫아도 늦은 권한 거절이 새 대본을 덮어쓰지 않는다", async () => {
    const actual = await vi.importActual<typeof import("@/shared/lib/copy-text")>("@/shared/lib/copy-text");
    const pending = Promise.withResolvers<void>();
    const writeText = vi.fn().mockReturnValueOnce(pending.promise).mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
    const retry = vi.fn(() => true);
    const previous = Object.getOwnPropertyDescriptor(document, "execCommand");
    vi.mocked(copyText).mockImplementationOnce(actual.copyText).mockImplementationOnce(actual.copyText);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    Object.defineProperty(document, "execCommand", { configurable: true, value: retry });
    try {
      const view = render(gallery(textArtifact("이미지 설명")));
      await screen.findByText("이미지 설명");
      const copy = screen.getByRole("button", { name: "설명 복사" });
      fireEvent.click(copy);
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      fireEvent.click(copy);
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
      view.unmount();
      expect(await actual.copyText("[4화] 대본과 컷 계획")).toBe(true);
      await act(async () => { pending.reject(new Error("denied")); });
      expect(retry).not.toHaveBeenCalled();
      expect(writeText).toHaveBeenLastCalledWith("[4화] 대본과 컷 계획");
    } finally {
      if (previous) Object.defineProperty(document, "execCommand", previous);
      else Reflect.deleteProperty(document, "execCommand");
    }
  });

  it("다른 결과를 열면 이전 파일의 읽기 오류를 남기지 않는다", async () => {
    const view = render(gallery(textArtifact("읽지 못한 설명", async () => { throw new Error("원본 읽기 실패"); })));
    expect((await screen.findByRole("alert")).textContent).toBe("원본 읽기 실패");
    view.rerender(gallery(textArtifact("복구된 설명")));
    await screen.findByText("복구된 설명");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "다운로드" })).toBeTruthy();
  });

  it("복사를 다시 시도해 성공하면 이전 복사 오류를 지운다", async () => {
    vi.mocked(copyText).mockResolvedValueOnce(false);
    render(gallery(textArtifact("복사할 설명")));
    await screen.findByText("복사할 설명");
    fireEvent.click(screen.getByRole("button", { name: "설명 복사" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "설명 복사" }));
    await screen.findByRole("button", { name: "복사됨" });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("실제 이미지 결과의 명시적 선화 전달", () => {
  const artifact: CreativeArtifact = { kind: "image", name: "generated.png", blob: new Blob(["source"], { type: "image/png" }) };
  beforeEach(() => {
    vi.stubGlobal("URL", class extends URL { static createObjectURL() { return "blob:gallery-fixture"; } static revokeObjectURL() {} });
  });
  it("선화 전달 action은 원본 Blob을 넘기고 기존 작업실·영상 command를 실행하지 않는다", () => {
    const trace = vi.fn(); const layer = vi.fn(); const video = vi.fn();
    render(<CreativeArtifactGallery artifacts={[artifact]} originId="job" onReuse={vi.fn()} onVideo={video} onLayer={layer} onLineart={trace} />);
    expect(trace).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("button", { name: "편집 가능한 선화로 보내기" }));
    expect(trace).toHaveBeenCalledExactlyOnceWith(artifact); expect(layer).not.toHaveBeenCalled(); expect(video).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "다운로드" })).toHaveProperty("disabled", false);
    expect(screen.getByText(/단색 선화로 트레이싱/u)).toBeTruthy();
  });
  it("계정 전달 권한이 없으면 action만 비활성화하고 원본 다운로드를 유지한다", () => {
    render(gallery(artifact));
    expect(screen.getByRole("button", { name: "편집 가능한 선화로 보내기" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "다운로드" })).toHaveProperty("disabled", false);
    expect(screen.getByText(/로그인한 계정/u)).toBeTruthy();
  });
});
