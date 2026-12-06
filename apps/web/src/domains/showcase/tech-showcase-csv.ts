import type { BilingualText } from "./competitor-benchmark-data";
import {
  REMOTION_CODE_RECIPES,
  type NextGenWebApiProbeReport,
  type TECH_ARCHITECTURE_CARDS,
  type TechTabId,
} from "./nextgen-tech-showcase-data";

export const VALID_TECH_SHOWCASE_TABS: readonly TechTabId[] = [
  "presentation",
  "architecture",
  "remotion",
  "ai-skills",
  "chrome-apis",
  "llm-mcp-api",
  "papers-rd",
];

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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

  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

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
      sanitizeCsvCell(locale === "en" ? "Architecture" : "아키텍처"),
      sanitizeCsvCell(card.id),
      sanitizeCsvCell(pickLocale(card.title, locale)),
      sanitizeCsvCell(statusLabel),
      sanitizeCsvCell(pickLocale(card.subtitle, locale)),
      sanitizeCsvCell(card.repoPaths.join(" | ")),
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
      sanitizeCsvCell(locale === "en" ? "Web API Probe" : "웹 API 진단"),
      sanitizeCsvCell(api.id),
      sanitizeCsvCell(api.name),
      sanitizeCsvCell(statusLabel),
      sanitizeCsvCell(pickLocale(api.useInToonStudio, locale)),
      sanitizeCsvCell(`${api.chromeSince} · ${api.detail}`),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadTechShowcaseCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
