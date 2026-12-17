/**
 * 시각 기획 워크스페이스의 리비전 계산과 상태 표시 규칙.
 * 본체(ProductionVisualPlanningWorkspace)는 화면 조립만 맡는다.
 */
import type {
  CutPlan,
  EpisodePlan,
  PlanningDocumentStatus,
  ScenePlan,
} from "@toonstudio/contracts/production";

export const STATUS_LABELS: Readonly<Record<PlanningDocumentStatus, string>> = {
  draft: "초안",
  review: "검토",
  approved: "승인",
  locked: "잠금",
  superseded: "이전본",
  archived: "보관",
};

export const EDITABLE_CLASS =
  "min-h-11 w-full rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-fg outline-none transition-colors hover:border-line hover:bg-raised focus:border-accent/50 focus:bg-panel disabled:cursor-not-allowed disabled:opacity-60";

export function latestProjection<T extends { readonly revision: number }>(
  values: readonly T[],
  keyOf: (value: T) => string,
): readonly T[] {
  const current = new Map<string, T>();
  for (const value of values) {
    const key = keyOf(value);
    const previous = current.get(key);
    if (!previous || value.revision > previous.revision) current.set(key, value);
  }
  return [...current.values()];
}

function nextRevisionId(id: string, revision: number): string {
  if (/-r\d+$/u.test(id)) return id.replace(/-r\d+$/u, `-r${revision}`);
  return `${id}-r${revision}`;
}

export function isCanonicalStatus(status: PlanningDocumentStatus): boolean {
  return status === "approved" || status === "locked";
}

type PlanningRevision = {
  readonly id: string;
  readonly revision: number;
  readonly status: PlanningDocumentStatus;
  readonly approvedByAssignmentIds: readonly string[];
  readonly createdAt: string;
};

function nextRevision<T extends PlanningRevision>(current: T, patch: Partial<T>): T {
  const fork = isCanonicalStatus(current.status);
  const revision = current.revision + 1;
  return {
    ...current,
    ...patch,
    id: fork ? nextRevisionId(current.id, revision) : current.id,
    revision,
    status: fork ? "draft" : current.status,
    approvedByAssignmentIds: fork ? [] : current.approvedByAssignmentIds,
    createdAt: new Date().toISOString(),
  };
}

export function nextEpisodeRevision(current: EpisodePlan, patch: Partial<EpisodePlan>): EpisodePlan {
  return nextRevision(current, patch);
}

export function nextSceneRevision(current: ScenePlan, patch: Partial<ScenePlan>): ScenePlan {
  return nextRevision(current, patch);
}

export function nextCutRevision(current: CutPlan, patch: Partial<CutPlan>): CutPlan {
  return nextRevision(current, patch);
}

export function statusTone(status: PlanningDocumentStatus): string {
  if (status === "locked" || status === "approved") return "border-good/30 bg-good/10 text-good";
  if (status === "review") return "border-warn/30 bg-warn/10 text-warn";
  if (status === "superseded" || status === "archived") return "border-line bg-raised text-fg-3";
  return "border-accent/30 bg-accent-soft text-accent";
}

