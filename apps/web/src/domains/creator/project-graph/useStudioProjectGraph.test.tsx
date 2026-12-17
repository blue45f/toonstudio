// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_PROJECT_GRAPH_CACHE_TTL_MS,
  studioProjectGraphCacheKey,
  writeStudioProjectGraphCache,
} from "./studio-project-graph-cache";
import { useStudioProjectGraph } from "./useStudioProjectGraph";

const { getByWork, getProject } = vi.hoisted(() => ({
  getByWork: vi.fn(),
  getProject: vi.fn(),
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
  return [studioProjectGraphCacheKey("project-1"), studioProjectGraphCacheKey("work-1")]
    .some((key) => key !== null && window.localStorage.getItem(key) !== null);
}

beforeEach(() => {
  window.localStorage.clear();
  getByWork.mockReset();
  getProject.mockReset();
});

afterEach(cleanup);

describe("useStudioProjectGraph 캐시 만료·권한 회수", () => {
  it("만료된 캐시는 표시하지 않고 양쪽 별칭을 지운다", async () => {
    writeStudioProjectGraphCache({
      storage: window.localStorage,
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
      storage: window.localStorage,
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
      storage: window.localStorage,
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

  it("일시적 서버 오류에서는 만료 전 캐시를 유지한다", async () => {
    writeStudioProjectGraphCache({
      storage: window.localStorage,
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
