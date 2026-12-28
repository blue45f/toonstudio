import { BRANCHING_NARRATIVE_MAX_BYTES, type BranchingNarrativeGraph } from "@toonstudio/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  PostgresBranchingGraphRepository,
  PublicGraphIdTakenError,
} from "./branching-graph.repository";

function sampleGraph(): BranchingNarrativeGraph {
  return {
    title: "저장소 점검",
    startNodeId: "start",
    cuts: [],
    nodes: [
      { id: "start", kind: "start", title: "시작", cutIds: [], choices: [{ id: "c1", label: "이동", targetNodeId: "end" }] },
      { id: "end", kind: "ending", title: "끝", cutIds: [], choices: [] },
    ],
  };
}

function row(revision = 1, visibility = "private") {
  return {
    graph_id: "g1",
    work_id: "w1",
    title: "저장소 점검",
    revision: String(revision),
    graph_version: "bt1-abc",
    graph_bytes: 120,
    visibility,
    updated_at: new Date("2026-12-28T00:00:00.000Z"),
    created_at: new Date("2026-12-28T00:00:00.000Z"),
    graph: sampleGraph(),
  };
}

describe("PostgresBranchingGraphRepository SQL 계약", () => {
  it("생성(expectedRevision=0)은 INSERT ... ON CONFLICT DO NOTHING, 갱신은 revision 조건 UPDATE를 사용한다", async () => {
    const query = vi.fn(async () => ({ rows: [row(1)], rowCount: 1 }));
    const repo = new PostgresBranchingGraphRepository({ query } as never);

    const created = await repo.save({
      userId: "user-1",
      graphId: "g1",
      workId: "w1",
      title: "저장소 점검",
      expectedRevision: 0,
      graphVersion: "bt1-abc",
      graph: sampleGraph(),
      graphBytes: 120,
      visibility: "private",
    });
    expect(created?.revision).toBe(1);
    expect(query.mock.calls[0]?.[0]).toContain("ON CONFLICT (user_id, graph_id) DO NOTHING");

    query.mockResolvedValueOnce({ rows: [row(2)], rowCount: 1 });
    const updated = await repo.save({
      userId: "user-1",
      graphId: "g1",
      workId: "w1",
      title: "저장소 점검",
      expectedRevision: 1,
      graphVersion: "bt1-abc",
      graph: sampleGraph(),
      graphBytes: Math.min(120, BRANCHING_NARRATIVE_MAX_BYTES),
      visibility: "private",
    });
    expect(updated?.revision).toBe(2);
    expect(query.mock.calls[1]?.[0]).toContain("WHERE user_id = $1 AND graph_id = $2 AND revision = $3");
  });

  it("공개 식별자 유일 인덱스 위반(23505)을 PublicGraphIdTakenError로 변환한다", async () => {
    const query = vi.fn(async () => {
      throw { code: "23505", constraint: "studio_branching_graph_public_id_uidx" };
    });
    const repo = new PostgresBranchingGraphRepository({ query } as never);
    await expect(
      repo.save({
        userId: "user-2",
        graphId: "g1",
        workId: null,
        title: "충돌",
        expectedRevision: 0,
        graphVersion: "bt1-abc",
        graph: sampleGraph(),
        graphBytes: 120,
        visibility: "public",
      }),
    ).rejects.toBeInstanceOf(PublicGraphIdTakenError);
  });

  it("공개 조회 쿼리는 visibility = 'public' 조건으로 제한하고 user_id를 응답에서 제외한다", async () => {
    const query = vi.fn(async () => ({ rows: [row(1, "public")], rowCount: 1 }));
    const repo = new PostgresBranchingGraphRepository({ query } as never);
    const pub = await repo.getPublicById("g1");
    expect(query.mock.calls[0]?.[0]).toContain("visibility = 'public'");
    expect(pub?.visibility).toBe("public");
    expect(pub && "userId" in pub).toBe(false);
  });
});
