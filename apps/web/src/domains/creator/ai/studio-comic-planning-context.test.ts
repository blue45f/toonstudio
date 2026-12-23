// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { createEmptyStudioCharacterBible } from "../studio-character-bible";
import { runStudioExecuteGenerateScenario } from "../cuttoon-edit/studio-host-async-actions";
import type { StudioComicEditorContext } from "./studio-comic-session-context";
import "../planning/__tests__/planning-device-database";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { writeDirectorDeviceDraft } from "./studio-director-device-draft";
import { compileStudioDerivedBibleContext } from "./studio-comic-derived-session";
import { browserStudioComicWorldStore, emptyStudioComicWorldLocalSnapshot } from "./world/studio-comic-world-store";

const source = createStudioAiComicDirectorSession({ id: "new-episode" });
const bible = { ...source.visualBible, entries: [{ id: "hero", kind: "character" as const, name: "푸른 외투", version: "v1", referenceAssetIds: [], constraints: [], rightsStatus: "allowed" as const, canSendToExternalProvider: true }] };

const context: StudioComicEditorContext = {
  deviceSession: { id: "new-episode", actorId: null, workId: null, remixSourceWorkId: null },
  previousEpisodeContext: { sourceSessionId: "previous", sourceRevision: 3, sourceTitle: "지난 이야기", recap: "문을 열었다", endingState: "밤", opening: "낯선 이름" },
  bibleContext: compileStudioDerivedBibleContext(bible),
};
type Input = Parameters<typeof runStudioExecuteGenerateScenario>[0];
const provenance = { provider: "test", model: "fixture", transport: "server" as const, promptVersion: 1 as const, createdAt: "2026-12-09T00:00:00.000Z" };
function setup(comicContext = context) {
  const requestScenarioScenes = vi.fn<Input["requestScenarioScenes"]>().mockResolvedValue({ ok: true, data: {
    scenes: [{ imagePrompt: "새 인물을 만난다", dialogue: "안녕" }], characterDescription: "푸른 외투", textProvenance: provenance,
  } });
  const setScenarioResult = vi.fn<Input["setScenarioResult"]>();
  const input: Input = {
    collaborationAccessRef: { current: { locked: false } }, scenarioAbortControllerRef: { current: null },
    captureStudioMutationTicket: () => 1, masterEditMode: false, scenarioStoryText: "새 회차에서 목소리를 따라간다", comicContext,
    textConfigured: true, scenarioBusy: false, scenarioCancelRef: { current: false }, beginScenarioRequest: vi.fn(() => new AbortController()),
    finishScenarioRequest: vi.fn(), setScenarioBusy: vi.fn(), setScenarioError: vi.fn(), setScenarioProgress: vi.fn(), setScenarioStageLabel: vi.fn(),
    characterBible: createEmptyStudioCharacterBible(), pendingTextAiProviderContext: () => ({ provider: "test", model: "fixture", transport: "server" }),
    beginTrackedStudioAiOperation: () => "operation", settleTrackedTextAiOperation: vi.fn(), scenarioSceneCountHint: undefined, activePageId: "page",
    requestScenarioScenes, canApplyStudioMutation: () => true, scenarioApplyTarget: "new-page", elements: [], canvasW: 720, canvasH: 1_200,
    setScenarioResult, messages: { generating: "생성 중", empty: "장면 없음" },
  };
  return { input, requestScenarioScenes, setScenarioResult };
}
beforeEach(async () => {
  history.replaceState({}, "", "/studio/canvas"); useApp.setState({ userId: null, authGeneration: 0, sessionToken: null });
  await writeDirectorDeviceDraft(source.id, null, JSON.stringify({ ...source, visualBible: bible }), null);
});
afterEach(() => vi.restoreAllMocks());

