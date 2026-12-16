import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface SupportUsChannelCsvRow {
  id: string;
  title: string;
  summary: string;
  href: string;
}

export function parseSupportUsQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildSupportUsChannelsCsv(
  channels: readonly SupportUsChannelCsvRow[],
  principles: readonly string[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Category", "ID", "Title / Rule", "Detail", "Path"]
      : ["구분", "식별자", "경로명·원칙", "상세 안내", "이동 경로"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const ch of channels) {
    rows.push([
      escapeCsvCell(locale === "en" ? "Support Channel" : "후원·참여 경로"),
      escapeCsvCell(ch.id),
      escapeCsvCell(ch.title),
      escapeCsvCell(ch.summary),
      escapeCsvCell(ch.href),
    ]);
  }

  principles.forEach((rule, idx) => {
    rows.push([
      escapeCsvCell(locale === "en" ? "Boundary Principle" : "운영 경계 원칙"),
      escapeCsvCell(`rule-${idx + 1}`),
      escapeCsvCell(`#${idx + 1}`),
      escapeCsvCell(rule),
      escapeCsvCell("/support-us"),
    ]);
  });

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadSupportUsCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
