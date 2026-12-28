import { expect, it, vi } from "vitest";
import { STORY_TOOL_LANGUAGES } from "@toonstudio/contracts/studio-story-tool-input";
import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { planStudioComicDraft } from "./studio-comic-draft-planning";
import { createStudioComicCoverSession, createStudioNextEpisodeSession } from "./studio-comic-derived-session";
import { createStudioToonProductionHandoff } from "./studio-toon-production-board";
import { planStudioScenarioProductionImport } from "../cuttoon-edit/studio-host-ai-assist-helpers";
import { scenarioImageInputFingerprint } from "./studio-scenario-candidate-workflow";
import { DEFAULT_STUDIO_COMIC_CREATION_SETTINGS } from "./studio-comic-creation-settings";
import { createStudioAiComicDirectorApiClient } from "./studio-ai-comic-director-api";
import type { completeAutomaticFreeText } from "../workspace/server-ai-client";

const settings = { ...DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, artStyleId: "ink-watercolor", dialogueLanguage: "ja" as const };
const authored = "Page 2\nPanel 1\nScene: 雨の駅。\nDialogue: 澪: 約束、忘れてない？\nPanel 2\nNarration: まだ待っている。";
const seed = () => createStudioAiComicDirectorSession({ id: "manuscript", storyText: authored, creationSettings: settings, characterDescription: "푸른 코트" });
const execute = () => vi.fn<typeof completeAutomaticFreeText>().mockResolvedValue({ ok: true, data: {
  provider: "gemini", model: "fixture-model", requestId: "fixture-request",
  content: JSON.stringify({ characterDescription: "푸른 코트", scenes: [{ imagePrompt: "역의 시계", dialogue: "澪: 待っていたよ。" }] }),
} });

it("작가가 나눈 컷은 AI 호출 없이 대사·페이지·원문을 보존한다", async () => {
  const complete = execute();
  const plan = await planStudioComicDraft(seed(), new AbortController().signal, complete);
  expect(complete).not.toHaveBeenCalled();
  expect(plan.kind).toBe("authored-script"); expect(plan.provenance).toBeNull();
  expect(plan.scenes[0]).toMatchObject({ dialogue: "澪: 約束、忘れてない？", comicArtStyleId: "ink-watercolor", sourceScript: { page: 2, panel: 1 } });
  expect(plan.scenes[0]?.sourceScript?.text).toContain("Dialogue: 澪: 約束、忘れてない？");
  expect(seed().storyText).toBe(authored);
});

it("작가 원고와 잘못된 입력은 선택적 AI 코덱도 불러오지 않는다", async () => {
  const codec = vi.fn(() => import("../workspace/scenario-scenes"));
  const complete = execute();
  await planStudioComicDraft(seed(), new AbortController().signal, complete, "", undefined, codec);
  await expect(planStudioComicDraft({ ...seed(), storyText: "" }, new AbortController().signal, complete, "", undefined, codec)).rejects.toThrow("입력");
  expect(codec).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});

it("코덱 다운로드 실패를 한 번만 재시도하고 모델은 한 번 호출한다", async () => {
  const codec = vi.fn<() => Promise<typeof import("../workspace/scenario-scenes")>>()
    .mockRejectedValueOnce(new Error("chunk transport failed"))
    .mockImplementationOnce(() => import("../workspace/scenario-scenes"));
  const complete = execute();
  const plan = await planStudioComicDraft({ ...seed(), storyText: "역에서 만난 두 사람" }, new AbortController().signal, complete, "", undefined, codec);
  expect(codec).toHaveBeenCalledTimes(2);
  expect(complete).toHaveBeenCalledTimes(1);
  expect(plan.scenes).toHaveLength(1);
});

