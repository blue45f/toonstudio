import { unzipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioAiComicDirectorSession, studioAiComicDirectorCandidateDigest } from "../ai/studio-ai-comic-director-session";
import { appendScenarioImageCandidate, approveScenarioImageCandidate,
  scenarioImageInputFingerprint, scenarioImageReferenceSignature } from "../ai/studio-scenario-candidate-workflow";
import { layoutScenarioPanels } from "../workspace/scenario-layout";
import { comicChapterPages, exportComicChapter, inspectComicChapter, prepareComicChapterPublication } from "./comic-chapter-export";
import { renderComicChapterPage } from "./comic-chapter-render";

vi.mock("./comic-chapter-render", () => ({ renderComicChapterPage: vi.fn() }));
const render = vi.mocked(renderComicChapterPage);
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
function seed() {
  const scenes = layoutScenarioPanels([], 800, 1000, [1, 1, 2].map((page, i) => ({
    imagePrompt: "장면" + i, dialogue: "하린: 약속해.",
    sourceScript: { version: 1 as const, page, panel: i + 1, text: "장면 " + i,
      manualFrame: { x: i === 1 ? 400 : 0, y: 0, width: 400, height: 500 } },
  }))).panels.map((scene, i) => {
    const id = "art-" + i;
    const inputFingerprint = scenarioImageInputFingerprint(scene, scenarioImageReferenceSignature([]));
    return approveScenarioImageCandidate(appendScenarioImageCandidate(scene, { id, imageDataUrl: png, inputFingerprint }), id);
  });
  return createStudioAiComicDirectorSession({ id: "episode", title: "약속/1화", scenes });
}
beforeEach(() => {
  render.mockReset().mockImplementation(async (_, format) => format === "zip"
    ? new Blob([Uint8Array.from(atob(png.split(",")[1]), c => c.charCodeAt(0))], { type: "image/png" })
    : new Blob([Uint8Array.of(255, 216, 255, 217)], { type: "image/jpeg" }));
});

describe("검토한 회차 전체 저장", () => {
  it("원문 페이지·수동 프레임을 유지하고 마지막 대사를 새로 배치한다", () => {
    const session = seed();
    session.scenes[0].dialogue = "민수: 다시 만나!";
    const [first, second] = comicChapterPages(session);
    expect(first.panels.map(p => p.frame.x)).toEqual([24, 400]);
    expect(first.panels[0].bubbles[0].text).toBe("다시 만나!");
    expect(second.panels).toHaveLength(1);
    expect(session.scenes[0].bubbles[0].text).toBe("약속해.");
  });

  it.each([{ approvedImageCandidateId: undefined }, { selectedImageCandidateId: undefined }, { imagePrompt: "바뀐 장면" },
    { imageDataUrl: png + "X" }, { imageDataUrl: "https://example.invalid/panel.png" }, { aspect: "landscape" as const },
    { imageCandidates: [] }, { imageError: "실패" }])("마지막 컷이 유효하지 않으면 첫 페이지도 만들지 않는다 %#", async patch => {
    const session = seed();
    Object.assign(session.scenes[2], patch);
    expect(inspectComicChapter(session).blocked).toEqual([3]);
    await expect(exportComicChapter(session, "zip", new AbortController().signal)).rejects.toThrow();
    expect(render).not.toHaveBeenCalled();
  });

  it("중복된 후보 ID와 대사 수정 후 만료된 회차 승인을 거절한다", () => {
    const session = seed();
    const approved = { ...session, approval: { status: "active" as const, sessionRevision: session.revision,
      id: "approved", candidateDigest: studioAiComicDirectorCandidateDigest(session.scenes), createdAt: session.updatedAt } };
    expect(inspectComicChapter(approved).ready).toBe(true);
    session.scenes[1].dialogue = "다시 쓴 대사";
    expect(inspectComicChapter(approved).stale).toBe(true);
    const candidates = session.scenes[0].imageCandidates ?? [];
    session.scenes[0].imageCandidates = [...candidates, ...candidates];
    expect(inspectComicChapter(session).blocked).toEqual([1]);
  });

  it("PDF와 PNG ZIP에 두 페이지를 순서대로 담고 안전한 파일명을 쓴다", async () => {
    const session = seed();
    const signal = new AbortController().signal;
    const pdf = await exportComicChapter(session, "pdf", signal);
    expect(pdf.fileName).toBe("약속-1화.pdf");
    expect(await pdf.blob.text()).toContain("/Count 2");
    const zip = await exportComicChapter(session, "zip", signal);
    const files = unzipSync(new Uint8Array(await zip.blob.arrayBuffer()));
    expect(Object.keys(files).filter(name => name.endsWith(".png"))).toEqual(["pages/0001-1페이지.png", "pages/0002-2페이지.png"]);
    expect(Object.values(files).filter(data => data[0] === 137)).toHaveLength(2);
  });

  it("도중 취소와 마지막 페이지 오류에서 부분 산출물을 내지 않는다", async () => {
    const controller = new AbortController();
    render.mockImplementationOnce(async () => { controller.abort(); return new Blob(["ignored"]); });
    await expect(exportComicChapter(seed(), "pdf", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(render).toHaveBeenCalledTimes(1);
    render.mockResolvedValueOnce(new Blob(["png"], { type: "image/png" })).mockRejectedValueOnce(Error("마지막 페이지 오류"));
    await expect(exportComicChapter(seed(), "zip", new AbortController().signal)).rejects.toThrow("마지막 페이지 오류");
  });
});

it("페이지별 PNG와 AI 사용 여부를 넘기고 전달 도중 취소하면 임시 자료를 정리한다", async () => {
  const session = seed();
  session.scenes[0].imageProvenance = { action: "generated", provider: "test" };
  const api = await import("../publishing/publish-handoff");
  const repository = api.acquireStudioPublishHandoffRepository();
  const saved = { version: 1 as const, id: "chapter-record", title: session.title, createdAt: 1,
    expiresAt: 2, sourceWorkId: null, pages: [] };
  const save = vi.spyOn(repository, "save").mockResolvedValue(saved);
  const remove = vi.spyOn(repository, "remove").mockResolvedValue();
  try {
    const controller = new AbortController();
    expect(await prepareComicChapterPublication(session, "owner", controller.signal)).toBe("/studio/publish?handoff=chapter-record");
    expect(save.mock.calls[0][0]).toMatchObject({ title: session.title, chapter: { ownerId: "owner", aiAssisted: true },
      pages: [{ name: "1페이지.png", mime: "image/png" }, { name: "2페이지.png", mime: "image/png" }] });
    save.mockImplementationOnce(async () => { controller.abort(); return saved; });
    await expect(prepareComicChapterPublication(session, "owner", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(remove).toHaveBeenCalledWith(saved.id);
  } finally { save.mockRestore(); remove.mockRestore(); }
});
