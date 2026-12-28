import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  computeBranchingNarrativeVersion,
  type BranchingNarrativeGraph,
} from "@toonstudio/contracts";
import { describe, expect, it, vi } from "vitest";

import { BranchingGraphController } from "./branching-graph.controller";
import type { BranchingGraphSnapshot } from "./branching-graph.dto";
import {
  PublicGraphIdTakenError,
  type BranchingGraphRepository,
  type SaveBranchingGraphInput,
} from "./branching-graph.repository";
import { BranchingGraphService } from "./branching-graph.service";

function validGraph(): BranchingNarrativeGraph {
  return {
    title: "옥상 갈림길",
    startNodeId: "start",
    cuts: [{ id: "k1", caption: "비 내리는 소리" }],
    nodes: [
      {
        id: "start",
        kind: "start",
        title: "문 앞",
        cutIds: ["k1"],
        choices: [{ id: "c1", label: "문을 연다", targetNodeId: "end1" }],
      },
      { id: "end1", kind: "ending", title: "결말", cutIds: [], choices: [] },
    ],
  };
}

function createFixture() {
  const store = new Map<string, BranchingGraphSnapshot & { userId: string }>();
  const keyOf = (userId: string, graphId: string) => `${userId}::${graphId}`;
  const repo: BranchingGraphRepository = {
    listByUser: vi.fn(async (userId) =>
      [...store.values()]
        .filter((row) => row.userId === userId)
        .map(({ userId: _u, graph: _g, ...summary }) => summary),
    ),
    getByUserAndId: vi.fn(async (userId, graphId) => {
      const row = store.get(keyOf(userId, graphId));
      if (!row) return null;
      const { userId: _u, ...snap } = row;
      return snap;
    }),
    getPublicById: vi.fn(async (graphId) => {
      const row = [...store.values()].find(
        (entry) => entry.graphId === graphId && entry.visibility === "public",
      );
      if (!row) return null;
      return {
        graphId: row.graphId,
        title: row.title,
        revision: row.revision,
        graphVersion: row.graphVersion,
        visibility: "public",
        updatedAt: row.updatedAt,
        graph: row.graph,
      };
    }),
    save: vi.fn(async (input: SaveBranchingGraphInput) => {
      if (input.visibility === "public") {
        const collision = [...store.values()].find(
          (entry) =>
            entry.graphId === input.graphId
            && entry.visibility === "public"
            && entry.userId !== input.userId,
        );
        if (collision) throw new PublicGraphIdTakenError(input.graphId);
      }
      const key = keyOf(input.userId, input.graphId);
      const existing = store.get(key);
      if (input.expectedRevision === 0) {
        if (existing) return null;
      } else if (!existing || existing.revision !== input.expectedRevision) {
        return null;
      }
      const now = "2026-12-28T00:00:00.000Z";
      const next: BranchingGraphSnapshot & { userId: string } = {
        userId: input.userId,
        graphId: input.graphId,
        workId: input.workId,
        title: input.title,
        revision: existing ? existing.revision + 1 : 1,
        graphVersion: input.graphVersion,
        graphBytes: input.graphBytes,
        visibility: input.visibility,
        updatedAt: now,
        createdAt: existing?.createdAt ?? now,
        graph: input.graph,
      };
      store.set(key, next);
      const { userId: _u, ...snap } = next;
      return snap;
    }),
    deleteByUserAndId: vi.fn(async (userId, graphId) => store.delete(keyOf(userId, graphId))),
  };

  const service = new BranchingGraphService(repo);
  const controller = new BranchingGraphController(service);
  return { repo, service, controller };
}