it("이전 회차는 참고 인자로 보내고 새 원고만 장면으로 구성하며 세션 포인터를 유지한다", async () => {
  const { input, requestScenarioScenes, setScenarioResult } = setup();
  await runStudioExecuteGenerateScenario(input);
  const call = requestScenarioScenes.mock.calls[0];
  expect(call?.[0]).toBe(input.scenarioStoryText);
  expect(call?.[1]).toContain("새 회차의 컷으로 다시 그리지 않는다");
  expect(call?.[1]).toContain("문을 열었다"); expect(call?.[1]).toContain("푸른 외투");
  const update = setScenarioResult.mock.calls[0]?.[0];
  expect(typeof update).toBe("function");
  if (typeof update !== "function") throw new Error("구성 결과 업데이트 누락");
  const result = update(null);
  expect(result?.comicContext).toEqual(context);
  expect(result?.items[0]?.dialogue).toBe("안녕");
});

it("표지를 본편 장면으로 다시 구성하거나 다른 작품에서 이전 문맥을 전송하지 않는다", async () => {
  const cover = setup({ ...context, cover: { sourceSessionId: "body", sourceRevision: 2 } });
  await runStudioExecuteGenerateScenario(cover.input);
  expect(cover.requestScenarioScenes).not.toHaveBeenCalled();
  const other = setup(); history.replaceState({}, "", "/studio/work/other/canvas");
  await runStudioExecuteGenerateScenario(other.input);
  expect(other.requestScenarioScenes).not.toHaveBeenCalled();
  expect(other.input.setScenarioError).toHaveBeenCalledWith(expect.stringContaining("작품"));
});

it("네이티브 편집기에서도 구조 원고는 원문 그대로 가져오고 모델이나 AI 이력을 만들지 않는다", async () => {
  const { input, requestScenarioScenes, setScenarioResult } = setup();
  await runStudioExecuteGenerateScenario({ ...input, textConfigured: false, scenarioStoryText: "Page 3\nPanel 2\nDialogue: 민수: 원문을 지켜!" });
  expect(requestScenarioScenes).not.toHaveBeenCalled();
  expect(input.settleTrackedTextAiOperation).not.toHaveBeenCalled();
  expect(setScenarioResult.mock.calls[0]?.[0]).toMatchObject({ textAiProvenance: null, items: [{ dialogue: "민수: 원문을 지켜!", sourceScript: { page: 3, panel: 2 } }] });
});

it("네이티브의 잘못된 구조 원고는 일부 컷을 버리거나 AI로 다시 쓰지 않는다", async () => {
  const { input, requestScenarioScenes, setScenarioResult } = setup();
  await runStudioExecuteGenerateScenario({ ...input, textConfigured: false, scenarioStoryText: "Page 1\nPanel 1" });
  expect(requestScenarioScenes).not.toHaveBeenCalled(); expect(setScenarioResult).not.toHaveBeenCalled();
  expect(input.setScenarioError).toHaveBeenCalledWith(expect.stringContaining("내용이 없는 컷"));
});

it("캔버스에서 바로 연 디렉터도 텍스트 AI 없이 원고의 컷 순서와 대사를 유지한다", async () => {
  const { input, requestScenarioScenes, setScenarioResult } = setup();
  await runStudioExecuteGenerateScenario({ ...input, comicContext: undefined, textConfigured: false,
    scenarioStoryText: "2페이지\n3컷\n대사: 서하: 기다려.\n5컷\n대사: 유진: 알겠어." });
  expect(input.beginScenarioRequest).not.toHaveBeenCalled();
  expect(requestScenarioScenes).not.toHaveBeenCalled();
  expect(setScenarioResult.mock.calls[0]?.[0]).toMatchObject({ textAiProvenance: null, items: [
    { dialogue: "서하: 기다려.", sourceScript: { page: 2, panel: 3 } },
    { dialogue: "유진: 알겠어.", sourceScript: { page: 2, panel: 5 } },
  ] });
});