it("코덱을 기다리다 취소하면 즉시 끝내고 늦은 모듈 실패로 모델을 호출하지 않는다", async () => {
  const controller = new AbortController();
  const deferred: { reject?: (reason: unknown) => void } = {};
  const codec = vi.fn(() => new Promise<typeof import("../workspace/scenario-scenes")>((_resolve, reject) => { deferred.reject = reject; }));
  const complete = execute();
  const pending = planStudioComicDraft({ ...seed(), storyText: "역에서 만난 두 사람" }, controller.signal, complete, "", undefined, codec);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  deferred.reject?.(new Error("late chunk failure"));
  await Promise.resolve();
  expect(codec).toHaveBeenCalledTimes(1);
  expect(complete).not.toHaveBeenCalled();
});

it("24컷과 긴 원문 대사를 보존하고 다음 프레임과 말풍선이 겹치지 않는다", async () => {
  const script = Array.from({ length: 24 }, (_, index) => `Panel ${index + 1}\nDialogue: 주인공: ${index === 0 ? "긴 대사 ".repeat(300) : "안녕"}`).join("\n");
  const plan = await planStudioComicDraft({ ...seed(), storyText: script }, new AbortController().signal, execute());
  expect(plan.scenes).toHaveLength(24);
  const first = plan.scenes[0]; const second = plan.scenes[1];
  expect(first?.dialogue).toContain("긴 대사 ".repeat(200));
  expect(first?.frame.height).toBeGreaterThan(900);
  for (const bubble of first?.bubbles ?? []) expect(bubble.y + bubble.height).toBeLessThan(second?.frame.y ?? 0);
});

it.each(["Page 1\nPanel 1", "Page 1\nPanel 1\n대사: 안녕\nPanel 1\n대사: 중복", Array.from({ length: 25 }, (_, index) => `Panel ${index + 1}\nScene: 밤`).join("\n")])("잘못된 구조 원고를 AI 재작성으로 우회하지 않는다", async storyText => {
  const complete = execute();
  await expect(planStudioComicDraft({ ...seed(), storyText }, new AbortController().signal, complete)).rejects.toThrow();
  expect(complete).not.toHaveBeenCalled();
});

it("17언어를 실제 모델 프롬프트에 보내며 화풍·허용된 기준·이전 회차만 포함한다", async () => {
  const source = seed();
  const previousEpisodeContext = { sourceSessionId: "previous", sourceRevision: 1, sourceTitle: "지난 회차", recap: "기차를 놓쳤다", endingState: "밤", opening: "다음 날" };
  const entries = [
    { id: "allowed", name: "허용 인물", rightsStatus: "allowed" as const, canSendToExternalProvider: true },
    { id: "blocked", name: "외부로 보내지 않는 비공개 설정", rightsStatus: "blocked" as const, canSendToExternalProvider: false },
  ].map(entry => ({ ...entry, kind: "character" as const, version: "v1", referenceAssetIds: [], constraints: [] }));
  for (const language of STORY_TOOL_LANGUAGES) {
    const complete = execute();
    const plan = await planStudioComicDraft({ ...source, storyText: "기차역에서 보낸 편지", previousEpisodeContext,
      creationSettings: { ...settings, dialogueLanguage: language.id }, visualBible: { ...source.visualBible, entries } }, new AbortController().signal, complete, "낮에는 문을 열지 않는다.");
    const [system, user] = complete.mock.calls[0] ?? [];
    expect(system).toContain(language.nameEn);
    expect(user).toContain("Comic art direction"); expect(user).toContain("기차를 놓쳤다");
    expect(user).toContain("낮에는 문을 열지 않는다"); expect(user).not.toContain(entries[1]?.name);
    expect(plan.provenance).toMatchObject({ provider: "gemini", model: "fixture-model", requestId: "fixture-request" });
  }
});

