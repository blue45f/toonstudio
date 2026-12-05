import type { CommerceOrderPublicEntry } from "@toonstudio/core/commerce";

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildMarketOrdersCsv(
  rows: readonly CommerceOrderPublicEntry[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["주문번호", "소재 ID", "소재명", "상태", "결제수단", "결제금액(KRW)", "환불반영금액(KRW)", "승인시각", "취소시각", "영수증 URL"]
    : ["Order ID", "Product ID", "Product Name", "Status", "Method", "Amount(KRW)", "Net Balance(KRW)", "Approved At", "Canceled At", "Receipt URL"];
  const body = rows.map((order) =>
    [
      order.orderId,
      order.productId,
      order.productName,
      order.status,
      order.method,
      order.amount,
      order.balanceAmount ?? "",
      order.approvedAt ?? "",
      order.canceledAt ?? "",
      order.receiptUrl ?? "",
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
