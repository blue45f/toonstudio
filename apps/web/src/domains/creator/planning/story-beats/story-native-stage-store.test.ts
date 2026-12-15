// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { applyStoryNativeStageCapture } from "./story-native-stage-document";
import { captureStoryNativeStage, verifyStoryNativeStageRasters } from "./story-native-stage-capture";
import { appendPreparedStoryNativeStagePages, prepareStoryNativeStagePages } from "./story-native-stage-handoff";
import { storyNativeStageReferenceOfCut } from "./story-native-stage-reference";
import { readStoryNativeStage, saveStoryNativeStage, StoryNativeStageMissingError } from "./story-native-stage-store";
import { storyNativeStageTestInput, storyNativeStageTestPng, storyNativeStageTestSnapshot } from "./story-native-stage-test-fixture";
import type { StoryNativeHandoff } from "./story-native-editor-handoff";
import type { PageState } from "../../project/page-state";

vi.mock("@/shared/lib/i18n", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n")>();
  const { default: ko } = await import("../../../../../public/i18n/app/storyNativeStage/ko.json");
  return { ...actual, translateNow: (...args: Parameters<typeof actual.translateNow>) => {
    const value: unknown = Reflect.get(ko, args[0]);
    return typeof value === "string" ? value : actual.translateNow(...args);
  } };
});

const state = vi.hoisted(() => ({ data: new Map<string, string>(), writes: 0, calls: 0, writable: true, rejectWrite: false, corruptRead: false, changeAccessOnWrite: false }));
vi.mock("../studio-planning-document-store", () => ({
  withPlanningDocument: async (namespace: string, key: string, update: (store: {
    get: (name: string) => Promise<string | null>;
    set: (name: string, raw: string) => Promise<void>;
  }, raw: string | null) => unknown, options?: { importLegacy?: boolean }) => {
    expect(namespace).toBe("studio-plotr-workbenches"); expect(options?.importLegacy).toBe(false); state.calls += 1;
    return update({ get: async (name) => state.corruptRead ? "corrupt" : state.data.get(name) ?? null,
      set: async (name, raw) => { state.writes += 1; if (state.rejectWrite) throw new Error("disk full"); state.data.set(name, raw); if (state.changeAccessOnWrite) state.writable = false; } }, state.data.get(key) ?? null);
  },
}));

