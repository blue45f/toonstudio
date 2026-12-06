import {
  COLLABORATION_MODES,
  COLLABORATION_PAY,
  COLLABORATION_ROLES,
  COLLABORATION_STATUS,
  COLLABORATION_TYPES,
  collaborationBudget,
} from "../../../../../packages/core/src/collaboration";

import type { CollaborationPost } from "../../../../../packages/core/src/collaboration";

export function escapeCollaborationCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 공고 핵심 계약 조건과 마감·보수 기준을 스프레드시트 검토용 UTF-8 BOM CSV로 직렬화한다. */
export function buildCollaborationPostSpecCsv(post: CollaborationPost): string {
  const effectiveStatus = post.status === "open" && post.expired ? "closed" : post.status;
  const rows: string[][] = [
    ["field", "value"],
    ["id", post.id],
    ["title", post.title],
    ["authorName", post.author.name],
    ["type", `${ post.type } (${COLLABORATION_TYPES[post.type]})`],
    ["role", `${ post.role } (${COLLABORATION_ROLES[post.role]})`],
    ["status", `${ effectiveStatus } (${COLLABORATION_STATUS[effectiveStatus]})`],
    ["budgetSummary", collaborationBudget(post)],
    ["payType", `${ post.payType } (${COLLABORATION_PAY[post.payType]})`],
    ["workMode", `${ post.workMode } (${COLLABORATION_MODES[post.workMode]})`],
    ["location", post.details.location || "remote"],
    ["deadline", post.details.deadline || "always-open"],
    ["genre", post.details.genre || ""],
    ["tools", post.details.tools.join(" | ")],
    ["portfolioUrl", post.details.portfolioUrl || ""],
    ["deliverables", post.details.deliverables],
    ["compensation", post.details.compensation],
    ["terms", post.details.terms],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeCollaborationCsvCell).join(",")).join("\r\n")}`;
}
