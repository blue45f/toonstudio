import { beforeEach, describe, expect, it, vi } from "vitest";

import { layoutScenarioPanels } from "../studio-scenario-layout";
import { completeAutomaticFreeText } from "../studio-server-ai-client";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { updateStudioComicCreationPreferences } from "./studio-comic-creation-context";
import {
  persistStudioComicDraft, persistStudioComicDraftBible, persistStudioComicDraftSceneChange,
  prepareStudioComicDraftPlan, requireStudioComicDraftCurrent, studioComicDraftPlanPatch,
} from "./studio-comic-draft-workbench";
import { StudioDirectorDraftSync } from "./studio-director-draft-sync";
import { createStudioWorldPlaceSnapshot, putStudioWorldPlace } from "./studio-world-places";
import { applyStudioWorldPlaceToScene } from "./studio-world-places-prompt";

import type { ScenarioPreviewItem } from "../studio-scenario-layout";
import type { StudioComicDraftGuard } from "./studio-comic-draft-workbench";
import type { DirectorDraftPatch } from "./studio-director-draft-sync";

vi.mock("../studio-server-ai-client", () => ({ completeAutomaticFreeText: vi.fn() }));
const complete = vi.mocked(completeAutomaticFreeText);
beforeEach(() => complete.mockReset());

function sampleScene(): ScenarioPreviewItem {
  const scene = layoutScenarioPanels([], 800, 1_200, [{ imagePrompt: "지켜둘 배경", dialogue: "다온: 기존 대사" }]).panels[0];
  if (!scene) throw Error("fixture scene missing");
  return { ...scene, imageDataUrl: "data:image/png;base64,aGVsbG8=", imageCandidates: [{ id: "approved-art", imageDataUrl: "data:image/png;base64,aGVsbG8=", inputFingerprint: "before", createdAt: "2026-12-01T00:00:00.000Z" }], approvedImageCandidateId: "approved-art" };
}

function currentGuard(draft: StudioDirectorDraftSync): StudioComicDraftGuard {
  return { issued: draft.current, actorId: "writer", currentActorId: () => "writer", isCurrent: () => true };
}