it("텍스트 AI 연결이 없으면 일반 이야기로 요청을 시작하지 않는다", async () => {
  const { input, requestScenarioScenes, setScenarioResult } = setup();
  await runStudioExecuteGenerateScenario({ ...input, textConfigured: false });
  expect(input.beginScenarioRequest).not.toHaveBeenCalled();
  expect(requestScenarioScenes).not.toHaveBeenCalled();
  expect(setScenarioResult).not.toHaveBeenCalled();
});

it("장소 미지정 원고에는 작품에서 명시적으로 선택한 최신 규칙만 보낸다", async () => {
  await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot(null), document: {
    version: 1, places: [], rules: [
      { id: "two-moons", text: "이 세계에는 달이 둘이고 밤에는 문이 열린다.", active: true },
      { id: "unselected", text: "선택하지 않은 다른 작품의 규칙", active: true },
    ],
  } }, 0, () => true);
  const worldSelection = { version: 1 as const, ownerId: null, places: [], ruleIds: ["two-moons"] };
  await writeDirectorDeviceDraft(source.id, JSON.stringify({ ...source, visualBible: bible }),
    JSON.stringify({ ...source, visualBible: bible, worldSelection }), null);
  const { input, requestScenarioScenes } = setup({ ...context, worldSelection });
  await runStudioExecuteGenerateScenario(input);
  expect(requestScenarioScenes).toHaveBeenCalledOnce();
  expect(requestScenarioScenes.mock.calls[0]?.[1]).toContain("이 세계에는 달이 둘이고 밤에는 문이 열린다.");
  expect(requestScenarioScenes.mock.calls[0]?.[1]).not.toContain("선택하지 않은 다른 작품의 규칙");
});

it.each([undefined, { version: 1 as const, ownerId: null, places: [], ruleIds: [] }])(
  "작품 선택이 없거나 비어 있으면 계정·기기의 전체 규칙을 자동으로 보내지 않는다 (%j)", async worldSelection => {
    await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot(null), document: {
      version: 1, places: [], rules: [{ id: "two-moons", text: "이 세계에는 달이 둘이고 밤에는 문이 열린다.", active: true }],
    } }, 0, () => true);
    await writeDirectorDeviceDraft(source.id, JSON.stringify({ ...source, visualBible: bible }),
      JSON.stringify({ ...source, visualBible: bible, worldSelection }), null);
    const { input, requestScenarioScenes } = setup({ ...context, worldSelection });
    await runStudioExecuteGenerateScenario(input);
    expect(requestScenarioScenes).toHaveBeenCalledOnce();
    expect(requestScenarioScenes.mock.calls[0]?.[1]).not.toContain("이 세계에는 달이 둘이고 밤에는 문이 열린다.");
  },
);

it("같은 계정으로 다시 로그인하면 기다리던 텍스트 요청을 취소하고 늦은 결과를 적용하지 않는다", async () => {
  useApp.setState({ userId: "writer", authGeneration: 1, sessionToken: "old-session" });
  const { input, requestScenarioScenes, setScenarioResult } = setup();
  let resolve: (value: Awaited<ReturnType<Input["requestScenarioScenes"]>>) => void = () => {};
  requestScenarioScenes.mockImplementation(() => new Promise(yes => { resolve = yes; }));
  const pending = runStudioExecuteGenerateScenario({ ...input, comicContext: undefined });
  await vi.waitFor(() => expect(requestScenarioScenes).toHaveBeenCalledOnce());
  useApp.setState({ userId: "writer", authGeneration: 2, sessionToken: "new-session" });
  expect(requestScenarioScenes.mock.calls[0]?.[2].aborted).toBe(true);
  resolve({ ok: true, data: { scenes: [{ imagePrompt: "늦은 장면", dialogue: "오래된 대사" }], characterDescription: "", textProvenance: provenance } });
  await pending;
  expect(setScenarioResult).not.toHaveBeenCalled();
  expect(input.settleTrackedTextAiOperation).not.toHaveBeenCalled();
});
