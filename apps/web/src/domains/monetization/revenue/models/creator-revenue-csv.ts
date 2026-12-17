import { sharePercent } from "../components/revenue-source-presentation";
import type { MonthlyRevenue, RevenueSourceSummary } from "./revenue-model";
import { escapeCsvCell } from "@/shared/lib/csv";

export type RevenuePeriodKey = "month" | "3m" | "6m";

export function buildCreatorRevenueCsv(params: {
  readonly periodKey: RevenuePeriodKey;
  readonly totalAmount: number;
  readonly netKrw: number;
  readonly sources: readonly RevenueSourceSummary[];
  readonly monthly: readonly MonthlyRevenue[];
  readonly isKo: boolean;
}): string {
  const { periodKey, totalAmount, netKrw, sources, monthly, isKo } = params;
  const header = isKo
    ? ["구분", "항목", "금액(KRW)", "건수·비중"]
    : ["Section", "Item", "Amount(KRW)", "Count / Share"];
  const rows: string[][] = [
    [
      isKo ? "고지" : "Notice",
      isKo
        ? "기기 기록 기준 참고 수치예요. 정산이 연결되지 않아 실제 입금·지급과 무관해요."
        : "Reference figures from device records. Settlement is not connected; no actual payment.",
      "",
      "",
    ],
    [isKo ? "기간 합계" : "Period Gross", periodKey, String(totalAmount), "100%"],
    [isKo ? "정산 예상액" : "Estimated Net", periodKey, String(netKrw), ""],
    ...sources.map((bucket) => [
      isKo ? "수익원" : "Source",
      bucket.sourceId,
      String(bucket.amount),
      `${bucket.count} (${sharePercent(bucket.amount, totalAmount)}%)`,
    ]),
    ...monthly.map((m) => [
      isKo ? "월별 추이" : "Monthly Trend",
      m.month,
      String(m.amount),
      "",
    ]),
  ];
  return `\uFEFF${[header, ...rows]
    .map((row) => row.map(escapeCsvCell).join(","))
    .join("\r\n")}`;
}
