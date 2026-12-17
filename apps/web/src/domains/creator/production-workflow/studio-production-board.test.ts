import { describe, expect, it } from "vitest";
import { buildProductionBoard } from "./studio-production-board";
import type {
  ProductionTask,
  ProductionWorkspace,
} from "./studio-production-workspace-runtime";

function task(overrides: Partial<ProductionTask>): ProductionTask {
  return {
    id: "task-1", title: "작업", owner: "", due: "", progress: 0,
    status: "todo", stage: "storyboard", hierarchyNodeId: "page-1",
    assigneeIds: [], reviewerIds: [], ...overrides,
  };
}

function workspace(): Pick<
  ProductionWorkspace,
  "tasks" | "hierarchy" | "roleAssignments" | "reviews" | "versions"
> {
  return {
    hierarchy: [
      { id: "ep-1", kind: "episode", parentId: null, title: "1화", order: 0, pageId: null },
      { id: "seq-1", kind: "sequence", parentId: "ep-1", title: "오프닝", order: 0, pageId: null },
      { id: "scene-1", kind: "scene", parentId: "seq-1", title: "골목", order: 0, pageId: null },
      { id: "page-1", kind: "page", parentId: "scene-1", title: "컷 1", order: 0, pageId: "p1" },
      { id: "page-2", kind: "page", parentId: "scene-1", title: "컷 2", order: 1, pageId: "p2" },
    ],
    roleAssignments: [
      { id: "assign-line", memberId: "user-line", displayName: "선화 담당", roles: ["lineart"], hierarchyNodeId: null },
      { id: "assign-review", memberId: "user-review", displayName: "검토 담당", roles: ["reviewer"], hierarchyNodeId: null },
    ],
    tasks: [
      task({ id: "t-board", stage: "storyboard", status: "done" }),
      task({
        id: "t-line", stage: "lineart", status: "blocked", due: "2026-12-10",
        assigneeIds: ["assign-line"], reviewerIds: ["assign-review"],
        blockedReason: "배경 확정 대기",
        reviewRef: {
          subject: {
            schemaVersion: 1, projectId: "project-1", workId: "work-1",
            artifactId: "artifact-1", reviewId: "review-1", revisionId: "rev-7",
            rootGraphHash: "a".repeat(64),
          },
          commentId: "comment-1", handoffId: null,
        },
      }),
      task({ id: "t-color", stage: "color-background", status: "doing", hierarchyNodeId: "page-2" }),
      task({ id: "t-script", stage: "script", status: "doing", hierarchyNodeId: "ep-1" }),
      task({ id: "t-review", stage: "review", status: "doing", hierarchyNodeId: "ep-1" }),
    ],
    reviews: [{
      id: "issue-1", title: "승인 필요", assignee: "", severity: "major",
      status: "open", hierarchyNodeId: "ep-1", approvalRequired: true,
    }],
    versions: [{
      id: "version-1", name: "12월 16일 스냅샷", createdAt: "2026-12-16T00:00:00.000Z",
      tasks: [task({ id: "t-color" })], reviews: [],
    }],
  };
}

describe("회차→컷→공정 보드", () => {
  it("컷 행과 다섯 공정 셀에 담당자·검토자·버전을 싣는다", () => {
    const board = buildProductionBoard(workspace(), "2026-12-17");
    const episode = board.episodes[0];
    expect(episode?.title).toBe("1화");
    const cut1 = episode?.cuts.find((cut) => cut.cutId === "page-1");
    const lineart = cut1?.cells.find((cell) => cell.process === "lineart");
    expect(lineart?.tasks[0]).toMatchObject({
      assigneeNames: ["선화 담당"], reviewerNames: ["검토 담당"],
      versionLabel: "rev-7", overdue: true,
    });
    expect(lineart?.approval).toBe("changes-needed");
    const cut2 = episode?.cuts.find((cut) => cut.cutId === "page-2");
    expect(
      cut2?.cells.find((cell) => cell.process === "color")?.tasks[0]?.versionLabel,
    ).toBe("12월 16일 스냅샷");
  });

  it("작업 완료만으로 승인이라 하지 않고 병목을 실측으로 고른다", () => {
    const board = buildProductionBoard(workspace(), "2026-12-17");
    expect(board.episodes[0]?.approval).toBe("changes-needed");
    expect(board.bottleneck?.process).toBe("lineart");
    expect(board.otherStageTaskCount).toBe(1);
    expect(board.assigneeLoad).toContainEqual({
      name: "선화 담당", openCount: 1, blockedCount: 1,
    });
  });
});
