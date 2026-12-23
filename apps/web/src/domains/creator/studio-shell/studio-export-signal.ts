import type { StudioExportPreflightResult } from "../export/export-preflight";
import type { ExportPreflightGrade, ExportPreflightItem, ExportPreflightReport } from "../export/studio-export-preflight-report";
import type { StudioExportProjectFacts } from "./StudioExportAssetFacts";

export interface StudioExportSignal {
  readonly grade: ExportPreflightGrade;
  readonly counts: Readonly<Record<ExportPreflightGrade, number>>;
  /** 보고서 항목. 마지막 검사가 더 무겁게 본 항목은 그 등급으로 올려 앞에 둔다. */
  readonly items: readonly ExportPreflightItem[];
}

const RANK: Readonly<Record<ExportPreflightGrade, number>> = { pass: 0, warn: 1, blocked: 2 };

/** 저장된 검사와 지금 화면의 보고서가 같은 문제를 가리키는 짝. 한 문제를 두 번 세지 않는다. */
const LIVE_CHECK_BY_FINDING: Readonly<Record<string, string>> = {
  format: "spec:format",
  "width-exact": "spec:width",
  "width-max": "spec:width",
  "segment-height": "spec:slice-length",
  "segment-invalid": "spec:slice-length",
  "file-size": "spec:file-size",
  "text-size": "phone:text",
  "rights-blocked": "fact:rights",
  "rights-warning": "fact:missing",
  localization: "fact:localization",
  "unresolved-comments": "fact:review",
};

/**
 * 규격 보고서, 작품 상태, 마지막 검사 결과를 신호등 하나로 모은다.
 * 같은 문제는 더 무거운 쪽으로 한 번만 세고, 지금 풀린 문제는 예전 검사에 남아 있어도 세지 않는다.
 */
export function studioExportSignal({ report, result, facts, requireRights }: {
  /** 크기가 0 이하라 보고서를 만들지 못하면 null. 그대로는 내보낼 수 없다. */
  readonly report: ExportPreflightReport | null;
  readonly result: StudioExportPreflightResult | null;
  readonly facts: StudioExportProjectFacts;
  readonly requireRights: boolean;
}): StudioExportSignal {
  const checks = new Map<string, ExportPreflightGrade>();
  if (report) for (const item of report.items) checks.set(item.id, item.grade);
  else checks.set("spec:size", "blocked");
  if (facts.blockedAssets > 0) checks.set("fact:rights", requireRights ? "blocked" : "warn");
  if (facts.warningAssets > 0) checks.set("fact:missing", "warn");
  if (facts.localization > 0) checks.set("fact:localization", "blocked");
  if (facts.comments > 0) checks.set("fact:review", "warn");

  for (const finding of result?.findings ?? []) {
    if (finding.severity !== "error" && finding.severity !== "warning") continue;
    const grade = finding.severity === "error" ? "blocked" : "warn";
    const liveId = finding.code === "ai-disclosure"
      ? [...checks.keys()].find((id) => id.startsWith("provenance:"))
      : LIVE_CHECK_BY_FINDING[finding.code];
    if (!liveId) {
      checks.set(`finding:${finding.code}`, grade);
      continue;
    }
    const live = checks.get(liveId);
    if (live && live !== "pass" && RANK[grade] > RANK[live]) checks.set(liveId, grade);
  }

  const counts: Record<ExportPreflightGrade, number> = { pass: 0, warn: 0, blocked: 0 };
  for (const grade of checks.values()) counts[grade] += 1;
  const items = (report?.items ?? [])
    .map((item) => ({ ...item, grade: checks.get(item.id) ?? item.grade }))
    .sort((a, b) => RANK[b.grade] - RANK[a.grade]);
  return { items, grade: counts.blocked > 0 ? "blocked" : counts.warn > 0 ? "warn" : "pass", counts };
}
