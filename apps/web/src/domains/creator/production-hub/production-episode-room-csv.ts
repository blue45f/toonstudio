import type {
  ChangeRequest,
  ClarificationThread,
} from "@toonstudio/core/production";

export type RedlineLayerId =
  | "anatomical-pose-fix"
  | "balloon-tail-lead"
  | "lighting-continuity";
export type HandoffGateId =
  | "zero-blocking-threads"
  | "pd-art-dual-signoff"
  | "emergency-hotfix-lane";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeEpisodeRoomCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseRedlineLayerParam(raw: string | null): RedlineLayerId {
  if (raw === "balloon-tail-lead" || raw === "lighting-continuity") {
    return raw;
  }
  return "anatomical-pose-fix";
}

export function parseHandoffGateParam(raw: string | null): HandoffGateId {
  if (raw === "pd-art-dual-signoff" || raw === "emergency-hotfix-lane") {
    return raw;
  }
  return "zero-blocking-threads";
}

export interface BuildEpisodeRoomCsvInput {
  readonly projectTitle: string;
  readonly episodeTitle: string;
  readonly episodeState: string;
  readonly readinessScore: number | null;
  readonly redlineLayer: RedlineLayerId;
  readonly handoffGate: HandoffGateId;
  readonly clarifications: readonly ClarificationThread[];
  readonly openChanges: readonly ChangeRequest[];
}

export function buildProductionEpisodeRoomCsv(
  input: BuildEpisodeRoomCsvInput,
): string {
  const header = [
    "구분",
    "작품명",
    "회차",
    "상태또는우선순위",
    "내용",
    "세부메타",
  ];
  const summaryRow = [
    "회차요약",
    input.projectTitle,
    input.episodeTitle,
    input.episodeState,
    `인계준비도:${input.readinessScore ?? "미산출"}`,
    `레드라인:${input.redlineLayer} / 게이트:${input.handoffGate}`,
  ];
  const clarificationRows = input.clarifications.map((item) => [
    "협업질문",
    input.projectTitle,
    input.episodeTitle,
    item.blocking ? `블로커(${item.status})` : item.status,
    item.question,
    item.answer ?? "",
  ]);
  const changeRows = input.openChanges.map((req) => [
    "변경요청",
    input.projectTitle,
    input.episodeTitle,
    req.status,
    req.reason,
    req.id,
  ]);
  const lines = [header, summaryRow, ...clarificationRows, ...changeRows].map(
    (cols) => cols.map(escapeEpisodeRoomCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEpisodeRoomCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
