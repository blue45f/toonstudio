import type { EngineeringStatus, LocalizedText } from "./engineering-story-content";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface PlaybookDossierExportItem {
  readonly id: string;
  readonly status: EngineeringStatus;
  readonly title: LocalizedText;
  readonly question: LocalizedText;
  readonly background: LocalizedText;
  readonly evidence: readonly string[];
}

export function escapeEngineeringPlaybookCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildEngineeringPlaybookCsv(
  dossiers: readonly PlaybookDossierExportItem[],
  locale: string,
): string {
  const header =
    locale === "en"
      ? ["Order", "ID", "Status", "Title", "CoreQuestion", "Background", "EvidenceCount"]
      : ["순번", "식별자", "상태", "결정제목", "핵심질문", "배경요약", "근거파일수"];

  const rows = dossiers.map((item, idx) => [
    String(idx + 1),
    item.id,
    item.status,
    locale === "en" ? item.title.en : item.title.ko,
    locale === "en" ? item.question.en : item.question.ko,
    locale === "en" ? item.background.en : item.background.ko,
    String(item.evidence.length),
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringPlaybookCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringPlaybookCsv(
  dossiers: readonly PlaybookDossierExportItem[],
  locale: string,
  filename = "toonstudio-engineering-playbook.csv",
): void {
  const csv = buildEngineeringPlaybookCsv(dossiers, locale);
  downloadCsvFile(filename, csv);
}
