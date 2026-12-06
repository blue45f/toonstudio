import { GLOSSARY_CATEGORIES, type GlossaryCategoryId } from "./engineering-glossary-content";
import type { LocalizedText } from "./engineering-story-content";

export interface GlossaryExportTerm {
  readonly id: string;
  readonly category: GlossaryCategoryId;
  readonly term: LocalizedText;
  readonly definition: LocalizedText;
  readonly analogy: LocalizedText;
  readonly inToonstudio: LocalizedText;
  readonly chapters: readonly string[];
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;
const CATEGORY_LABEL_MAP = new Map(GLOSSARY_CATEGORIES.map((item) => [item.id, item.label]));

export function escapeEngineeringGlossaryCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringGlossaryCsv(
  terms: readonly GlossaryExportTerm[],
  locale: "ko" | "en",
): string {
  const header =
    locale === "en"
      ? ["ID", "Area", "Term", "Definition", "PlainAnalogy", "InToonStudio", "RelatedChapters"]
      : ["식별자", "분야", "용어", "한줄정의", "쉬운비유", "툰스튜디오적용", "연결챕터"];

  const rows = terms.map((item) => {
    const areaLabel = CATEGORY_LABEL_MAP.get(item.category);
    return [
      item.id,
      areaLabel ? (locale === "en" ? areaLabel.en : areaLabel.ko) : item.category,
      locale === "en" ? item.term.en : item.term.ko,
      locale === "en" ? item.definition.en : item.definition.ko,
      locale === "en" ? item.analogy.en : item.analogy.ko,
      locale === "en" ? item.inToonstudio.en : item.inToonstudio.ko,
      item.chapters.join(" | "),
    ];
  });

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringGlossaryCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringGlossaryCsv(
  terms: readonly GlossaryExportTerm[],
  locale: "ko" | "en",
  filename = "toonstudio-engineering-glossary.csv",
): void {
  const csv = buildEngineeringGlossaryCsv(terms, locale);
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
