// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioProjectWithInitialDocument } from "../../studio-project-creation";
import { archiveStudioProjectDocument } from "../../studio-project-document-store";
import { studioEpisodeDocumentHref } from "../studio-episode-document-handoff";
import { createPlotrDocumentFromTemplate } from "./plotr-device-store";
import { appendStoryNativePages } from "./story-native-editor-pages";
import { prepareStoryNativeHandoff, readStoryNativeHandoff, storyNativeTarget, type StoryNativeHandoff } from "./story-native-editor-handoff";
import { removeOrClearConsistencyAsset, restoreOriginalAssetAppearance } from "./plotr-consistency-and-batch";
import type { PageState } from "../../studio-page-state";

const state = vi.hoisted(() => ({ owner: "author-one", data: new Map<string, string>(), fail: false, corruptRead: false, changeOwnerOnWrite: false }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ getAuthUserId: () => state.owner }));
vi.mock("../studio-planning-document-store", () => ({ withPlanningDocument: async (_namespace: string, key: string, update: (store: { get: (name: string) => Promise<string | null>; set: (name: string, raw: string) => Promise<void> }, raw: string | null) => unknown) => update({ get: async (name) => state.corruptRead ? "damaged" : state.data.get(name) ?? null, set: async (name, raw) => {
  if (state.fail) throw new Error("disk full");
  state.data.set(name, raw);
  if (state.changeOwnerOnWrite) state.owner = "another-author";
} }, state.data.get(key) ?? null) }));
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); state.data.clear(); state.owner = "author-one"; state.fail = false; state.corruptRead = false; state.changeOwnerOnWrite = false; });
function fixture() {
  const { project, document: target } = createStudioProjectWithInitialDocument(localStorage, { title: "내 작품", kind: "webtoon" });
  const document = createPlotrDocumentFromTemplate(project.id, "rofan");
  const href = studioEpisodeDocumentHref(target, "episode-one", "storyboard");
  if (!href) throw new Error("fixture target missing");
  return { project, target, document, href };
}
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==";
const source = { dataUrl: PNG, width: 1, height: 1, model: "test-raster", prompt: "original", createdAtIso: "2026-12-09T00:00:00.000Z", inputFingerprint: "test" };

describe("원본을 보관한 기존 2D 원고 인계", () => {
  it("실제 프로젝트 원고 URL을 받아 저장 확인 후 계정·프로젝트·원고에 묶인 토큰을 만든다", async () => {
    const { project, target, document, href } = fixture();
    expect(storyNativeTarget(href, project.id).target.id).toBe(target.id);
    const result = await prepareStoryNativeHandoff(document, href, new AbortController().signal);
    const url = new URL(result, "https://test.invalid");
    const token = url.searchParams.get("storyHandoff");
    expect(token).toBeTruthy();
    const restored = await readStoryNativeHandoff(token!, project.id, target.id);
    expect(restored.document.rawScript).toBe(document.rawScript);
    expect(restored.document.cuts).toHaveLength(document.cuts.length);
    await expect(readStoryNativeHandoff(token!, project.id, target.id, "someone-else")).rejects.toThrow();
    await expect(readStoryNativeHandoff(token!, "other-project", target.id)).rejects.toThrow();
    await expect(readStoryNativeHandoff(token!, project.id, "other-document")).rejects.toThrow();
  });
  it("외부 URL, 보관된 원고, 저장 실패와 검증 실패에서는 이동 링크를 만들지 않는다", async () => {
    const { project, target, document, href } = fixture();
    expect(() => storyNativeTarget(`https://external.invalid${href}`, project.id)).toThrow();
    state.fail = true;
    await expect(prepareStoryNativeHandoff(document, href, new AbortController().signal)).rejects.toThrow("disk full");
    state.fail = false; state.corruptRead = true;
    await expect(prepareStoryNativeHandoff(document, href, new AbortController().signal)).rejects.toThrow("저장");
    state.corruptRead = false;
    archiveStudioProjectDocument(localStorage, project.id, target.id);
    expect(() => storyNativeTarget(href, project.id)).toThrow();
  });
  it("취소 또는 인계 저장 중 계정 전환은 늦은 이동을 막는다", async () => {
    const { document, href } = fixture();
    const controller = new AbortController(); controller.abort();
    await expect(prepareStoryNativeHandoff(document, href, controller.signal)).rejects.toThrow();
    expect(state.data.size).toBe(0);
    state.changeOwnerOnWrite = true;
    await expect(prepareStoryNativeHandoff(document, href, new AbortController().signal)).rejects.toThrow("계정");
  });
  it("기존 페이지를 보존하고 원본 이미지·별도 말풍선·병합 원본·제작 메모를 새 페이지에 넣으며 반복 적용을 막는다", () => {
    const { project, target, document } = fixture();
    const cut = { ...document.cuts[0], generatedImage: source, sourceImages: [{ ...source, prompt: "before merge" }], bubblesApplied: true };
    const handoff: StoryNativeHandoff = { token: crypto.randomUUID(), owner: state.owner, projectId: project.id, documentId: target.id, createdAtIso: new Date().toISOString(), document: { ...document, cuts: [cut] } };
    const existing: PageState = { id: "old", name: "기존 원고", bg: "#ffffff", bgGrad: null, canvasH: 1000, elements: [] };
    const result = appendStoryNativePages([existing], handoff, 800);
    expect(result).toHaveLength(2);
    expect(result![0]).toBe(existing);
    const added = result![1];
    expect(added.elements.filter((element) => element.type === "image").map((element) => element.src)).toEqual([PNG, PNG]);
    expect(added.elements.filter((element) => element.type === "bubble").map((element) => element.text)).toEqual(cut.dialogues.map((line) => line.text));
    expect(added.elements.find((element) => element.name === "병합 전 원본")?.hidden).toBe(true);
    expect(added.elements.find((element) => element.name === "제작 메모 원문")).toMatchObject({ type: "text", hidden: true });
    expect(appendStoryNativePages(result!, handoff)).toBeNull();
    expect(JSON.stringify(existing)).not.toContain("story-");
  });
  it("생성된 소재를 비울 때도 원본 바이트를 보존하고 복원한다", () => {
    const { document } = fixture();
    const asset = { ...document.assets[0], referenceImageDataUrl: undefined, generatedImage: source };
    const cleared = removeOrClearConsistencyAsset([asset], asset.id, document.projectId);
    expect(cleared.action).toBe("cleared-visual");
    expect(cleared.nextAssets[0].generatedImage).toBeUndefined();
    const restored = restoreOriginalAssetAppearance(cleared.nextAssets, asset.id, document.projectId);
    expect(restored.nextAssets[0].referenceImageDataUrl).toBe(PNG);
  });
});