describe("BranchingGraphController / Service 권한·충돌·공개 게이트", () => {
  it("미인증 사용자는 소유자 라우트(list/get/put/delete)에서 401로 차단된다", async () => {
    const { controller, repo } = createFixture();
    await expect(controller.listGraphs(undefined)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.getGraph("ep1", "   ")).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      controller.saveGraph("ep1", { title: "A", expectedRevision: 0, graph: validGraph() }, undefined),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.deleteGraph("ep1", undefined)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repo.listByUser).not.toHaveBeenCalled();
  });

  it("expectedRevision 0→1 생성, 1→2 갱신, 불일치 409 충돌 시 최신 저장본을 반환한다", async () => {
    const { controller } = createFixture();
    const graph = validGraph();
    const created = await controller.saveGraph(
      "ep1",
      { title: "옥상 갈림길", expectedRevision: 0, graph },
      "owner-a",
    );
    expect(created.revision).toBe(1);
    expect(created.graphVersion).toBe(computeBranchingNarrativeVersion(graph));

    const updated = await controller.saveGraph(
      "ep1",
      { title: "옥상 갈림길 수정", expectedRevision: 1, graph },
      "owner-a",
    );
    expect(updated.revision).toBe(2);

    await expect(
      controller.saveGraph("ep1", { title: "오래된 수정", expectedRevision: 1, graph }, "owner-a"),
    ).rejects.toMatchObject({
      constructor: ConflictException,
      response: expect.objectContaining({
        code: "branching_graph_revision_conflict",
        latest: expect.objectContaining({ revision: 2 }),
      }),
    });
  });

  it("비소유자는 GET/PUT/DELETE 모두 404를 받고 타인 데이터를 볼 수 없다", async () => {
    const { controller } = createFixture();
    await controller.saveGraph("ep1", { title: "A", expectedRevision: 0, graph: validGraph() }, "owner-a");
    await expect(controller.getGraph("ep1", "owner-b")).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      controller.saveGraph("ep1", { title: "침입", expectedRevision: 1, graph: validGraph() }, "owner-b"),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.deleteGraph("ep1", "owner-b")).rejects.toBeInstanceOf(NotFoundException);
    expect((await controller.listGraphs("owner-b")).length).toBe(0);
  });

  it("1 MiB 초과 본문은 413으로, 제어 문자 등 치명 오류는 비공개 저장에서도 400으로 거부한다", async () => {
    const { controller } = createFixture();
    const oversized: BranchingNarrativeGraph = {
      title: "과대",
      startNodeId: "start",
      cuts: Array.from({ length: 1000 }, (_, i) => ({ id: `c${i}`, caption: "가".repeat(400) })),
      nodes: [{ id: "start", kind: "start", title: "시작", cutIds: [], choices: [] }],
    };
    await expect(
      controller.saveGraph("big", { title: "과대", expectedRevision: 0, graph: oversized }, "owner-a"),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);

    const badControl = validGraph();
    await expect(
      controller.saveGraph(
        "ctrl",
        {
          title: "제어문자",
          expectedRevision: 0,
          graph: { ...badControl, title: "악성\u0000제목" },
        },
        "owner-a",
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("공개(public) 전환 시 오류 0건을 강제하고, 비인증 GET /public/:graphId 는 userId 없이 반환한다", async () => {
    const { controller } = createFixture();
    const unfinished: BranchingNarrativeGraph = {
      title: "미완성",
      startNodeId: "start",
      cuts: [],
      nodes: [{ id: "start", kind: "start", title: "시작만 있음", cutIds: [], choices: [] }],
    };

    // 비공개 초안 저장은 허용(치명 오류 없음)
    const draft = await controller.saveGraph(
      "story-pub",
      { title: "미완성", expectedRevision: 0, visibility: "private", graph: unfinished },
      "owner-a",
    );
    expect(draft.visibility).toBe("private");
    await expect(controller.getPublicGraph("story-pub")).rejects.toBeInstanceOf(NotFoundException);

    // 공개 전환은 오류 0건이 아니므로 거부
    await expect(
      controller.saveGraph(
        "story-pub",
        { title: "미완성", expectedRevision: 1, visibility: "public", graph: unfinished },
        "owner-a",
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    // 오류 0건으로 수정 후 공개 전환 성공 → 비인증 조회 가능, userId 미노출
    await controller.saveGraph(
      "story-pub",
      { title: "완성본", expectedRevision: 1, visibility: "public", graph: validGraph() },
      "owner-a",
    );
    const pub = await controller.getPublicGraph("story-pub");
    expect(pub.visibility).toBe("public");
    expect(pub.title).toBe("완성본");
    expect("userId" in pub).toBe(false);

    // 타 사용자가 같은 ID로 공개 시도하면 409 충돌
    await expect(
      controller.saveGraph(
        "story-pub",
        { title: "중복 공개", expectedRevision: 0, visibility: "public", graph: validGraph() },
        "owner-b",
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
