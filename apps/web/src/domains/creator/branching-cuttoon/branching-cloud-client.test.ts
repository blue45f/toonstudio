import { describe, expect, it, vi } from "vitest";

import { createBranchingCloudClient } from "./branching-cloud-client";
import { fromCuttoonGraph } from "./branching-narrative-adapter";
import type { BranchingCuttoonGraph } from "./model";

function graph(): BranchingCuttoonGraph {
  return {
    title: "테스트",
    startNodeId: "start",
    cuts: [],
    nodes: [
      { id: "start", kind: "start", title: "시작", cutIds: [], choices: [{ id: "c1", label: "이동", targetNodeId: "end" }] },
      { id: "end", kind: "ending", title: "끝", cutIds: [], choices: [] },
    ],
  };
}

describe("branching-cloud-client HTTP 계약", () => {
  it("비인증 공개 읽기는 credentials: omit 으로 호출한다", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          graphId: "pub-1",
          title: "테스트",
          revision: 1,
          graphVersion: "bt1-abc",
          visibility: "public",
          updatedAt: "2026-12-28T00:00:00.000Z",
          graph: fromCuttoonGraph(graph()),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createBranchingCloudClient(fetchImpl);
    const res = await client.getPublicGraph("pub-1");
    expect(res.ok).toBe(true);
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ credentials: "omit", method: "GET" });
  });

  it("413·400(public)·409(public_id_taken) 코드를 구분해 반환한다", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 413 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "public_graph_validation_failed", errorCount: 2 }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "public_graph_id_taken" }), { status: 409 }));
    const client = createBranchingCloudClient(fetchImpl);
    const input = { graphId: "g1", title: "테스트", expectedRevision: 0, visibility: "public" as const, graph: fromCuttoonGraph(graph()) };

    expect(await client.saveGraph(input)).toEqual({ ok: false, code: "too-large" });
    expect(await client.saveGraph(input)).toEqual({ ok: false, code: "public-invalid", errorCount: 2 });
    expect(await client.saveGraph(input)).toEqual({ ok: false, code: "public-id-taken" });
  });
});
