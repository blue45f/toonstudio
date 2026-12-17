// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_PROJECT_GRAPH_CACHE_TTL_MS,
  studioProjectGraphCacheKey,
  studioProjectGraphSessionStorage,
  writeStudioProjectGraphCache,
} from "./studio-project-graph-cache";
import { useStudioProjectGraph } from "./useStudioProjectGraph";

const { getByWork, getProject, auth } = vi.hoisted(() => ({
  getByWork: vi.fn(),
  getProject: vi.fn(),
  auth: { actor: "owner-1" as string | null, revision: 0, listeners: new Set<() => void>() },
}));

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSessionRevision: () => auth.revision,
  getAuthUserId: () => auth.actor,
  listeners: auth.listeners,
}));
vi.mock("./studio-project-graph-client", () => ({
  getStudioProjectByWork: getByWork,
  getStudioProject: getProject,
}));
vi.mock("@/platform/api", () => ({
  httpStatus: (error: unknown) =>
    typeof error === "object" && error !== null && "status" in error
      ? (error as { status: number }).status
      : null,
}));

function record() {
  return {
    id: "project-1",
    workId: "work-1",
    schemaVersion: 3 as const,
    authorityVersion: "project-graph-v3" as const,
    ownerUserId: "owner-1",
    createdAt: "2026-09-17T05:00:00.000Z",
    updatedAt: "2026-09-17T05:30:00.000Z",
    access: {
      view: true,
      comment: true,
      edit: true,
      manageMembers: true,
      respondInvite: false,
      owner: true,
      role: "owner" as const,
    },
    artifacts: [],
  };
}

function cacheKeysPresent(): boolean {
  const storage = studioProjectGraphSessionStorage(auth.actor, auth.revision);
  return [studioProjectGraphCacheKey("project-1"), studioProjectGraphCacheKey("work-1")]
    .some((key) => key !== null && storage?.getItem(key) != null);
}

beforeEach(() => {
  auth.actor = "owner-1";
  auth.revision += 1;
  window.localStorage.clear();
  getByWork.mockReset();
  getProject.mockReset();
});

afterEach(cleanup);

describe("useStudioProjectGraph 캐시 만료·권한 회수", () => {
  it("만료된 캐시는 표시하지 않고 양쪽 별칭을 지운다", async () => {
    writeStudioProjectGraphCache({
      storage: studioProjectGraphSessionStorage(auth.actor, auth.revision),
      record: record(),
      now: Date.now() - STUDIO_PROJECT_GRAPH_CACHE_TTL_MS - 1,
    });
    getByWork.mockRejectedValue({ status: 500 });

    const { result } = renderHook(() => useStudioProjectGraph("work-1", "ko"));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.project).toBeNull();
    expect(result.current.cachedAt).toBeNull();
    expect(cacheKeysPresent()).toBe(false);
  });

  it.each([401, 403])("권한 오류 %i이면 캐시를 지우고 화면에서 내린다", async (status) => {
    writeStudioProjectGraphCache({
      storage: studioProjectGraphSessionStorage(auth.actor, auth.revision),
      record: record(),
      now: Date.now(),
    });
    getByWork.mockRejectedValue({ status });

    const { result } = renderHook(() => useStudioProjectGraph("work-1", "ko"));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.project).toBeNull();
    expect(result.current.cachedAt).toBeNull();
    expect(cacheKeysPresent()).toBe(false);
  });

  it("프로젝트가 없으면(404) 캐시를 지우고 local-only로 전환한다", async () => {
    writeStudioProjectGraphCache({
      storage: studioProjectGraphSessionStorage(auth.actor, auth.revision),
      record: record(),
      now: Date.now(),
    });
    getByWork.mockRejectedValue({ status: 404 });
    getProject.mockRejectedValue({ status: 404 });

    const { result } = renderHook(() => useStudioProjectGraph("work-1", "ko"));

    await waitFor(() => expect(result.current.status).toBe("local-only"));
    expect(result.current.project).toBeNull();
    expect(cacheKeysPresent()).toBe(false);
  });

  it("계정이 바뀌면 예전 계정의 프로젝트를 표시하지 않는다", async () => {
    getByWork.mockResolvedValueOnce(record()).mockRejectedValue({ status: 500 });
    const { result } = renderHook(() => useStudioProjectGraph("work-1", "ko"));
    await waitFor(() => expect(result.current.status).toBe("synced"));
    act(() => {
      auth.actor = "another-account";
      auth.revision += 1;
      for (const notify of auth.listeners) notify();
    });
    expect(result.current.project).toBeNull();
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.project).toBeNull();
  });

  it("계정 변경 뒤 완료된 이전 조회를 표시하거나 다음 요청의 캐시에 넣지 않는다", async () => {
    let finishPrevious!: (value: ReturnType<typeof record>) => void;
    getByWork.mockImplementationOnce(() => new Promise<ReturnType<typeof record>>((resolve) => { finishPrevious = resolve; }))
      .mockRejectedValue({ status: 500 });
    const { result } = renderHook(() => useStudioProjectGraph("work-1", "ko"));
    await waitFor(() => expect(getByWork).toHaveBeenCalledTimes(1));
    act(() => {
      auth.actor = "another-account";
      auth.revision += 1;
      for (const notify of auth.listeners) notify();
    });
    await act(async () => { finishPrevious(record()); });
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.project).toBeNull();
    expect(cacheKeysPresent()).toBe(false);
  });

  it("브라우저에 남은 미귀속 클라우드 메타데이터만 제거한다", async () => {
    const legacyKey = studioProjectGraphCacheKey("work-1");
    if (legacyKey === null) throw new Error("검증 별칭이 필요해요.");
    writeStudioProjectGraphCache({ storage: window.localStorage, record: record() });
    window.localStorage.setItem("manuscript-local-placeholder", "보존");
    getByWork.mockRejectedValue({ status: 500 });

    const { result } = renderHook(() => useStudioProjectGraph("work-1", "ko"));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.project).toBeNull();
    expect(window.localStorage.getItem(legacyKey)).toBeNull();
    expect(window.localStorage.getItem("manuscript-local-placeholder")).toBe("보존");
  });

  it("일시적 서버 오류에서는 만료 전 캐시를 유지한다", async () => {
    writeStudioProjectGraphCache({
      storage: studioProjectGraphSessionStorage(auth.actor, auth.revision),
      record: record(),
      now: Date.now(),
    });
    getByWork.mockRejectedValue({ status: 500 });

    const { result } = renderHook(() => useStudioProjectGraph("work-1", "ko"));

    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.status).toBe("cached");
    expect(result.current.project?.id).toBe("project-1");
    expect(cacheKeysPresent()).toBe(true);
  });
});