describe("영구 대본의 컷 구성", () => {
  it("번호 원고는 AI를 호출하지 않고 페이지·컷과 대사를 그대로 배치한다", async () => {
    const session = createStudioAiComicDirectorSession({ id: "original", storyText: "Page 2\nPanel 3\n배경: 별빛역 시계\n다온: 이 말은, 그대로!\nPanel 4\n유리: @다온, 기다려." });
    const context = { visualBible: session.visualBible };
    const prepared = await prepareStudioComicDraftPlan(session, 10, context, new AbortController().signal);
    expect(complete).not.toHaveBeenCalled();
    expect(prepared).toMatchObject({ source: "script", pageCount: 1 });
    const patch = studioComicDraftPlanPatch(session, prepared, context);
    expect(patch.scenes?.map(scene => scene.dialogue)).toEqual(["다온: 이 말은, 그대로!", "유리: @다온, 기다려."]);
    expect(patch.scenes?.map(scene => scene.sourceScript)).toEqual([{ page: 2, panel: 3 }, { page: 2, panel: 4 }]);
    expect(patch.scenes?.[0]?.bubbles.length).toBeGreaterThan(0);
  });

  it("번호가 중복된 원고를 조용히 AI 재작성으로 바꾸지 않는다", async () => {
    const session = createStudioAiComicDirectorSession({ id: "invalid", storyText: "Page 1\nPanel 1\n가: 먼저\nPanel 1\n나: 나중" });
    await expect(prepareStudioComicDraftPlan(session, undefined, { visualBible: session.visualBible }, new AbortController().signal)).rejects.toMatchObject({ code: "invalid" });
    expect(complete).not.toHaveBeenCalled();
  });

  it("산문은 실제 공용 AI 경로에 제작 기준을 전달하고 결과만 native 컷으로 바꾼다", async () => {
    const session = createStudioAiComicDirectorSession({ id: "prose", storyText: "다온이 별빛역에서 마지막 기차를 기다린다.", characterDescription: "다온은 노란 코트를 입는다." });
    const bible = putStudioWorldPlace(session.visualBible, { id: "station", name: "별빛역", aliases: [], description: "청록 기둥과 시계", contextRules: [] });
    complete.mockResolvedValue({ ok: true, data: { provider: "user", model: "configured-model", content: JSON.stringify({ characterDescription: "새 설명", scenes: [{ summary: "기차를 기다리는 다온", imagePrompt: "별빛역 플랫폼", dialogue: "다온: 곧 오겠지?" }] }) } });
    const context = { visualBible: bible };
    const prepared = await prepareStudioComicDraftPlan(session, 3, context, new AbortController().signal);
    expect(complete).toHaveBeenCalledOnce();
    expect(complete.mock.calls[0]?.[1]).toContain("별빛역");
    expect(complete.mock.calls[0]?.[1]).toContain("다온은 노란 코트를 입는다");
    expect(prepared.source).toBe("ai");
    const patch = studioComicDraftPlanPatch(session, prepared, context);
    expect(patch.scenes?.[0]?.worldPlaceSnapshot?.placeId).toBe("station");
    expect(patch.characterDescription).toBeUndefined();
  });

  it("공급자 실패나 잘못된 응답을 가짜 컷으로 대체하지 않는다", async () => {
    const session = createStudioAiComicDirectorSession({ id: "failed", storyText: "새로운 사건" });
    const context = { visualBible: session.visualBible };
    complete.mockResolvedValueOnce({ ok: false, code: "login_required", error: "연결을 확인해 주세요." });
    await expect(prepareStudioComicDraftPlan(session, undefined, context, new AbortController().signal)).rejects.toMatchObject({ code: "provider", message: "연결을 확인해 주세요." });
    complete.mockResolvedValueOnce({ ok: true, data: { provider: "user", model: "configured-model", content: "쓸 수 없는 응답" } });
    await expect(prepareStudioComicDraftPlan(session, undefined, context, new AbortController().signal)).rejects.toMatchObject({ code: "invalid" });
    expect(session.scenes).toEqual([]);
  });

  it("새 계획을 기존 그림·후보 뒤에 이어 붙이고 최신 제목은 건드리지 않는다", () => {
    const previous = sampleScene();
    const current = createStudioAiComicDirectorSession({ id: "append", title: "응답 중 바꾼 제목", scenes: [previous] });
    const patch = studioComicDraftPlanPatch(current, { source: "ai", pageCount: 0, plan: { characterDescription: "", scenes: [{ imagePrompt: "새 배경", dialogue: "새 인물: 등장" }] } }, { visualBible: current.visualBible });
    expect(patch).not.toHaveProperty("title");
    expect(patch).not.toHaveProperty("storyText");
    expect(patch.scenes).toHaveLength(2);
    expect(patch.scenes?.[0]).toBe(previous);
    expect(patch.scenes?.[1]?.frame.y).toBeGreaterThan(previous.frame.y + previous.frame.height);
  });
});

