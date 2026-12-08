import { expect, it, vi } from "vitest";

import { runStudioExecuteGenerateScenario } from "../studio-cuttoon-edit/studio-host-wave6-async-actions";
import { createEmptyStudioCharacterBible } from "../studio-character-bible";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import type { SetStateAction } from "react";
import type { StudioScenarioImageGenerationSnapshot } from "./studio-scenario-image-generation";

function argumentsFor(storyText: string) {
  const controller = new AbortController();
  return {
    collaborationAccessRef: { current: { locked: false } }, scenarioAbortControllerRef: { current: null },
    captureStudioMutationTicket: () => "ticket", masterEditMode: false, scenarioStoryText: storyText,
    scenarioBusy: false, scenarioCancelRef: { current: false }, beginScenarioRequest: () => controller,
    finishScenarioRequest: vi.fn(), setScenarioBusy: vi.fn(), setScenarioError: vi.fn(),
    setScenarioProgress: vi.fn(), setScenarioStageLabel: vi.fn(), characterBible: createEmptyStudioCharacterBible(),
    pendingTextAiProviderContext: () => ({ provider: "server-free" as const, model: "default", transport: "server" as const }),
    beginTrackedStudioAiOperation: vi.fn(() => "test-operation"), settleTrackedTextAiOperation: vi.fn(),
    scenarioSceneCountHint: 2, activePageId: "page", requestScenarioScenes: vi.fn(),
    canApplyStudioMutation: vi.fn(() => true), scenarioApplyTarget: "new-page" as const,
    elements: [], canvasH: 1080, setScenarioResult: vi.fn<(value: SetStateAction<StudioScenarioImageGenerationSnapshot | null>) => void>(), messages: { generating: "구성 중", empty: "빈 결과" },
    creationContext: { visualBible: createStudioAiComicDirectorSession({ id: "plan" }).visualBible, preserveStructuredScript: true },
  };
}

function appliedResult(args: ReturnType<typeof argumentsFor>, previous: StudioScenarioImageGenerationSnapshot | null = null) {
  const update = args.setScenarioResult.mock.calls.at(-1)?.[0];
  if (update === undefined) throw Error("생성 결과가 없습니다.");
  return typeof update === "function" ? update(previous) : update;
}

it("번호 원고는 AI 호출과 생성 출처 기록 없이 원문·순서·페이지 번호를 가져온다", async () => {
  const args = argumentsFor("Page 2\nPanel 3\n배경: 작은 서점\n하루:  그대로 가져와!\nPanel 4\n행동: 책을 펼친다.\n하루: 다음 컷이야.");
  await runStudioExecuteGenerateScenario(args);
  expect(args.requestScenarioScenes).not.toHaveBeenCalled();
  expect(args.beginTrackedStudioAiOperation).not.toHaveBeenCalled();
  expect(appliedResult(args)).toMatchObject({ textAiProvenance: null, items: [
    expect.objectContaining({ dialogue: "하루:  그대로 가져와!", sourceScript: { page: 2, panel: 3 } }),
    expect.objectContaining({ dialogue: "하루: 다음 컷이야.", sourceScript: { page: 2, panel: 4 } }),
  ] });
});

it("원고를 다시 구성해도 인계받은 기기 세션은 유지하고 늦게 달라진 작품에는 적용하지 않는다", async () => {
  const args = argumentsFor("Page 1\nPanel 1\n배경: 작은 서점\n하루: 새 컷이야.");
  const previous: StudioScenarioImageGenerationSnapshot = { items: [], nextCanvasH: 1080, characterDescription: "하루", textAiProvenance: null, deviceSession: { id: "compose-origin", actorId: null } };
  await runStudioExecuteGenerateScenario(args);
  expect(appliedResult(args, previous)).toMatchObject({ deviceSession: previous.deviceSession, items: [expect.objectContaining({ dialogue: "하루: 새 컷이야." })] });
  args.canApplyStudioMutation.mockReturnValue(false);
  expect(appliedResult(args, previous)).toBe(previous);
});

it("잘못된 번호 원고는 AI fallback이나 기존 미리보기 덮어쓰기 없이 오류를 남긴다", async () => {
  const args = argumentsFor("Page 1\nPanel 1\n배경: 서점\nPanel 1\n배경: 거리");
  await runStudioExecuteGenerateScenario(args);
  expect(args.setScenarioError).toHaveBeenCalledWith(expect.stringContaining("겹치면"));
  expect(args.requestScenarioScenes).not.toHaveBeenCalled();
  expect(args.setScenarioResult).not.toHaveBeenCalled();
});

it("산문은 실제 요청 adapter를 사용하고 응답 중 작품이 바뀌면 적용하지 않는다", async () => {
  const args = argumentsFor("하루가 서점에서 신비로운 책을 발견한다.");
  args.requestScenarioScenes.mockResolvedValue({ ok: true, data: { scenes: [{ summary: "발견", imagePrompt: "책을 발견하는 인물", dialogue: "찾았다!", beatType: "setup" }], characterDescription: "하루", textProvenance: null } });
  args.canApplyStudioMutation.mockReturnValue(false);
  await runStudioExecuteGenerateScenario(args);
  expect(args.requestScenarioScenes).toHaveBeenCalledWith(args.scenarioStoryText, expect.stringContaining("제작 기준"), expect.any(AbortSignal), "test-operation");
  expect(args.setScenarioResult).not.toHaveBeenCalled();
  expect(args.finishScenarioRequest).toHaveBeenCalled();
  expect(args.setScenarioBusy).toHaveBeenLastCalledWith(false);
});
