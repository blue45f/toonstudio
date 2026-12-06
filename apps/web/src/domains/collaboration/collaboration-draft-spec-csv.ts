import {
  COLLABORATION_MODES,
  COLLABORATION_ROLES,
} from "../../../../../packages/core/src/collaboration";

import type {
  CollaborationInput,
  CollaborationMode,
  CollaborationRole,
} from "../../../../../packages/core/src/collaboration";

function isCollaborationRole(raw: string | null): raw is CollaborationRole {
  return Boolean(raw && Object.prototype.hasOwnProperty.call(COLLABORATION_ROLES, raw));
}

function isCollaborationMode(raw: string | null): raw is CollaborationMode {
  return Boolean(raw && Object.prototype.hasOwnProperty.call(COLLABORATION_MODES, raw));
}

/** 저장된 초안이나 템플릿이 없을 때 URL 쿼리(?role=&workMode=)로 기본 작업 분야·방식을 안전하게 채운다. */
export function applyCollaborationQueryPrefill(
  base: CollaborationInput,
  searchParams: URLSearchParams,
): CollaborationInput {
  const roleParam = searchParams.get("role");
  const modeParam = searchParams.get("workMode");
  const nextRole = isCollaborationRole(roleParam) ? roleParam : base.role;
  const nextMode = isCollaborationMode(modeParam) ? modeParam : base.workMode;
  if (nextRole === base.role && nextMode === base.workMode) return base;
  return {
    ...base,
    role: nextRole,
    workMode: nextMode,
  };
}

export function escapeCollaborationDraftCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 작성 중인 협업 공고 초안 또는 예시 양식을 팀 검토용 UTF-8 BOM CSV로 내보낸다. */
export function buildCollaborationDraftSpecCsv(input: CollaborationInput): string {
  const normalizedTools = input.details.tools.map((tool) => tool.trim()).filter(Boolean);
  const rows: string[][] = [
    ["field", "value"],
    ["title", input.title],
    ["type", input.type],
    ["role", input.role],
    ["payType", input.payType],
    ["budgetUnit", input.details.budgetUnit],
    ["budgetMin", input.details.budgetMin === null ? "" : String(input.details.budgetMin)],
    ["budgetMax", input.details.budgetMax === null ? "" : String(input.details.budgetMax)],
    ["workMode", input.workMode],
    ["location", input.details.location],
    ["deadline", input.details.deadline || "always-open"],
    ["genre", input.details.genre],
    ["tools", normalizedTools.join(" | ")],
    ["deliverables", input.details.deliverables],
    ["compensation", input.details.compensation],
    ["terms", input.details.terms],
    ["portfolioUrl", input.details.portfolioUrl],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeCollaborationDraftCsvCell).join(",")).join("\r\n")}`;
}
