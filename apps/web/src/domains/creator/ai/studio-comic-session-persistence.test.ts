// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import "../planning/__tests__/planning-device-database";
import { withPlanningDocument } from "../planning/studio-planning-document-store";
import { useApp } from "@/shared/lib/store";
import { createStudioAiComicDirectorApiClient } from "./studio-ai-comic-director-api";
import { createStudioAiComicDirectorSession, studioAiComicDirectorStorageKey } from "./studio-ai-comic-director-session";
import { createStudioComicCoverSession, createStudioNextEpisodeSession } from "./studio-comic-derived-session";
import { directorDeviceDraftKey, readDirectorDeviceDraft, writeDirectorDeviceDraft } from "./studio-director-device-draft";

afterEach(() => { useApp.setState({ userId: null }); localStorage.clear(); vi.restoreAllMocks(); });

const source = createStudioAiComicDirectorSession({ id: "source", title: "첫 회차" });
const next = createStudioNextEpisodeSession(source, { title: "다음 회차", recap: "완료된 사건", endingState: "밤", opening: "새 문", storyText: "새 사건" }, "next");

describe("파생 세션의 기기·서버 저장", () => {
  it("guest 기록을 계정으로 옮기지 않고 A·B를 각각 저장한다", async () => {
    const raw = JSON.stringify(next);
    localStorage.setItem(studioAiComicDirectorStorageKey(next.id), raw);
    expect((await readDirectorDeviceDraft(next.id, "actor-a")).session).toBeNull();
    await writeDirectorDeviceDraft(next.id, null, raw, "actor-a");
    expect((await readDirectorDeviceDraft(next.id, "actor-b")).session).toBeNull();
    expect((await readDirectorDeviceDraft(next.id, "actor-a")).session?.previousEpisodeContext).toEqual(next.previousEpisodeContext);
    expect((await readDirectorDeviceDraft(next.id, null)).raw).toBe(raw);
  });

  it("저장 순서를 기다리던 파생 세션은 actor가 바뀌면 생성되지 않는다", async () => {
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const waiting = withPlanningDocument("studio-director-drafts", directorDeviceDraftKey("pending", "a"), async () => gate);
    let current = true;
    const write = writeDirectorDeviceDraft("pending", null, JSON.stringify({ ...next, id: "pending" }), "a", () => current);
    current = false; release(); await waiting;
    await expect(write).rejects.toThrow("계정");
    expect((await readDirectorDeviceDraft("pending", "a")).session).toBeNull();
  });

  it("현재 session의 수정된 바이블이 오래된 승인 revision으로 바뀌지 않는다", async () => {
    const draftBible = { ...source.visualBible, revision: 4, status: "draft" as const, entries: [] };
    const approved = { ...source.visualBible, revision: 9, status: "approved" as const };
    const payload = { ...next, visualBible: draftBible };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      session: { ...next, revision: 17, payload },
      visualBibleRevisions: [{ id: "older-approval", revision: 9, status: "approved", payload: approved }],
    }));
    const result = await createStudioAiComicDirectorApiClient({ fetchImpl }).getSession(next.id);
    expect(result).toMatchObject({ ok: true, data: { visualBible: draftBible, previousEpisodeContext: next.previousEpisodeContext } });
  });

  it("현재 바이블이 없는 구형 세션은 저장된 revision으로 복원한다", async () => {
    const bible = { ...source.visualBible, revision: 8, status: "approved" as const };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      session: { id: "old", revision: 1, payload: { storyText: "원문" } }, visualBibleRevisions: [{ payload: bible }],
    }));
    expect(await createStudioAiComicDirectorApiClient({ fetchImpl }).getSession("old")).toMatchObject({ ok: true, data: { visualBible: bible } });
  });

  it("다음 회차·표지·참조 metadata를 요청 payload와 서버 응답 양쪽에서 보존한다", async () => {
    const cover = createStudioComicCoverSession(next, { title: "표지", subtitle: "부제", brief: "밤의 문", bibleEntryIds: [] }, "cover-session");
    const session = { ...cover, previousEpisodeContext: next.previousEpisodeContext, imageReferences: { version: 1 as const, references: [{ id: "ref", role: "character" as const, asset: { assetId: "hero" } }] } };
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      const body: Record<string, unknown> = JSON.parse(String(init?.body));
      return Response.json({ ...body, revision: 2 });
    });
    const api = createStudioAiComicDirectorApiClient({ fetchImpl });
    expect(await api.createSession(session)).toMatchObject({ ok: true, data: { previousEpisodeContext: session.previousEpisodeContext, cover: session.cover, imageReferences: session.imageReferences } });
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.payload).toMatchObject({ previousEpisodeContext: session.previousEpisodeContext, cover: session.cover, imageReferences: session.imageReferences });
  });

  it("손상된 회차 문맥을 빈 세션 성공으로 숨기지 않는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ session: { id: next.id, revision: 1, payload: { ...next, previousEpisodeContext: { sourceSessionId: source.id } } } }));
    expect(await createStudioAiComicDirectorApiClient({ fetchImpl }).getSession(next.id)).toMatchObject({ ok: false, code: "parse_error" });
  });

  it("바이블 게시에 서버 CAS 버전을 보내고 원자 응답의 기준과 다음 저장 버전을 사용한다", async () => {
    const bible = { ...source.visualBible, revision: 4, status: "approved" as const };
    const server = { ...source, revision: 7, payload: source };
    const published = { ...server, revision: 8, payload: { ...source, visualBible: bible } };
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ session: server }))
      .mockResolvedValueOnce(Response.json({ id: "revision", revision: 4, status: "approved", payload: bible, createdAt: source.updatedAt, session: published }))
      .mockResolvedValueOnce(Response.json({ ...published, revision: 9 }));
    const api = createStudioAiComicDirectorApiClient({ fetchImpl });
    await api.getSession(source.id);
    expect(api.knownSessionRevision(source.id)).toBe(7);
    expect(await api.publishVisualBibleRevision(source.id, bible, 7)).toMatchObject({ ok: true, data: { bible, session: { revision: 8, visualBible: bible } } });
    expect(JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))).toMatchObject({ expectedSessionRevision: 7, payload: bible });
    await api.updateSession({ ...source, revision: 99 }, 99);
    expect(JSON.parse(String(fetchImpl.mock.calls[2]?.[1]?.body))).toMatchObject({ expectedRevision: 8 });
  });

  it("바이블 버전 충돌이나 불완전한 응답을 저장 성공으로 처리하지 않는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ message: "다른 화면에서 수정했어요.", currentRevision: 8 }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ id: "archive-only", revision: 3, payload: source.visualBible }));
    const api = createStudioAiComicDirectorApiClient({ fetchImpl });
    expect(await api.publishVisualBibleRevision(source.id, source.visualBible, 1)).toMatchObject({ ok: false, code: "conflict", currentRevision: 8 });
    expect(await api.publishVisualBibleRevision(source.id, source.visualBible, 1)).toMatchObject({ ok: false, code: "parse_error" });
  });

  it("게시 요청의 CAS 버전을 나중에 관측한 캐시 버전으로 바꾸지 않는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ session: { ...source, revision: 3, payload: source } }))
      .mockResolvedValueOnce(Response.json({ message: "버전 충돌", currentRevision: 3 }, { status: 409 }));
    const api = createStudioAiComicDirectorApiClient({ fetchImpl });
    await api.getSession(source.id);
    expect(await api.publishVisualBibleRevision(source.id, source.visualBible, 2)).toMatchObject({ ok: false, code: "conflict" });
    expect(JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body)).expectedSessionRevision).toBe(2);
  });
});
