// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createStudioAiComicDirectorSession } from "../ai/studio-ai-comic-director-session";
import { appendScenarioImageCandidate, approveScenarioImageCandidate,
  scenarioImageInputFingerprint, scenarioImageReferenceSignature } from "../ai/studio-scenario-candidate-workflow";
import { layoutScenarioPanels } from "../workspace/scenario-layout";
import { exportComicChapter, prepareComicChapterPublication } from "./comic-chapter-export";
import ComicChapterExport from "./ComicChapterExport";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./comic-chapter-export", async load => ({
  ...await load<typeof import("./comic-chapter-export")>(), exportComicChapter: vi.fn(), prepareComicChapterPublication: vi.fn(),
}));

function episode() {
  const [scene] = layoutScenarioPanels([], 800, 1000, [{ imagePrompt: "밤", dialogue: "별이다." }]).panels;
  const approved = approveScenarioImageCandidate(appendScenarioImageCandidate(scene, {
    id: "art", imageDataUrl: "data:image/png;base64,aQ==",
    inputFingerprint: scenarioImageInputFingerprint(scene, scenarioImageReferenceSignature([])),
  }), "art");
  return createStudioAiComicDirectorSession({ id: "one", scenes: [approved] });
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); });

it("승인한 컷이 있어도 현재 대사 확인 전에는 저장하지 않고, 원고가 바뀌면 진행을 취소한다", async () => {
  const session = episode();
  const downloads: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
  const screenView = render(<ComicChapterExport session={session} disabled={false} />);
  const pdf = screen.getByRole("button", { name: "PDF 저장" });
  expect(pdf.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  vi.mocked(exportComicChapter).mockImplementation((_session, _format, signal) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }));
  fireEvent.click(pdf);
  expect(exportComicChapter).toHaveBeenCalledOnce();
  const signal = vi.mocked(exportComicChapter).mock.calls[0][2];
  screenView.rerender(<ComicChapterExport session={{ ...session, revision: 2 }} disabled={false} />);
  expect(signal.aborted).toBe(true);
  expect(pdf.hasAttribute("disabled")).toBe(true);
  expect(downloads).toEqual([]);

  const file = { fileName: "chapter.zip", blob: new Blob(["zip"]) };
  vi.mocked(exportComicChapter).mockResolvedValue(file);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: /ZIP/ }));
  await waitFor(() => expect(downloads).toEqual([file.fileName]));
});

it("승인이 필요한 컷 번호를 알려주고 다운로드를 차단한다", () => {
  const session = episode();
  session.scenes[0].imagePrompt = "다른 밤";
  render(<ComicChapterExport session={session} disabled={false} />);
  expect(screen.getByRole("status").textContent).toContain("1");
  expect(screen.queryByRole("button")).toBeNull();
});

it("검토한 회차만 게시 초안으로 전달하고 리믹스는 편집기의 원작 인계를 유지한다", async () => {
  const session = episode();
  const open = vi.fn();
  vi.mocked(prepareComicChapterPublication).mockResolvedValue("/studio/publish?handoff=example123");
  const view = render(<ComicChapterExport session={session} disabled={false} onOpenPublish={open} />);
  const button = screen.getByRole("button", { name: /새 초안/ });
  fireEvent.click(button);
  expect(prepareComicChapterPublication).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button);
  await waitFor(() => expect(open).toHaveBeenCalledWith("/studio/publish?handoff=example123"));
  expect(prepareComicChapterPublication).toHaveBeenCalledOnce();
  view.rerender(<ComicChapterExport session={{ ...session, remixSourceWorkId: "source" }} disabled={false} onOpenPublish={open} />);
  expect(screen.queryByRole("button", { name: /새 초안/ })).toBeNull();
});
