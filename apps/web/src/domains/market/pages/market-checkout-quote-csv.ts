import { escapeCsvCell } from "@/shared/lib/csv";

export interface CheckoutQuoteCsvInput {
  exportedAt: string;
  resourceId: string;
  resourceName: string;
  publisherName: string;
  resourceVersion: string;
  license: string;
  operationMode: string;
  amount: number;
  currency: string;
  orderId: string;
  paymentStatus: "quoted" | "ready" | "completed";
  receiptUrl: string;
}

export function escapeCheckoutCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildCheckoutQuoteCsv(input: CheckoutQuoteCsvInput): string {
  const rows: string[][] = [
    ["field", "value"],
    ["exportedAt", input.exportedAt],
    ["resourceId", input.resourceId],
    ["resourceName", input.resourceName],
    ["publisherName", input.publisherName],
    ["resourceVersion", input.resourceVersion],
    ["license", input.license],
    ["operationMode", input.operationMode],
    ["amount", String(input.amount)],
    ["currency", input.currency],
    ["orderId", input.orderId],
    ["paymentStatus", input.paymentStatus],
    ["receiptUrl", input.receiptUrl],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeCheckoutCsvCell).join(",")).join("\r\n")}`;
}
