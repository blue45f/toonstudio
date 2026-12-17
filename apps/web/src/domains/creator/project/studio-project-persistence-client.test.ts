import { describe, expect, it, vi } from "vitest";

import {
  StudioProjectPersistenceError,
  candidateDecisionGroupFromMap,
  candidateDecisionMapFromDocument,
  createStudioProjectPersistenceClient,
  studioProjectDocumentPath,
} from "./studio-project-persistence-client";

function jsonResponse(status: number, payload: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => payload,
  } as Response;
}

const emptyMapSnapshot = {
  ownerId: "owner-a",
  projectId: "project-1",
  revision: 0,
  document: { version: 1, nodes: [], relations: [] },
  updatedAt: null,
  role: "owner",
  permissions: {
    read: true,
    writeDocuments: true,
    comment: true,
    decideReview: true,
    manageMembers: true,
    createShareLink: true,
  },
};

describe("프로젝트 문서 저장 클라이언트", () => {
  it("프로젝트와 문서 종류로 경로를 만든다", () => {
    expect(studioProjectDocumentPath("project/1", "story-structure-map")).toBe(
      "/api/studio/projects/project%2F1/story-structure-map",
    );
  });

  it("조회 응답 스냅샷을 계약으로 검증해 돌려준다", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse(200, emptyMapSnapshot));
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    await expect(client.load("story-structure-map")).resolves.toEqual(
      emptyMapSnapshot,
    );
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ method: "GET" });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("ownerId=owner-a");
  });

  it("저장은 기대 소유자와 기준 리비전을 함께 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse(200, { ...emptyMapSnapshot, revision: 1 }),
    );
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    await client.save("story-structure-map", 0, {
      version: 1,
      nodes: [],
      relations: [],
    });
    const init = fetchImpl.mock.calls[0]?.[1];
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({
      expectedOwnerId: "owner-a",
      baseRevision: 0,
      document: { version: 1, nodes: [], relations: [] },
    });
  });

  it("충돌은 최신 스냅샷을 담은 오류로 알린다", async () => {
    const latest = { ...emptyMapSnapshot, revision: 3 };
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse(409, { code: "project_document_revision_conflict", latest }),
    );
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    const error = await client
      .save("story-structure-map", 1, { version: 1, nodes: [], relations: [] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StudioProjectPersistenceError);
    expect((error as StudioProjectPersistenceError).kind).toBe("conflict");
    expect((error as StudioProjectPersistenceError).latest).toEqual(latest);
  });

  it("다른 계정의 스냅샷은 인증 오류로 막는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse(200, { ...emptyMapSnapshot, ownerId: "owner-b" }),
    );
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    const error = await client
      .load("story-structure-map")
      .catch((caught: unknown) => caught);
    expect((error as StudioProjectPersistenceError).kind).toBe("auth");
  });

  it("후보 결정 맵과 저장 문서를 오간다", () => {
    const document = candidateDecisionGroupFromMap(
      { version: 1, groups: [{ groupId: "job-0", decisions: { a: "hold" } }] },
      "job-1",
      { "cand-1": "adopt", "cand-2": "regenerate" },
    );
    expect(candidateDecisionMapFromDocument(document, "job-1")).toEqual({
      "cand-1": "adopt",
      "cand-2": "regenerate",
    });
    expect(candidateDecisionMapFromDocument(document, "missing")).toEqual({});
    const cleared = candidateDecisionGroupFromMap(document, "job-1", {});
    expect(cleared.groups.map((group) => group.groupId)).toEqual(["job-0"]);
  });
});
