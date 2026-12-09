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
afterEach(() => { cleanup(); });

describe("같은 이름의 설명 결과를 교체할 때의 비동기 상태", () => {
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
    await waitFor(() => expect(copyText).toHaveBeenCalledWith("다음 작업의 설명"));
  });

  it("이전 설명의 늦은 복사 완료가 새 설명의 복사 상태를 바꾸지 않는다", async () => {
    const previousCopy = Promise.withResolvers<boolean>();
    vi.mocked(copyText).mockReturnValueOnce(previousCopy.promise);
    const view = render(gallery(textArtifact("첫 설명")));
    await screen.findByText("첫 설명");
    fireEvent.click(screen.getByRole("button", { name: "설명 복사" }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith("첫 설명"));
    view.rerender(gallery(textArtifact("다음 설명")));
    await screen.findByText("다음 설명");
    fireEvent.click(screen.getByRole("button", { name: "설명 복사" }));
    await screen.findByRole("button", { name: "복사됨" });
    await act(async () => { previousCopy.resolve(false); });
    expect(screen.getByRole("button", { name: "복사됨" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(copyText).toHaveBeenLastCalledWith("다음 설명");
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
