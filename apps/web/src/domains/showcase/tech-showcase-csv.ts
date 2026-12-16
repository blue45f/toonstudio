import type { BilingualText } from "./competitor-benchmark-data";
import {
  REMOTION_CODE_RECIPES,
  type NextGenWebApiProbeReport,
  type TECH_ARCHITECTURE_CARDS,
  type TechTabId,
} from "./modern-tech-showcase-data";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export const VALID_TECH_SHOWCASE_TABS: readonly TechTabId[] = [
  "presentation",
  "architecture",
  "remotion",
  "ai-skills",
  "chrome-apis",
  "llm-mcp-api",
  "papers-rd",
];

function pickLocale(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "en" ? text.en : text.ko;
}

export function parseTechShowcaseTabParam(raw: string | null): TechTabId {
  if (raw && (VALID_TECH_SHOWCASE_TABS as readonly string[]).includes(raw)) {
    return raw as TechTabId;
  }
  return "architecture";
}

export function parseTechShowcaseRecipeParam(raw: string | null): string {
  const fallback = REMOTION_CODE_RECIPES[0]?.id ?? "";
  if (!raw) return fallback;
  const trimmed = raw.trim();
  return REMOTION_CODE_RECIPES.some((recipe) => recipe.id === trimmed) ? trimmed : fallback;
}

export function buildTechShowcaseCsv(
  cards: typeof TECH_ARCHITECTURE_CARDS,
  apis: NextGenWebApiProbeReport["items"],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Section", "ID", "Title", "Status", "Detail", "Reference"]
      : ["구분", "식별자", "항목명", "상태", "핵심 설명", "근거 경로"];

  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const card of cards) {
    const statusLabel =
      locale === "en"
        ? card.status === "current"
          ? "Live"
          : "Expanding"
        : card.status === "current"
          ? "현재 지원"
          : "확장 중";
    rows.push([
      escapeCsvCell(locale === "en" ? "Architecture" : "아키텍처"),
      escapeCsvCell(card.id),
      escapeCsvCell(pickLocale(card.title, locale)),
      escapeCsvCell(statusLabel),
      escapeCsvCell(pickLocale(card.subtitle, locale)),
      escapeCsvCell(card.repoPaths.join(" | ")),
    ]);
  }

  for (const api of apis) {
    const statusLabel =
      locale === "en"
        ? api.supported
          ? "Supported"
          : "Fallback"
        : api.supported
          ? "브라우저 지원"
          : "폴백 동작";
    rows.push([
      escapeCsvCell(locale === "en" ? "Web API Probe" : "웹 API 진단"),
      escapeCsvCell(api.id),
      escapeCsvCell(api.name),
      escapeCsvCell(statusLabel),
      escapeCsvCell(pickLocale(api.useInToonStudio, locale)),
      escapeCsvCell(`${api.chromeSince} · ${api.detail}`),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadTechShowcaseCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
