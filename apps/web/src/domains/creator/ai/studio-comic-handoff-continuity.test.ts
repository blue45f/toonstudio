// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import "../planning/__tests__/planning-device-database";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { createStudioComicCoverSession, createStudioNextEpisodeSession, compileStudioDerivedBibleContext } from "./studio-comic-derived-session";
import { prepareDirectorEditorReturn, restoreDirectorEditorReturn } from "./studio-director-editor-return";
import { readDirectorDeviceDraft, saveReviewedDirectorSession, writeDirectorDeviceDraft } from "./studio-director-device-draft";
import { studioComicRequestAuthorizationError } from "./studio-comic-request-authorization";
import { layoutScenarioPanels } from "../workspace/scenario-layout";
import type { StudioAiComicComposerHandoff } from "./studio-ai-comic-composer-handoff";

beforeEach(() => { useApp.setState({ userId: null, authGeneration: 0, sessionToken: null }); history.replaceState({}, "", "/studio/canvas"); });
afterEach(() => { sessionStorage.clear(); localStorage.clear(); vi.restoreAllMocks(); });
const source = createStudioAiComicDirectorSession({ id: "body", title: "첫 회차", storyText: "본편 원문" });
const next = createStudioNextEpisodeSession(source, { title: "다음 회차", recap: "이전 사건", endingState: "밤", opening: "문", storyText: "새 사건" }, "episode-two");
const coverInput = { title: "표지", subtitle: "부제", brief: "문 앞의 인물", bibleEntryIds: [] };

async function restore(session: typeof source, indexes?: number[]) {
  await writeDirectorDeviceDraft(session.id, null, JSON.stringify(session), null);
  const href = prepareDirectorEditorReturn(session, "/studio/canvas", indexes ? { indexes } : undefined);
  if (!href) throw new Error("인계 주소 누락");
  history.replaceState({}, "", href);
  const listener = vi.fn<(handoff: StudioAiComicComposerHandoff) => void>();
  const stop = restoreDirectorEditorReturn(listener);
  await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce()); stop();
  const handoff = listener.mock.calls[0]?.[0];
  if (!handoff) throw new Error("인계 누락");
  return handoff;
}

it("원고와 표지 metadata가 검수 왕복 후 보존되고 본편은 바뀌지 않는다", async () => {
  await writeDirectorDeviceDraft(source.id, null, JSON.stringify(source), null);
  for (const session of [next, createStudioComicCoverSession(source, coverInput, "cover")]) {
    const handoff = await restore(session);
    expect(handoff.comicContext).toMatchObject({ deviceSession: { id: session.id, actorId: null }, previousEpisodeContext: session.previousEpisodeContext, cover: session.cover });
    await saveReviewedDirectorSession(session, { ...session, storyText: session.storyText + "\n검수 수정" }, null);
    const saved = (await readDirectorDeviceDraft(session.id, null)).session;
    expect(saved?.previousEpisodeContext).toEqual(session.previousEpisodeContext); expect(saved?.cover).toEqual(session.cover);
  }
  expect((await readDirectorDeviceDraft(source.id, null)).session?.storyText).toBe("본편 원문");
});

it("선택한 한 컷을 생성할 때도 전체 원고를 인계해 나머지 컷을 보존한다", async () => {
  const scenes = layoutScenarioPanels([], 800, 1_200, [1, 2, 3].map(number => ({ imagePrompt: `장면 ${number}`, dialogue: `대사 ${number}` }))).panels;
  const session = { ...next, scenes };
  const handoff = await restore(session, [1]);
  expect(handoff.scenes).toHaveLength(3);
  expect(handoff.comicContext?.generationIndexes).toEqual([1]);
  expect(handoff.generationWorkUnits).toBe(2);
});

it("표지 생성 후 철회한 기준은 인계 프롬프트와 참조에서 제거하고 원본 후보는 보존한다", async () => {
  const entry = { id: "hero", kind: "character" as const, name: "철회할 인물", version: "v1", referenceAssetIds: ["private-portrait"], constraints: [], rightsStatus: "allowed" as const, canSendToExternalProvider: true };
  const prior = { ...source, visualBible: { ...source.visualBible, entries: [entry] } };
  const cover = createStudioComicCoverSession(prior, { ...coverInput, bibleEntryIds: [entry.id] }, "cover");
  const denied = { ...cover, visualBible: { ...cover.visualBible, entries: [{ ...entry, rightsStatus: "blocked" as const }] },
    scenes: cover.scenes.map(scene => ({ ...scene, imageDataUrl: "data:image/png;base64,b3JpZ2luYWw=" })) };
  const handoff = await restore(denied);
  expect(handoff.scenes[0]?.imagePrompt).not.toContain(entry.name);
  expect(handoff.characterDescription).not.toContain(entry.name);
  expect(handoff.comicContext?.imageReferences?.references).toEqual([]);
  expect(handoff.scenes[0]?.imageDataUrl).toBe(denied.scenes[0]?.imageDataUrl);
  expect(denied.scenes[0]?.imagePrompt).toContain(entry.name);
  expect(await studioComicRequestAuthorizationError({ deviceSession: { id: denied.id, actorId: null, workId: null, remixSourceWorkId: null }, bibleContext: compileStudioDerivedBibleContext(prior.visualBible) })).toContain("사용 권한");
});
