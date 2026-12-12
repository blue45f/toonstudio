// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import "../../planning/__tests__/planning-device-database";
import { useApp } from "@/shared/lib/store";
import { StudioComicWorldSelectionSchema } from "@toonstudio/contracts/studio-comic-world";
import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession } from "../studio-ai-comic-director-session";
import { createStudioComicCoverSession, createStudioNextEpisodeSession } from "../studio-comic-derived-session";
import { createStudioAiComicDirectorApiClient } from "../studio-ai-comic-director-api";
import { studioComicRequestAuthorizationError } from "../studio-comic-request-authorization";
import { writeDirectorDeviceDraft } from "../studio-director-device-draft";
import { emptyStudioComicWorldSelection, resolveStudioComicWorldSelection, studioComicWorldSelectionForSession } from "./studio-comic-world-selection";
import { compileStudioComicWorldPlanningPrompt, prepareStudioComicWorldScene } from "./studio-comic-world-generation";
import { browserStudioComicWorldStore, emptyStudioComicWorldLocalSnapshot } from "./studio-comic-world-store";
import { worldDocument, worldPlace } from "./studio-comic-world-test-support";

const selection = { ...emptyStudioComicWorldSelection(null), places: [{ id: worldPlace.id, instanceId: worldPlace.instanceId }], ruleIds: ["sun"] };
const library = { ownerId: null, revision: 1, document: worldDocument };
beforeEach(() => { useApp.setState({ userId: null, authGeneration: 1, sessionToken: null }); history.replaceState({}, "", "/studio/canvas"); });

it("기본 빈 선택과 구형 세션에는 다른 작품의 장소·규칙을 자동 적용하지 않는다", async () => {
  await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot(null), document: worldDocument }, 0, () => true);
  expect(resolveStudioComicWorldSelection(library)).toEqual({ version: 1, places: [], rules: [] });
  expect((await prepareStudioComicWorldScene({}, null, undefined, emptyStudioComicWorldSelection(null), "planning")).promptContext).toBe("");
  expect((await prepareStudioComicWorldScene({}, null)).promptContext).toBe("");
  expect(studioComicWorldSelectionForSession(null, { scenes: [] })).toEqual(emptyStudioComicWorldSelection(null));
  const legacy = {
    version: 1 as const, placeId: "old-place", placeVersion: "v1", bibleRevision: 1, name: "옛 항구",
    description: "", contextRules: [], worldRules: [], referenceAssetIds: [], rightsStatus: "allowed" as const,
    canSendToExternalProvider: true as const,
  };
  const account = {
    version: 1 as const, ownerId: null, placeId: worldPlace.id, instanceId: worldPlace.instanceId,
    placeRevision: 1, libraryRevision: 1, name: worldPlace.name, aliases: [...worldPlace.aliases],
    description: worldPlace.description, visualAnchors: [...worldPlace.visualAnchors],
    referenceImageDigest: null, capturedAt: "2026-12-12T00:00:00.000Z",
  };
  expect(studioComicWorldSelectionForSession(null, { scenes: [{ worldPlaceSnapshot: legacy }, { worldPlaceSnapshot: account }] }))
    .toEqual({ ...emptyStudioComicWorldSelection(null), places: [{ id: worldPlace.id, instanceId: worldPlace.instanceId }] });
  expect(studioComicWorldSelectionForSession("other", { scenes: [{ worldPlaceSnapshot: account }] }).places).toEqual([]);
});

it("명시 선택한 자료만 원고 구성과 이미지 문맥에 전달하고 원본을 유지한다", async () => {
  const document = { ...worldDocument, rules: [...worldDocument.rules, { id: "other", text: "다른 작품의 비공개 규칙", active: true }] };
  const original = JSON.stringify(document);
  await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot(null), document }, 0, () => true);
  const planned = await prepareStudioComicWorldScene({}, null, undefined, selection, "planning");
  expect(planned.promptContext).toContain("별빛 항구");
  expect(planned.promptContext).toContain("태양은 둘이다.");
  expect(planned.promptContext).toContain("장소 배치를 우선");
  expect(planned.promptContext).not.toContain("다른 작품의 비공개 규칙");
  const image = await prepareStudioComicWorldScene({}, null, undefined, selection);
  expect(image.promptContext).toContain("태양은 둘이다.");
  expect(image.promptContext).not.toContain("다른 작품의 비공개 규칙");
  expect(JSON.stringify(document)).toBe(original);
});

