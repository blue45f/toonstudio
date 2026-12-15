import { describe, expect, it } from "vitest";
import { getStoryToolDefinition } from "../story-tools/story-tool-catalog";
import { createStudioAiComicDirectorSession } from "../ai/studio-ai-comic-director-session";
import { layoutScenarioPanels } from "../workspace/scenario-layout";
import { changeHistory, decodeHistory, historyScope, type ComicResult } from "./comic-image-history";
import { validateComicImageSize, applicationCopy, checkedComicImage } from "./comic-image-io";
import { appendComicPage, registerCast, reviewComicResult } from "./comic-image-review";
import { imageRequest, type ComicOptions } from "./comic-image-task";
import { comicTools, groups } from "./comic-tool-catalog";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const result: ComicResult = { id: "fresh", width: 1, height: 1, title: "강변", dataUrl: png,
  createdAt: "2026-12-11T00:00:00.000Z", provenance: { action: "edited", transport: "byok", model: "model" } };
function seed(count = 1) {
  const first = layoutScenarioPanels([], 800, 1000, [{ imagePrompt: "역", dialogue: "",
    sourceScript: { version: 1, page: 7, panel: 1, text: "역" } }]).panels[0];
  const imageCandidates = Array.from({ length: count }, (_, i) => ({ id: "old-" + i, imageDataUrl: png,
    createdAt: result.createdAt, inputFingerprint: "saved" }));
  const art = { ...first, imageCandidates, imageDataUrl: png, selectedImageCandidateId: "old-0",
    approvedImageCandidateId: "old-0", approvalRevision: 3 };
  return createStudioAiComicDirectorSession({ id: "session", title: "기존", storyText: "기차", scenes: [art] });
}

describe("만화 도구와 원고 인계", () => {
  it("도구 ID와 집필 프리셋을 원본 카탈로그에 대조한다", () => {
    expect(comicTools).toHaveLength(54);
    expect(new Set(comicTools.map(t => t.id)).size).toBe(54);
    expect(groups.map(([g]) => comicTools.filter(t => t.group === g).length)).toEqual([7, 3, 13, 15, 8, 8]);
    const writing = comicTools.filter(t => t.engine === "writing");
    expect(writing).toHaveLength(11);
    for (const entry of writing) expect(getStoryToolDefinition(entry.instruction)?.id).toBe(entry.instruction);
  });
  it("새 컷은 기존 후보·승인을 보존하고 페이지 번호를 이어간다", () => {
    const session = seed();
    const next = reviewComicResult(session, result, -1);
    expect(next.scenes?.[0]).toBe(session.scenes[0]);
    expect(next.scenes?.[0]?.approvedImageCandidateId).toBe("old-0");
    expect(next.scenes?.[1]).toMatchObject({ sourceScript: { page: 8 }, selectedImageCandidateId: "fresh" });
  });
  it("후보를 적용한 컷의 승인만 해제하고 입력은 그대로 둔다", () => {
    const session = seed(), before = JSON.stringify(session);
    const next = reviewComicResult(session, result, 0);
    expect(next.approval).toBeNull();
    expect(next.scenes?.[0]?.approvedImageCandidateId).toBeUndefined();
    expect(next.scenes?.[0]?.approvalRevision).toBeUndefined();
    expect(next.scenes?.[0]?.imageCandidates?.map(c => c.id)).toEqual(["old-0", "fresh"]);
    expect(next.scenes?.[0]?.imageProvenance).toEqual(result.provenance);
    expect(JSON.stringify(session)).toBe(before);
  });
  it("후보 포화·중복·잘못된 대상·원고 초과를 거부한다", () => {
    const full = seed(12);
    expect(() => reviewComicResult(full, result, 0)).toThrow();
    expect(full.scenes[0]?.imageCandidates).toHaveLength(12);
    expect(() => reviewComicResult(seed(), { ...result, id: "old-0" }, -1)).toThrow();
    expect(() => reviewComicResult(seed(), result, 1)).toThrow();
    expect(() => reviewComicResult(seed(), { ...result, dataUrl: png + "x".repeat(2097152) }, 0)).toThrow();
  });
  it("컷 좌우 배치를 유지하며 겹침과 범위 초과를 차단한다", () => {
    const box = { description: "눈", dialogue: "", frame: { x: 0, y: 0, width: 400, height: 500 } };
    const right = { ...box, frame: { ...box.frame, x: 400 } };
    const auto = appendComicPage(seed(), [{description:"눈",dialogue:""}, {description:"비",dialogue:""}]).scenes!.slice(-2);
    expect(auto[1].frame.y).toBeGreaterThanOrEqual(auto[0].frame.y + auto[0].frame.height);
    expect(() => appendComicPage(seed(), [box,{description:"눈",dialogue:""}])).toThrow();
    const next = appendComicPage(seed(), [box, right]);
    expect(next.scenes?.[2]?.frame).toMatchObject({ x: 400, width: 400, height: 500 });
    expect(() => appendComicPage(seed(), [box, box])).toThrow();
    expect(() => appendComicPage(seed(), [{ ...box, frame: { ...box.frame, y: 600 } }])).toThrow();
    expect(() => appendComicPage(seed(), Array.from({ length: 24 }, () => ({ description: "눈", dialogue: "" })))).toThrow();
  });
  it("검토 전 인물 참조 전송을 막고 유니코드 중복을 거부한다", () => {
    const s = seed();
    const patch = registerCast(s, "별 | 갈색 머리\n하늘");
    expect(patch.visualBible?.revision).toBe(s.visualBible.revision + 1);
    expect(patch.visualBible?.entries.at(-2)).toMatchObject({ name: "별", constraints: [{ description: "갈색 머리" }],
      canSendToExternalProvider: false, rightsStatus: "review_required" });
    expect(() => registerCast(s, "Ａ\nA")).toThrow();
    expect(() => registerCast(s, "인물|" + "긴".repeat(501))).toThrow();
  });
});

