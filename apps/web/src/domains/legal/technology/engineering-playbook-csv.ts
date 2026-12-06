import type { EngineeringStatus, LocalizedText } from "./engineering-story-content";

export interface PlaybookDossierExportItem {
  readonly id: string;
  readonly status: EngineeringStatus;
  readonly title: LocalizedText;
  readonly question: LocalizedText;
  readonly background: LocalizedText;
  readonly evidence: readonly string[];
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringPlaybookCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringPlaybookCsv(
  dossiers: readonly PlaybookDossierExportItem[],
  locale: "ko" | "en",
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
  locale: "ko" | "en",
  filename = "toonstudio-engineering-playbook.csv",
): void {
  const csv = buildEngineeringPlaybookCsv(dossiers, locale);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