it("다른 계정·재생성된 장소·없는 규칙·중지된 규칙은 자동 대체하지 않는다", () => {
  expect(() => resolveStudioComicWorldSelection(library, { ...selection, ownerId: "other" })).toThrow("계정");
  expect(() => resolveStudioComicWorldSelection(library, { ...selection, places: [{ id: worldPlace.id, instanceId: "replacement" }] })).toThrow("삭제·교체");
  expect(() => resolveStudioComicWorldSelection(library, { ...selection, ruleIds: ["missing"] })).toThrow("규칙");
  expect(() => resolveStudioComicWorldSelection({ ...library, document: { ...worldDocument, rules: [{ id: "sun", text: "태양은 둘이다.", active: false }] } }, selection)).toThrow("중지");
});

it("선택 스키마는 중복·손상·과대 목록을 거절한다", () => {
  expect(StudioComicWorldSelectionSchema.safeParse(selection).success).toBe(true);
  for (const bad of [{ ...selection, places: [...selection.places, ...selection.places] }, { ...selection, ruleIds: ["sun", "sun"] },
    { ...selection, ownerId: 1 }, { ...selection, ruleIds: Array.from({ length: 33 }, (_, index) => `rule-${index}`) }]) {
    expect(StudioComicWorldSelectionSchema.safeParse(bad).success).toBe(false);
    expect(hydrateStudioAiComicDirectorSession({ ...createStudioAiComicDirectorSession(), worldSelection: bad })).toBeNull();
  }
});

it("선택한 긴 장소를 일부만 보내지 않는다", () => {
  const document = { ...worldDocument, places: Array.from({ length: 12 }, (_, index) => ({ ...worldPlace, id: `p${index}`, description: "가".repeat(4_000) })) };
  expect(() => compileStudioComicWorldPlanningPrompt(document)).toThrow("일부를 잘라");
});

it("다음 회차·표지는 같은 작품의 선택 사본을 유지한다", () => {
  const source = createStudioAiComicDirectorSession({ id: "first", workId: "work-a", title: "첫 회차", worldSelection: selection });
  const next = createStudioNextEpisodeSession(source, { title: "다음 회차", recap: "항구에서 만났다", endingState: "밤", opening: "새벽", storyText: "배를 탄다" }, "next");
  const cover = createStudioComicCoverSession(source, { title: "표지", subtitle: "", brief: "항구", bibleEntryIds: [] }, "cover");
  expect(next.worldSelection).toEqual(selection); expect(cover.worldSelection).toEqual(selection);
  expect(next.worldSelection).not.toBe(selection); expect(cover.worldSelection).not.toBe(selection);
  expect(next.workId).toBe("work-a"); expect(source.worldSelection).toEqual(selection);
});

it("API 요청·응답과 기기 문서 파서에서 선택을 보존하고 손상을 거절한다", async () => {
  const session = createStudioAiComicDirectorSession({ id: "selected", worldSelection: selection });
  expect(hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify(session)))?.worldSelection).toEqual(selection);
  const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => Response.json({ ...JSON.parse(String(init?.body)), revision: 2 }));
  expect(await createStudioAiComicDirectorApiClient({ fetchImpl }).createSession(session)).toMatchObject({ ok: true, data: { worldSelection: selection } });
  expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)).payload.worldSelection).toEqual(selection);
  const sessionRecord = { id: session.id, revision: 3, workId: null, remixSourceWorkId: null, title: session.title, stage: session.stage, status: session.status, payload: session };
  const load = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ session: sessionRecord }))
    .mockImplementationOnce(async (_url, init) => Response.json({ ...sessionRecord, ...JSON.parse(String(init?.body)), revision: 4 }));
  const api = createStudioAiComicDirectorApiClient({ fetchImpl: load });
  expect(await api.getSession(session.id)).toMatchObject({ ok: true, data: { worldSelection: selection } });
  expect(await api.updateSession(session, 1)).toMatchObject({ ok: true, data: { worldSelection: selection } });
  expect(JSON.parse(String(load.mock.calls[1]?.[1]?.body))).toMatchObject({ expectedRevision: 3, payload: { worldSelection: selection } });
  const broken = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ session: { id: session.id, payload: { ...session, worldSelection: { version: 1 } } } }));
  expect(await createStudioAiComicDirectorApiClient({ fetchImpl: broken }).getSession(session.id)).toMatchObject({ ok: false, code: "parse_error" });
});

it("편집기를 연 뒤 장소 선택이 바뀌면 저장된 정본과 다른 AI 요청을 막는다", async () => {
  const session = createStudioAiComicDirectorSession({ id: "selection-authority", worldSelection: selection });
  await writeDirectorDeviceDraft(session.id, null, JSON.stringify(session), null);
  const context = { deviceSession: { id: session.id, actorId: null, workId: null, remixSourceWorkId: null }, worldSelection: selection };
  expect(await studioComicRequestAuthorizationError(context)).toBeNull();
  expect(await studioComicRequestAuthorizationError({ ...context, worldSelection: emptyStudioComicWorldSelection(null) })).toContain("장소나 규칙 선택이 바뀌었어요");
});
