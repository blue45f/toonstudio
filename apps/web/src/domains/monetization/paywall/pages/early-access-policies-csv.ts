import { resolvePreviewCutCount, type EarlyAccessPolicy } from "../models/paywall-model";

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildEarlyAccessPoliciesCsv(
  rows: readonly EarlyAccessPolicy[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["작품 ID", "작품명", "선공개 일수", "무료 미리보기 컷 수", "활성 상태"]
    : ["Title ID", "Title Name", "Holdback Days", "Free Preview Cuts", "Status"];
  const body = rows.map((policy) =>
    [
      policy.titleId,
      policy.titleName,
      policy.earlyAccessDays,
      resolvePreviewCutCount(policy),
      policy.enabled ? (isKo ? "활성" : "Enabled") : (isKo ? "일시중지" : "Disabled"),
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
