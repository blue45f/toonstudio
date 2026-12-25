// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioProjectWithInitialDocument } from "../../project/project-creation";
import { archiveStudioProjectDocument } from "../../project/project-document-store";
import { studioEpisodeDocumentHref } from "../studio-episode-document-handoff";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { appendStoryNativePages } from "./story-native-editor-pages";
import { prepareStoryNativeHandoff, readStoryNativeHandoff, storyNativeTarget, type StoryNativeHandoff } from "./story-native-editor-handoff";
import { removeOrClearConsistencyAsset, restoreOriginalAssetAppearance } from "./story-beat-consistency-and-batch";
import type { PageState } from "../../project/page-state";
import type { PlotrCutCard } from "./story-beat-types";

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
    const selected = new URL(href, "https://test.invalid");
    expect(url.pathname).toBe(selected.pathname);
    expect(url.searchParams.get("episode")).toBe(selected.searchParams.get("episode"));
    expect(url.searchParams.get("workspace")).toBe("draw");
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
  it.each(["version", "role", "id", "remix", "draft", "mode", "room", "storyHandoff"])(
    "%s 인자가 붙은 링크는 인계 데이터를 저장하기 전에 거부한다",
    async (parameter) => {
      const { document, href } = fixture();
      const url = new URL(href, "https://test.invalid");
      url.searchParams.set(parameter, "existing-session");
      await expect(prepareStoryNativeHandoff(document, url.pathname + url.search, new AbortController().signal))
        .rejects.toThrow("현재 편집할 수 있는 프로젝트 원고");
      expect(state.data.size).toBe(0);
    },
  );
  it("대상 원고가 지원하지 않는 작업 공간을 거부한다", () => {
    const { project, href } = fixture();
    const key = `toonspectrum:studio-project-documents:v1:${encodeURIComponent(project.id)}`;
    const metadata = JSON.parse(localStorage.getItem(key)!);
    metadata.documents[0].allowedWorkspaces = ["draw", "comic"];
    metadata.documents[0].defaultWorkspace = "draw";
    localStorage.setItem(key, JSON.stringify(metadata));
    const url = new URL(href, "https://test.invalid");
    url.searchParams.set("workspace", "storyboard");
    expect(() => storyNativeTarget(url.pathname + url.search, project.id)).toThrow("편집할 수 없어요");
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
  it("손그림 콘티가 붙은 컷도 원고로 넘어가고, 제작 메모에는 그림 바이트를 적지 않는다", () => {
    const { document } = fixture();
    const sketch = `data:image/jpeg;base64,${"A".repeat(200_000)}`;
    const cuts = document.cuts.map((cut) => ({ ...cut, contiSketchDataUrl: sketch }));
    const pages = appendStoryNativePages([], { token: "with-sketch", document: { ...document, cuts } } as unknown as StoryNativeHandoff)!;
    expect(pages).toHaveLength(cuts.length);
    for (const [index, page] of pages.entries()) {
      const note = page.elements.find((element) => element.name === "제작 메모 원문");
      if (note?.type !== "text") throw new Error("제작 메모가 없어요.");
      expect(note.text).not.toContain("base64");
      expect(note.text).toContain(JSON.stringify(cuts[index]!.actionSummary));
    }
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
  it.each<{ effect: PlotrCutCard["effectLine"]; lines: number }>([
    { effect: "focus", lines: 36 }, { effect: "speed", lines: 48 }, { effect: "fall", lines: 24 }, { effect: "flash", lines: 36 },
  ])("$effect 효과를 원본에 굽지 않고 컷 내부의 편집 가능한 선과 투명 프레임으로 인계한다", ({ effect, lines }) => {
    const { project, target, document } = fixture();
    const cut = { ...document.cuts[0], generatedImage: source, effectLine: effect, panelBorderEnabled: true, panelBorderWidthPx: 8, sfxText: "쾅!\n두근두근", bubblesApplied: false };
    const handoff: StoryNativeHandoff = { token: "effects", owner: state.owner, projectId: project.id, documentId: target.id, createdAtIso: new Date().toISOString(), document: { ...document, cuts: [cut] } };
    const original = JSON.stringify(handoff);
    const result = appendStoryNativePages([], handoff, 800); const page = result?.[0];
    if (!result || !page) throw new Error("인계 페이지가 없어요.");
    expect(page.elements.find((element) => element.type === "image")).toMatchObject({ src: PNG, hidden: false, noClip: false, frameClipId: "story-effects-1-image-viewport", width: 800, height: 800 });
    expect(page.elements.find((element) => element.id === "story-effects-1-frame")).toMatchObject({ x: 4, y: 4, width: 792, height: 792, bgColor: "transparent", strokeWidth: 8 });
    expect(page.elements.find((element) => element.id === "story-effects-1-image-viewport")).toMatchObject({ type: "frame", x: 0, y: 0, width: 800, height: 800, strokeWidth: 0 });
    const effects = page.elements.filter((element) => element.type === "draw" && element.kind === "line");
    expect(effects).toHaveLength(lines);
    for (const element of effects) {
      if (element.type !== "draw") throw new Error("편집 가능한 효과선이 아니에요.");
      expect(element.groupId).toBe("story-effects-1-effects");
      expect(element.points).toHaveLength(4);
      expect(element.points.every((coordinate) => Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 800)).toBe(true);
      expect(element.strokeWidth).toBe(2.5); expect(element.opacity).toBe(0.45);
    }
    expect(page.elements.filter((element) => element.type === "draw" && element.kind === "rect")).toHaveLength(effect === "flash" ? 1 : 0);
    const sfx = page.elements.find((element) => element.name === "효과음");
    expect(sfx).toMatchObject({ type: "text", text: "쾅!\n두근두근", fontStyle: "bold", noClip: true });
    if (sfx?.type !== "text") throw new Error("효과음 텍스트가 없어요.");
    expect(sfx.hidden).not.toBe(true); expect(page.canvasH).toBeGreaterThan(sfx.y + sfx.fontSize * 1.4 * 2);
    expect(page.elements.filter((element) => element.type === "bubble").every((element) => element.hidden)).toBe(true);
    expect(new Set(page.elements.map((element) => element.id)).size).toBe(page.elements.length);
    expect(JSON.stringify(handoff)).toBe(original);
    expect(appendStoryNativePages(result, handoff)).toBeNull();
    expect(appendStoryNativePages([], handoff, 800)).toEqual(result);
  });
  it("원고의 너비로 배치하고 그 너비를 새 페이지에 적는다", () => {
    const { project, target, document } = fixture();
    const handoff: StoryNativeHandoff = { token: "width", owner: state.owner, projectId: project.id, documentId: target.id, createdAtIso: new Date().toISOString(), document: { ...document, cuts: [{ ...document.cuts[0], generatedImage: source }] } };
    const last = (current: PageState[], width?: number) => {
      const page = appendStoryNativePages(current, handoff, width)?.at(-1);
      return { canvasW: page?.canvasW, image: page?.elements.find((element) => element.type === "image")?.width };
    };
    const existing: PageState = { id: "old", bg: "#ffffff", bgGrad: null, canvasH: 1000, elements: [] };
    expect(last([], 800)).toEqual({ canvasW: 800, image: 800 });
    // 원고 규격에 너비가 없으면 앞 페이지를 따른다. 기본 너비는 적지 않는다.
    expect(last([{ ...existing, canvasW: 1200 }])).toEqual({ canvasW: 1200, image: 1200 });
    expect(last([existing])).toEqual({ canvasW: undefined, image: 720 });
  });
  it("끄거나 비워 둔 테두리·효과선·효과음은 새 원고에 만들지 않는다", () => {
    const { project, target, document } = fixture();
    const cut: PlotrCutCard = { ...document.cuts[0], effectLine: "none", panelBorderEnabled: false, sfxText: "  " };
    const handoff: StoryNativeHandoff = { token: "plain", owner: state.owner, projectId: project.id, documentId: target.id, createdAtIso: new Date().toISOString(), document: { ...document, cuts: [cut] } };
    const page = appendStoryNativePages([], handoff, 800)?.[0];
    if (!page) throw new Error("인계 페이지가 없어요.");
    expect(page.elements.some((element) => element.type === "frame" || element.type === "draw" || element.name === "효과음")).toBe(false);
  });
});