const options: ComicOptions = { toolId: "character-pose", source: png, guide: png, references: [], prompt: "밤",
  style: "펜", size: "1024x1024", option: "", rotation: 0, tilt: 0, zoom: 1, density: 50,
  sourceLanguage: "ko", targetLanguage: "en" };

describe("AI 요청 및 저장 경계", () => {
  it("인물과 자세 및 화풍 참조의 순서와 역할을 고정한다", () => {
    const ref = { dataUrl: png, referenceId: "provided", role: "style" as const };
    expect(imageRequest({ ...options, references: [ref] }).references.map(r => r.role)).toEqual(["character", "method", "style"]);
    expect(() => imageRequest({ ...options, references: Array(5).fill(ref) })).toThrow();
    expect(() => imageRequest({ ...options, references: [{ ...ref, role: "method" }] })).toThrow();
    expect(imageRequest({ ...options, toolId: "manga-background" }).references).toEqual([]);
  });
  it.each([{ guide: "" }, { source: "" }, { toolId: "comic-speech-bubble" }, { prompt: "a".repeat(6001) },
    { toolId: "camera-angle", option: "Profile", rotation: 181 }, { toolId: "camera-angle", option: "Profile", tilt: NaN },
    { toolId: "screentone", option: "Square", density: 101 }, { toolId: "screentone", option: "invalid" },
    { toolId: "comic-translator", targetLanguage: " " }])("실행 불가 입력 %#", patch => {
      expect(() => imageRequest({ ...options, ...patch })).toThrow();
    });
  it("농도 끝값과 언어를 전달한다", () => {
    for (const density of [0, 100]) expect(imageRequest({ ...options, toolId: "screentone", option: "Line", density }).prompt).toContain(density + "%");
    expect(imageRequest({ ...options, toolId: "comic-translator" })).toMatchObject({ action: "translated", prompt: expect.stringContaining("ko to en") });
  });
  it.each([[0, 1], [2049, 2], [2001, 2000], [2, NaN], [1, 0.5]])("크기 %i × %i 거부", (w, h) => {
    expect(() => validateComicImageSize(w, h)).toThrow();
  });
  it("허용 경계 및 이미지 서명·사본 품질을 검사한다", async () => {
    expect(() => validateComicImageSize(2000, 2000)).not.toThrow();
    await expect(checkedComicImage("data:image/png;base64,YWJj")).rejects.toThrow();
    await expect(applicationCopy(png, 1024, 96, new AbortController().signal)).rejects.toThrow();
  });
  it("계정과 세션을 분리하고 인증 만료 시 저장하지 않는다", async () => {
    expect(historyScope("a", "b/c")).not.toBe(historyScope("a/b", "c"));
    expect(historyScope(null, "s")).not.toBe(historyScope("null", "s"));
    await expect(changeHistory("unused", () => false, { add: result })).rejects.toThrow();
  });
  it("손상·중복·초과 기록을 자동 삭제하지 않고 거절하며 허용 속성만 반환한다", () => {
    expect(decodeHistory(null)).toEqual([]);
    const safe = decodeHistory(JSON.stringify([{ ...result, secret: "private", provenance: { ...result.provenance, extra: "private" } }]));
    expect(safe[0]?.provenance).toMatchObject(result.provenance ?? {});
    expect(JSON.stringify(safe)).not.toContain("private");
    for (const invalid of ["{", "{}", JSON.stringify([result, result]), JSON.stringify([{ ...result, dataUrl: "bad" }]),
      JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ ...result, id: String(i) })))]) expect(() => decodeHistory(invalid)).toThrow();
  });
});