describe("초안 세대·저장 방어", () => {
  it("원래 값으로 되돌린 세계 규칙은 충돌이나 새 revision 없이 저장 완료로 처리한다", async () => {
    const draft = new StudioDirectorDraftSync(createStudioAiComicDirectorSession({ id: "unchanged-world" }), null, async () => undefined);
    const patch = vi.fn();
    await expect(persistStudioComicDraftBible(draft, currentGuard(draft), draft.current.visualBible, draft.current.visualBible.revision, patch)).resolves.toBeUndefined();
    expect(patch).not.toHaveBeenCalled();
    await expect(persistStudioComicDraftBible(draft, currentGuard(draft), draft.current.visualBible, draft.current.visualBible.revision - 1, patch)).rejects.toMatchObject({ code: "conflict" });
  });

  it("제목 수정은 허용하고 원고·계정·작품·취소가 바뀌면 늦은 응답을 거절한다", () => {
    const seed = createStudioAiComicDirectorSession({ id: "guard", storyText: "첫 문장" });
    const draft = new StudioDirectorDraftSync(seed, null, async () => undefined);
    const guard = currentGuard(draft);
    draft.edit({ title: "새 제목" });
    expect(requireStudioComicDraftCurrent(draft, guard, true).title).toBe("새 제목");
    expect(() => requireStudioComicDraftCurrent(draft, { ...guard, currentActorId: () => "another" }, true)).toThrow();
    expect(() => requireStudioComicDraftCurrent(draft, { ...guard, isCurrent: () => false }, true)).toThrow();
    const cancelled = new AbortController(); cancelled.abort();
    expect(() => requireStudioComicDraftCurrent(draft, { ...guard, signal: cancelled.signal }, true)).toThrow();
    draft.edit({ storyText: "현재 쓰는 문장" });
    expect(() => requireStudioComicDraftCurrent(draft, guard, true)).toThrow();
    draft.edit({ storyText: seed.storyText, workId: "other-work" });
    expect(() => requireStudioComicDraftCurrent(draft, guard)).toThrow();
  });

  it("바이블 revision 충돌은 최신 내용을 덮어쓰지 않고 저장 실패는 수정 내용을 보존한다", async () => {
    const seed = createStudioAiComicDirectorSession({ id: "bible" });
    const draft = new StudioDirectorDraftSync(seed, null, async () => { throw Error("quota"); });
    const next = updateStudioComicCreationPreferences(seed.visualBible, { styleId: null, dialogueLanguage: "ko" });
    const patch = vi.fn((value: DirectorDraftPatch) => draft.edit(value));
    await expect(persistStudioComicDraftBible(draft, currentGuard(draft), next, seed.visualBible.revision - 1, patch)).rejects.toMatchObject({ code: "conflict" });
    expect(patch).not.toHaveBeenCalled();
    await expect(persistStudioComicDraftBible(draft, currentGuard(draft), next, seed.visualBible.revision, patch)).rejects.toMatchObject({ code: "storage" });
    expect(draft.current.visualBible).toBe(next);
    expect(draft.storageFailed).toBe(true);
  });

  it("바이블 저장 완료까지 기다리고 그동안 바꾼 제목을 보존한다", async () => {
    let finish: (() => void) | undefined;
    const written: string[] = [];
    const draft = new StudioDirectorDraftSync(createStudioAiComicDirectorSession({ id: "durable" }), null, async (_previous, raw) => {
      written.push(raw);
      if (written.length === 1) await new Promise<void>(resolve => { finish = resolve; });
    });
    const next = updateStudioComicCreationPreferences(draft.current.visualBible, { styleId: null, dialogueLanguage: "ko" });
    const done = vi.fn();
    const pending = persistStudioComicDraftBible(draft, currentGuard(draft), next, draft.current.visualBible.revision, patch => draft.edit(patch)).then(done);
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    expect(done).not.toHaveBeenCalled();
    draft.edit({ title: "저장 중 바꾼 제목" });
    finish?.();
    await pending;
    expect(done).toHaveBeenCalledOnce();
    expect(draft.current.title).toBe("저장 중 바꾼 제목");
    expect(JSON.parse(written.at(-1) ?? "{}")).toMatchObject({ title: "저장 중 바꾼 제목", visualBible: { revision: next.revision } });
  });

  it("컷 장소 저장은 후보·대사 보존과 revision 검사를 유지하고 실패 재시도는 AI를 호출하지 않는다", async () => {
    let canWrite = false;
    const scene = sampleScene();
    const seed = createStudioAiComicDirectorSession({ id: "scene-place", scenes: [scene] });
    const bible = putStudioWorldPlace(seed.visualBible, { id: "station", name: "별빛역", aliases: [], description: "청록 기둥", contextRules: [] });
    const draft = new StudioDirectorDraftSync({ ...seed, visualBible: bible }, null, async () => { if (!canWrite) throw Error("quota"); });
    const snapshot = createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "station" });
    const changed = applyStudioWorldPlaceToScene(scene, snapshot, bible);
    await expect(persistStudioComicDraftSceneChange(draft, currentGuard(draft), 0, scene, changed, patch => draft.edit(patch))).rejects.toMatchObject({ code: "storage" });
    expect(draft.current.scenes[0]?.imageCandidates).toBe(scene.imageCandidates);
    expect(draft.current.scenes[0]?.dialogue).toBe(scene.dialogue);
    expect(draft.current.scenes[0]?.worldPlaceSnapshot?.placeId).toBe("station");
    await expect(persistStudioComicDraftSceneChange(draft, currentGuard(draft), 0, scene, changed, patch => draft.edit(patch))).rejects.toMatchObject({ code: "conflict" });
    canWrite = true;
    await persistStudioComicDraft(draft, currentGuard(draft), true);
    expect(draft.storageFailed).toBe(false);
    expect(complete).not.toHaveBeenCalled();
  });
});