beforeEach(() => {
  state.data.clear(); state.writes = 0; state.calls = 0; state.writable = true; state.rejectWrite = false; state.corruptRead = false; state.changeAccessOnWrite = false;
  vi.stubGlobal("Image", class { src = ""; naturalWidth = 4; naturalHeight = 3; decode = async () => undefined; });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const access = () => ({ signal: new AbortController().signal, current: () => state.writable });

function handoffFixture() {
  const document = createPlotrDocumentFromTemplate("test-project", "rofan"), cut = document.cuts[0];
  if (!cut) throw new Error("실제 템플릿의 첫 컷이 없음");
  const snapshot = captureStoryNativeStage({ ...storyNativeStageTestInput(), scope: { owner: "test-owner", projectId: document.projectId, cutId: cut.id } });
  const changed = applyStoryNativeStageCapture({ ...document, cuts: [cut] }, snapshot);
  const handoff: StoryNativeHandoff = { token: "2a2b3c4d-2222-4222-8222-222222222222", owner: "test-owner", projectId: document.projectId,
    documentId: "native-document", document: changed, createdAtIso: "2026-12-10T00:00:00.000Z" };
  return { snapshot, handoff };
}

describe("3D 원본의 저장·인계·원고 영수증 복구", () => {
  it("읽기 검증한 원본을 같은 scope에서만 다시 열고 캡처 ID는 덮어쓰지 않는다", async () => {
    const snapshot = storyNativeStageTestSnapshot();
    await saveStoryNativeStage(snapshot, access());
    expect(await readStoryNativeStage(snapshot.record.scope, snapshot.reference, access())).toEqual(snapshot);
    await expect(readStoryNativeStage({ ...snapshot.record.scope, owner: "other" }, snapshot.reference, access())).rejects.toBeInstanceOf(StoryNativeStageMissingError);
    const input = storyNativeStageTestInput();
    const another = captureStoryNativeStage({ ...input, result: { ...input.result, compositePngDataUrl: storyNativeStageTestPng(7) } });
    await expect(saveStoryNativeStage(another, access())).rejects.toThrow(/덮어쓰지/u);
    expect(state.writes).toBe(1);
  });

  it("쓰기 실패·불일치 읽기·저장 중 권한 전환에서는 완료를 반환하지 않는다", async () => {
    const snapshot = storyNativeStageTestSnapshot();
    state.rejectWrite = true;
    await expect(saveStoryNativeStage(snapshot, access())).rejects.toThrow("disk full");
    state.rejectWrite = false; state.corruptRead = true;
    await expect(saveStoryNativeStage(snapshot, access())).rejects.toThrow(/읽기로/u);
    state.data.clear(); state.corruptRead = false; state.changeAccessOnWrite = true;
    await expect(saveStoryNativeStage(snapshot, access())).rejects.toThrow(/권한/u);
  });

  it("시작 전 취소는 DB를 열지 않고, 디코더 대기 중 취소는 즉시 이미지를 비운다", async () => {
    const snapshot = storyNativeStageTestSnapshot(), controller = new AbortController(); controller.abort();
    await expect(saveStoryNativeStage(snapshot, { ...access(), signal: controller.signal })).rejects.toThrow();
    expect(state.calls).toBe(0);
    const images: { src: string }[] = [];
    vi.stubGlobal("Image", class { src = ""; constructor() { images.push(this); } decode = () => new Promise<void>(() => undefined); });
    const pendingController = new AbortController();
    const pending = verifyStoryNativeStageRasters(snapshot.record, pendingController.signal);
    pendingController.abort(); await expect(pending).rejects.toThrow();
    expect(images.map(({ src }) => src)).toEqual([""]);
  });

  it("응답하지 않는 PNG 디코더에는 시간 제한을 적용한다", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Image", class { src = ""; decode = () => new Promise<void>(() => undefined); });
    const pending = verifyStoryNativeStageRasters(storyNativeStageTestSnapshot().record, new AbortController().signal);
    const assertion = expect(pending).rejects.toThrow(/시간/u);
    await vi.advanceTimersByTimeAsync(20_000); await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("실제 native plan의 원본·SharedStage·영수증으로 없는 기기 기록을 복구한다", async () => {
    const { snapshot, handoff } = handoffFixture();
    expect(storyNativeStageReferenceOfCut(handoff.document.cuts[0])).toEqual(snapshot.reference);
    await saveStoryNativeStage(snapshot, access());
    const prepared = await prepareStoryNativeStagePages(handoff, access());
    const existing: PageState = { id: "existing", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 900 };
    const pages = appendPreparedStoryNativeStagePages([existing], handoff, prepared, 800);
    if (!pages) throw new Error("페이지 계획 실패");
    expect(pages[0]).toBe(existing);
    expect(appendPreparedStoryNativeStagePages(pages, handoff, prepared, 800)).toBeNull();
    state.data.clear();
    const recovered = await prepareStoryNativeStagePages(handoff, access(), pages);
    expect(recovered.captures.get(snapshot.record.scope.cutId)).toEqual(snapshot);
    expect(await readStoryNativeStage(snapshot.record.scope, snapshot.reference, access())).toEqual(snapshot);
    for (const key of state.data.keys()) state.data.set(key, "corrupted record");
    const writes = state.writes;
    await expect(prepareStoryNativeStagePages(handoff, access(), pages)).rejects.toThrow();
    expect(state.writes).toBe(writes);
  });

  it("다른 이미지 생성·컷 복제는 옛 3D 영수증을 현재 이미지로 사용하지 않는다", () => {
    const { snapshot, handoff } = handoffFixture(), cut = handoff.document.cuts[0];
    if (!cut || !cut.generatedImage) throw new Error("컷 fixture 누락");
    expect(cut.generatedImage).toMatchObject({ origin: "rendered", model: "studio-native-stage" });
    expect(storyNativeStageReferenceOfCut({ ...cut, id: "copy" })).toBeUndefined();
    expect(storyNativeStageReferenceOfCut({ ...cut, generatedImage: { ...cut.generatedImage, inputFingerprint: "new-generation" } })).toBeUndefined();
    expect(storyNativeStageReferenceOfCut(cut)).toEqual(snapshot.reference);
  });

  it("준비 뒤 바뀐 문서는 원고의 단일 명령에 들어가지 못한다", async () => {
    const { snapshot, handoff } = handoffFixture();
    await saveStoryNativeStage(snapshot, access());
    const prepared = await prepareStoryNativeStagePages(handoff, access());
    const changed = { ...handoff, document: { ...handoff.document, rawScript: "다른 원본" } };
    expect(() => appendPreparedStoryNativeStagePages([], changed, prepared, 800)).toThrow(/현재 콘티/u);
  });
});