it("선택한 컷 수를 실제 프롬프트에 넣고 응답 개수까지 검증한다", async () => {
  const source = { ...seed(), storyText: "기차역에서 다시 만난 친구" };
  const complete = execute();
  complete.mockResolvedValueOnce({ ok: true, data: { provider: "gemini", model: "fixture",
    content: JSON.stringify({ scenes: [{ imagePrompt: "밤의 역", dialogue: "하린: 기다렸어." }, { imagePrompt: "편지의 접사", dialogue: "도윤: 답장을 가져왔어." }] }) } });
  const result = await planStudioComicDraft(source, new AbortController().signal, complete, "", 2);
  expect(complete.mock.calls[0]?.[0]).toContain("정확히 2개의 장면");
  expect(result.scenes).toHaveLength(2);
  await expect(planStudioComicDraft(source, new AbortController().signal, complete, "", 2)).rejects.toThrow("2컷 대신 1컷");
  expect(source.scenes).toHaveLength(0);
  expect(source.storyText).toBe("기차역에서 다시 만난 친구");
});

it.each([0, 1, 11, 2.5, Number.NaN])("잘못된 컷 수 %s는 모델을 호출하기 전에 거절한다", async count => {
  const complete = execute();
  await expect(planStudioComicDraft({ ...seed(), storyText: "일반 이야기" }, new AbortController().signal, complete, "", count)).rejects.toThrow("2~10컷");
  expect(complete).not.toHaveBeenCalled();
});

it("산문의 컷 수 선택이 번호를 붙인 작가 원고의 컷 수를 바꾸지 않는다", async () => {
  const complete = execute();
  const result = await planStudioComicDraft(seed(), new AbortController().signal, complete, "", 10);
  expect(result.scenes).toHaveLength(2);
  expect(result.kind).toBe("authored-script");
  expect(complete).not.toHaveBeenCalled();
});

it("취소·과도한 입력·모델 실패·초과 응답을 부분 성공으로 숨기지 않는다", async () => {
  const controller = new AbortController(); controller.abort(); const complete = execute();
  await expect(planStudioComicDraft(seed(), controller.signal, complete)).rejects.toThrow("취소");
  await expect(planStudioComicDraft({ ...seed(), storyText: "가".repeat(12_001) }, new AbortController().signal, complete)).rejects.toThrow("12,000");
  await expect(planStudioComicDraft({ ...seed(), storyText: "가".repeat(11_000), characterDescription: "나".repeat(2_000) }, new AbortController().signal, complete)).rejects.toThrow("합친 AI 입력");
  expect(complete).not.toHaveBeenCalled();
  complete.mockResolvedValueOnce({ ok: false, code: "free_exhausted", error: "무료 경로를 사용할 수 없어요." });
  await expect(planStudioComicDraft({ ...seed(), storyText: "이야기" }, new AbortController().signal, complete)).rejects.toThrow("무료 경로");
  complete.mockResolvedValueOnce({ ok: true, data: { provider: "gemini", model: "fixture", content: JSON.stringify({ scenes: Array.from({ length: 13 }, () => ({ imagePrompt: "밤", dialogue: "" })) }) } });
  await expect(planStudioComicDraft({ ...seed(), storyText: "이야기" }, new AbortController().signal, complete)).rejects.toThrow("12컷");
});

