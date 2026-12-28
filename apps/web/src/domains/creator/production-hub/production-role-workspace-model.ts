import {
  BookOpenText, Building2, CalendarClock, ClipboardCheck, Languages,
  PaintBucket, PanelTopOpen, PenTool, ShieldCheck, Type, type LucideIcon,
} from "lucide-react";
import type {
  ProductionDepartmentKey, ProductionProjectAggregate,
  ProductionRoleWorkcell, ProductionTask, ProductionTaskStatus,
} from "@toonstudio/contracts/production";
import { getCurrentUiLocale } from "@/shared/lib/i18n-bilingual-copy";
import type { ProductionTone } from "./production-tone";
import { hubText } from "./production-hub-text";

export type ProductionRoleLens = "story" | "art" | "producer";
export type WorkspaceView = "workcells" | "pipeline" | "crew";
export type DepartmentFilter = "lens" | "all" | ProductionDepartmentKey;

const DATE_ONLY_OPTIONS: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
export const CLOSED_STATUSES = new Set<ProductionTaskStatus>(["done", "cancelled", "out-of-scope"]);
export const REVIEW_STATUSES = new Set<ProductionTaskStatus>([
  "internal-review",
  "external-review",
  "conditionally-approved",
]);
export const COMPLETED_DEPENDENCY_STATUSES = new Set<ProductionTaskStatus>(["approved", "done"]);
export const LENS_DEPARTMENTS: Readonly<Record<ProductionRoleLens, readonly ProductionDepartmentKey[]>> = Object.freeze({
  story: ["story", "storyboard", "lettering", "editorial"],
  art: ["storyboard", "line-art", "background", "color", "lettering"],
  producer: ["editorial", "production", "rights", "localization"],
});

export const LENS_LABELS: Readonly<Record<ProductionRoleLens, string>> = Object.freeze({
  story: "스토리 작가 관점",
  art: "작화팀 관점",
  producer: "PD·편집자 관점",
});

export const DEPARTMENT_ICONS: Readonly<Record<ProductionDepartmentKey, LucideIcon>> = Object.freeze({
  story: BookOpenText,
  storyboard: PanelTopOpen,
  "line-art": PenTool,
  background: Building2,
  color: PaintBucket,
  lettering: Type,
  localization: Languages,
  editorial: ClipboardCheck,
  production: CalendarClock,
  rights: ShieldCheck,
});

export const STATUS_LABELS: Readonly<Record<ProductionTaskStatus, string>> = Object.freeze({
  draft: "초안",
  "needs-input": "입력 필요",
  ready: "시작 가능",
  "in-progress": "작업 중",
  "internal-review": "내부 검수",
  "external-review": "외부 검수",
  "changes-requested": "수정 요청",
  "conditionally-approved": "조건부 승인",
  approved: "승인",
  done: "완료",
  blocked: "차단",
  paused: "일시 정지",
  cancelled: "취소",
  "out-of-scope": "범위 제외",
});
export const STATUS_COLUMNS: readonly {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly statuses: readonly ProductionTaskStatus[];
}[] = [
  { id: "queue", label: "준비·대기", description: "입력과 담당 배정", statuses: ["draft", "needs-input", "ready"] },
  { id: "working", label: "제작 중", description: "현재 손이 가는 작업", statuses: ["in-progress", "blocked", "paused", "changes-requested"] },
  { id: "review", label: "검수·승인", description: "역할별 검수 queue", statuses: ["internal-review", "external-review", "conditionally-approved"] },
  { id: "complete", label: "승인·완료", description: "다음 직군의 정본 입력", statuses: ["approved", "done"] },
];

export function formatDay(value: string | null): string {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(getCurrentUiLocale(), DATE_ONLY_OPTIONS).format(date) : hubText("기한 미정");
}

export function statusTone(status: ProductionTaskStatus): ProductionTone {
  if (status === "done" || status === "approved") return "success";
  if (status === "blocked" || status === "cancelled") return "danger";
  if (status === "changes-requested" || status === "paused" || status === "conditionally-approved") return "warning";
  if (status === "in-progress" || REVIEW_STATUSES.has(status)) return "accent";
  return "neutral";
}

export function healthTone(health: ProductionRoleWorkcell["health"]): ProductionTone {
  if (health === "healthy") return "success";
  if (health === "blocked" || health === "unfilled") return "danger";
  return "warning";
}

export function coverageLabel(coverage: ProductionRoleWorkcell["coverage"]): string {
  if (coverage === "covered") return "담당 있음";
  if (coverage === "lead-missing") return "리드 필요";
  if (coverage === "scheduled") return "충원 예정";
  return "미충원";
}


export function assignmentParty(
  aggregate: ProductionProjectAggregate,
  assignmentId: string,
) {
  const assignment = aggregate.assignments.find((entry) => entry.id === assignmentId) ?? null;
  const party = assignment
    ? aggregate.parties.find((entry) => entry.id === assignment.partyId) ?? null
    : null;
  return { assignment, party };
}

export function assignmentLabel(
  aggregate: ProductionProjectAggregate,
  assignmentId: string,
): string {
  return assignmentParty(aggregate, assignmentId).party?.publicDisplayName ?? assignmentId;
}

export function scopeLabel(task: ProductionTask): string {
  const episode = task.scope.kind === "episode"
    ? task.scope.id
    : task.scope.ancestors.find((entry) => entry.kind === "episode")?.id;
  return episode ?? `${task.scope.kind} · ${task.scope.id}`;
}

export function initials(value: string): string {
  return value.trim().slice(0, 1).toLocaleUpperCase("ko-KR") || "·";
}
