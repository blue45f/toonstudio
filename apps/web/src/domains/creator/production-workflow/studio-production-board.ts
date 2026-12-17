/**
 * 회차→컷→공정 제작 보드 도출.
 *
 * 기존 제작 작업(ProductionTask)과 위계(회차·시퀀스·장면·페이지)를 읽어
 * 콘티·선화·채색·식자·검토 다섯 공정으로 접는다. 페이지 노드는 컷 단위
 * 행으로, 회차에 직접 붙은 작업은 회차 공통 행으로 보여 준다.
 *
 * 원칙:
 * - 작업 완료(done)와 원고 승인은 다르다. 승인 상태는 승인 단계 작업과
 *   승인 필요 검수 이슈로만 판정하고, 완료만으로 승인이라 하지 않는다.
 * - 다섯 공정에 들지 않는 단계 작업은 숨기지 않고 개수로 드러낸다.
 * - 병목은 실측 개수(막힘·기한 지남·미배정·진행 중)로만 고른다.
 */
import type {
  ProductionHierarchyNode,
  ProductionReviewIssue,
  ProductionRoleAssignment,
  ProductionStage,
  ProductionTask,
  ProductionWorkspace,
} from "./studio-production-workspace-runtime";

export const PRODUCTION_BOARD_PROCESSES = [
  "storyboard",
  "lineart",
  "color",
  "lettering",
  "review",
] as const;
export type ProductionBoardProcess =
  (typeof PRODUCTION_BOARD_PROCESSES)[number];

export const PRODUCTION_BOARD_PROCESS_LABELS: Readonly<
  Record<ProductionBoardProcess, string>
> = {
  storyboard: "콘티",
  lineart: "선화",
  color: "채색",
  lettering: "식자",
  review: "검토",
};

const PROCESS_BY_STAGE: Readonly<
  Partial<Record<ProductionStage, ProductionBoardProcess>>
> = {
  storyboard: "storyboard",
  "storyboard-approved": "storyboard",
  rough: "lineart",
  lineart: "lineart",
  "color-background": "color",
  lettering: "lettering",
  review: "review",
};

export type ProductionApprovalState =
  | "approved"
  | "in-review"
  | "changes-needed"
  | "not-approved";

export const PRODUCTION_APPROVAL_LABELS: Readonly<
  Record<ProductionApprovalState, string>
> = {
  approved: "승인됨",
  "in-review": "검토 중",
  "changes-needed": "확인 필요",
  "not-approved": "미승인",
};

export interface ProductionBoardTask {
  readonly task: ProductionTask;
  readonly assigneeNames: readonly string[];
  readonly reviewerNames: readonly string[];
  /** 고정 검수본 버전 id. 없으면 이 작업이 담긴 최신 스냅샷 이름, 둘 다 없으면 null. */
  readonly versionLabel: string | null;
  readonly overdue: boolean;
}

export interface ProductionBoardCell {
  readonly process: ProductionBoardProcess;
  readonly tasks: readonly ProductionBoardTask[];
  readonly approval: ProductionApprovalState;
}

export interface ProductionBoardCutRow {
  /** 페이지(컷) 노드 id. 회차 공통 행이면 null. */
  readonly cutId: string | null;
  readonly title: string;
  readonly cells: readonly ProductionBoardCell[];
}

export interface ProductionBoardEpisode {
  readonly episodeId: string | null;
  readonly title: string;
  readonly cuts: readonly ProductionBoardCutRow[];
  readonly approval: ProductionApprovalState;
}

export interface ProductionProcessBottleneck {
  readonly process: ProductionBoardProcess;
  readonly openCount: number;
  readonly doingCount: number;
  readonly blockedCount: number;
  readonly overdueCount: number;
  readonly unassignedCount: number;
  readonly score: number;
}

export interface ProductionBoard {
  readonly episodes: readonly ProductionBoardEpisode[];
  readonly processes: readonly ProductionProcessBottleneck[];
  /** 점수가 가장 높은 공정. 열린 작업이 없으면 null. */
  readonly bottleneck: ProductionProcessBottleneck | null;
  /** 다섯 공정 밖에 있는 작업 수(기획·대본·게시 등). */
  readonly otherStageTaskCount: number;
  readonly assigneeLoad: readonly {
    readonly name: string;
    readonly openCount: number;
    readonly blockedCount: number;
  }[];
}