it("설정·원문 출처·화풍은 서버 왕복과 네이티브 재배치 및 파생 세션에 유지된다", async () => {
  const source = seed(); const plan = await planStudioComicDraft(source, new AbortController().signal, execute());
  const session = { ...source, scenes: plan.scenes };
  const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => Response.json({ ...JSON.parse(String(init?.body)), revision: 2 }));
  const remote = await createStudioAiComicDirectorApiClient({ fetchImpl }).createSession(session);
  expect(remote).toMatchObject({ ok: true, data: { creationSettings: settings, scenes: [{ sourceScript: { page: 2, panel: 1 } }, { sourceScript: { page: 2, panel: 2 } }] } });
  const handoff = createStudioToonProductionHandoff({ ...session, comicContext: { deviceSession: { id: session.id, actorId: null, workId: null, remixSourceWorkId: null }, creationSettings: settings } });
  const native = planStudioScenarioProductionImport({ handoff, target: "new-page", elements: [], canvasW: 720, canvasH: 1_280 });
  expect(native.items[0]?.sourceScript).toEqual(plan.scenes[0]?.sourceScript);
  expect(native.items[0]?.dialogue).toBe(plan.scenes[0]?.dialogue);
  expect(native.items[0]?.comicArtStyleId).toBe(settings.artStyleId);
  expect(createStudioNextEpisodeSession(session, { title: "다음", recap: "요약", endingState: "밤", opening: "낮", storyText: "새 원고" }, "next").creationSettings).toEqual(settings);
  expect(createStudioComicCoverSession(session, { title: "표지", subtitle: "", brief: "비 오는 역", bibleEntryIds: [] }, "cover").scenes[0]?.comicArtStyleId).toBe(settings.artStyleId);
});

it("알 수 없는 저장 설정·출처는 복원을 거절하고 화풍 변경은 기존 후보와 구분한다", async () => {
  expect(hydrateStudioAiComicDirectorSession({ ...seed(), creationSettings: { ...settings, dialogueLanguage: "unknown" } })).toBeNull();
  expect(hydrateStudioAiComicDirectorSession({ ...seed(), planningProvenance: { model: "incomplete" } })).toBeNull();
  const scene = (await planStudioComicDraft(seed(), new AbortController().signal, execute())).scenes[0];
  if (!scene) throw new Error("컷 없음");
  expect(scenarioImageInputFingerprint(scene)).not.toBe(scenarioImageInputFingerprint({ ...scene, comicArtStyleId: "webtoon-clean" }));
  const plan = await planStudioComicDraft({ ...seed(), storyText: "새 사건" }, new AbortController().signal, execute());
  expect(hydrateStudioAiComicDirectorSession({ ...seed(), planningProvenance: plan.provenance })?.planningProvenance).toEqual(plan.provenance);
});

it("next-scene 모드는 전체 원고와 스크립트 파서를 우회하고 tail 전용 문맥과 append 기본값을 반환한다", async () => {
  const existing = (await planStudioComicDraft(seed(), new AbortController().signal, execute())).scenes;
  const invalidScriptText = "Page 1\nPanel 1\nPanel 1\n중복이라 full 모드면 실패해야 하는 원고";
  const session = { ...seed(), storyText: invalidScriptText, scenes: existing };
  const complete = execute();
  complete.mockResolvedValueOnce({
    ok: true,
    data: {
      provider: "gemini",
      model: "fixture-next",
      content: JSON.stringify({
        scenes: [
          { beatType: "escalation", summary: "계단에서 발소리", imagePrompt: "어두운 계단", dialogue: "민준: 누구야?" },
          { beatType: "turn", summary: "그림자 정체", imagePrompt: "역광의 문", dialogue: "서연: 잠깐만!" },
        ],
      }),
    },
  });

  const plan = await planStudioComicDraft(
    session,
    new AbortController().signal,
    complete,
    "조직 세계관 규칙",
    2,
    undefined,
    { mode: "next-scene", branchDirection: "계단 위 인물과 마주친다" },
  );

  expect(plan.defaultApplyMode).toBe("append");
  expect(plan.scenes).toHaveLength(2);
  const [system, user] = complete.mock.calls[0] ?? [];
  expect(system).toContain("다음 장면만 정확히 2개");
  expect(user).toContain("<studio-continuation-tail>");
  expect(user).not.toContain(invalidScriptText);
  expect(user).toContain("계단 위 인물과 마주친다");

  const fullSession = { ...session, scenes: Array.from({ length: 24 }, () => existing[0]!) };
  await expect(
    planStudioComicDraft(fullSession, new AbortController().signal, complete, "", 1, undefined, { mode: "next-scene" }),
  ).rejects.toThrow("24컷");
});
