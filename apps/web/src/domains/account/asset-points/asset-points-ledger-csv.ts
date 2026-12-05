import type { AssetPointEvent } from "./asset-points-ledger";
import { assetPointEarnRule } from "./asset-points-policy";

function escapeCsvCell(value: string | number): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function formatAssetPointEventLabel(
  event: AssetPointEvent,
  t: (ko: string, en: string) => string,
): string {
  if (event.kind === "earn") {
    const rule = event.activityKey ? assetPointEarnRule(event.activityKey) : null;
    return rule ? t(rule.labelKo, rule.labelEn) : t("활동 보상", "Activity reward");
  }
  if (event.kind === "spend") {
    return t(`소재 구매 · ${event.resourceName ?? event.resourceId ?? ""}`, `Asset purchase · ${event.resourceName ?? event.resourceId ?? ""}`);
  }
  return t(`구매 취소 환불 · ${event.resourceName ?? ""}`, `Purchase refund · ${event.resourceName ?? ""}`);
}

export function buildAssetPointsLedgerCsv(
  rows: readonly AssetPointEvent[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["이벤트 ID", "구분", "포인트 증감", "내용", "발생 시각", "만료 시각"]
    : ["Event ID", "Kind", "Delta(P)", "Label", "Occurred At", "Expires At"];
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const body = rows.map((event) =>
    [
      event.id,
      event.kind,
      event.kind === "spend" ? -event.amount : event.amount,
      formatAssetPointEventLabel(event, pick),
      event.occurredAt,
      event.expiresAt ?? "",
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