function approvalOf(
  tasks: readonly ProductionTask[],
  issues: readonly ProductionReviewIssue[],
): ProductionApprovalState {
  if (
    tasks.some(
      (task) => task.stage === "approved" || task.stage === "publishing",
    )
  ) {
    return "approved";
  }
  if (
    tasks.some((task) => task.status === "blocked") ||
    issues.some((issue) => issue.status === "open" && issue.severity === "blocker")
  ) {
    return "changes-needed";
  }
  if (
    tasks.some((task) => task.stage === "review" && task.status !== "done") ||
    issues.some((issue) => issue.status === "open" && issue.approvalRequired)
  ) {
    return "in-review";
  }
  return "not-approved";
}

export function buildProductionBoard(
  workspace: Pick<
    ProductionWorkspace,
    "tasks" | "hierarchy" | "roleAssignments" | "reviews" | "versions"
  >,
  today: string,
): ProductionBoard {
  const nodeById = new Map(
    workspace.hierarchy.map((node) => [node.id, node] as const),
  );
  const nameByAssignment = new Map(
    workspace.roleAssignments.map(
      (assignment: ProductionRoleAssignment) =>
        [assignment.id, assignment.displayName] as const,
    ),
  );
  const versionLabelByTask = new Map<string, string>();
  for (const version of workspace.versions) {
    for (const task of version.tasks) {
      if (!versionLabelByTask.has(task.id)) {
        versionLabelByTask.set(task.id, version.name);
      }
    }
  }

  const ancestorOfKind = (
    nodeId: string | null | undefined,
    kind: ProductionHierarchyNode["kind"],
  ): ProductionHierarchyNode | null => {
    let cursor = nodeId ?? null;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      const node = nodeById.get(cursor);
      if (!node) return null;
      if (node.kind === kind) return node;
      cursor = node.parentId;
    }
    return null;
  };

  const boardTask = (task: ProductionTask): ProductionBoardTask =>
    Object.freeze({
      task,
      assigneeNames: Object.freeze(
        (task.assigneeIds ?? [])
          .map((id) => nameByAssignment.get(id))
          .filter((name): name is string => Boolean(name)),
      ),
      reviewerNames: Object.freeze(
        (task.reviewerIds ?? [])
          .map((id) => nameByAssignment.get(id))
          .filter((name): name is string => Boolean(name)),
      ),
      versionLabel:
        task.reviewRef?.subject.revisionId ??
        versionLabelByTask.get(task.id) ??
        null,
      overdue:
        task.status !== "done" && Boolean(task.due) && task.due < today,
    });

  const episodeNodes = [...workspace.hierarchy]
    .filter((node) => node.kind === "episode")
    .sort((a, b) => a.order - b.order);
  const pageNodes = [...workspace.hierarchy]
    .filter((node) => node.kind === "page")
    .sort((a, b) => a.order - b.order);

  type MutableCut = {
    cutId: string | null;
    title: string;
    byProcess: Map<ProductionBoardProcess, ProductionTask[]>;
    tasks: ProductionTask[];
  };
  const episodes = new Map<
    string,
    { episodeId: string | null; title: string; cuts: Map<string, MutableCut> }
  >();
  const ensureEpisode = (episode: ProductionHierarchyNode | null) => {
    const key = episode?.id ?? "__unassigned__";
    let entry = episodes.get(key);
    if (!entry) {
      entry = {
        episodeId: episode?.id ?? null,
        title: episode?.title ?? "회차 연결 필요",
        cuts: new Map(),
      };
      episodes.set(key, entry);
    }
    return entry;
  };
  for (const episode of episodeNodes) ensureEpisode(episode);
  for (const page of pageNodes) {
    const episode = ancestorOfKind(page.id, "episode");
    if (!episode) continue;
    ensureEpisode(episode).cuts.set(page.id, {
      cutId: page.id,
      title: page.title,
      byProcess: new Map(),
      tasks: [],
    });
  }

  let otherStageTaskCount = 0;
  const processTasks = new Map<ProductionBoardProcess, ProductionTask[]>(
    PRODUCTION_BOARD_PROCESSES.map((process) => [process, []]),
  );
  for (const task of workspace.tasks) {
    const process = task.stage ? PROCESS_BY_STAGE[task.stage] : undefined;
    if (!process) {
      otherStageTaskCount += 1;
      continue;
    }
    processTasks.get(process)?.push(task);
    const episode = ancestorOfKind(task.hierarchyNodeId, "episode");
    const page = ancestorOfKind(task.hierarchyNodeId, "page");
    const entry = ensureEpisode(episode);
    const cutKey = page?.id ?? "__episode__";
    let cut = entry.cuts.get(cutKey);
    if (!cut) {
      cut = {
        cutId: page?.id ?? null,
        title: page?.title ?? "회차 공통",
        byProcess: new Map(),
        tasks: [],
      };
      entry.cuts.set(cutKey, cut);
    }
    cut.tasks.push(task);
    const list = cut.byProcess.get(process) ?? [];
    list.push(task);
    cut.byProcess.set(process, list);
  }

  const issuesFor = (
    episodeId: string | null,
    cutId: string | null,
  ): readonly ProductionReviewIssue[] =>
    workspace.reviews.filter((issue) => {
      if (cutId) return ancestorOfKind(issue.hierarchyNodeId, "page")?.id === cutId;
      if (episodeId) {
        return ancestorOfKind(issue.hierarchyNodeId, "episode")?.id === episodeId;
      }
      return !ancestorOfKind(issue.hierarchyNodeId, "episode");
    });

  const boardEpisodes: ProductionBoardEpisode[] = [...episodes.values()]
    .filter((entry) => entry.cuts.size > 0 || entry.episodeId !== null)
    .map((entry) => {
      const cuts: ProductionBoardCutRow[] = [...entry.cuts.values()].map(
        (cut) =>
          Object.freeze({
            cutId: cut.cutId,
            title: cut.title,
            cells: Object.freeze(
              PRODUCTION_BOARD_PROCESSES.map((process) => {
                const tasks = cut.byProcess.get(process) ?? [];
                return Object.freeze({
                  process,
                  tasks: Object.freeze(tasks.map(boardTask)),
                  approval: approvalOf(
                    tasks,
                    cut.cutId ? issuesFor(entry.episodeId, cut.cutId) : [],
                  ),
                });
              }),
            ),
          }),
      );
      const episodeTasks = [...entry.cuts.values()].flatMap((cut) => cut.tasks);
      return Object.freeze({
        episodeId: entry.episodeId,
        title: entry.title,
        cuts: Object.freeze(cuts),
        approval: approvalOf(episodeTasks, issuesFor(entry.episodeId, null)),
      });
    });

  const processes: ProductionProcessBottleneck[] =
    PRODUCTION_BOARD_PROCESSES.map((process) => {
      const tasks = processTasks.get(process) ?? [];
      const open = tasks.filter((task) => task.status !== "done");
      const blockedCount = open.filter((task) => task.status === "blocked").length;
      const overdueCount = open.filter(
        (task) => Boolean(task.due) && task.due < today,
      ).length;
      const unassignedCount = open.filter(
        (task) =>
          (task.assigneeIds ?? []).length === 0 && !task.owner.trim(),
      ).length;
      const doingCount = open.filter((task) => task.status === "doing").length;
      return Object.freeze({
        process,
        openCount: open.length,
        doingCount,
        blockedCount,
        overdueCount,
        unassignedCount,
        score: blockedCount * 3 + overdueCount * 2 + unassignedCount + doingCount,
      });
    });
  const bottleneck =
    processes
      .filter((entry) => entry.openCount > 0)
      .sort((a, b) => b.score - a.score || b.openCount - a.openCount)[0] ?? null;

  const load = new Map<string, { openCount: number; blockedCount: number }>();
  for (const task of workspace.tasks) {
    if (task.status === "done") continue;
    const names = (task.assigneeIds ?? [])
      .map((id) => nameByAssignment.get(id))
      .filter((name): name is string => Boolean(name));
    for (const name of names.length > 0 ? names : task.owner.trim() ? [task.owner.trim()] : []) {
      const entry = load.get(name) ?? { openCount: 0, blockedCount: 0 };
      entry.openCount += 1;
      if (task.status === "blocked") entry.blockedCount += 1;
      load.set(name, entry);
    }
  }

  return Object.freeze({
    episodes: Object.freeze(boardEpisodes),
    processes: Object.freeze(processes),
    bottleneck,
    otherStageTaskCount,
    assigneeLoad: Object.freeze(
      [...load.entries()]
        .map(([name, entry]) => Object.freeze({ name, ...entry }))
        .sort((a, b) => b.openCount - a.openCount || a.name.localeCompare(b.name)),
    ),
  });
}
