import type {
  BilingualCopy,
  CompetitorProfile,
  DecisionScenario,
} from "./competitor-comparison-data";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCompetitorComparisonCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseCompetitorScenarioQueryParam(raw: string | null): string {
  return (raw ?? "").trim().slice(0, 80);
}

function pick(copy: BilingualCopy, locale: "ko" | "en"): string {
  return locale === "ko" ? copy.ko : copy.en;
}

export function filterDecisionScenarios(
  scenarios: readonly DecisionScenario[],
  query: string,
  locale: "ko" | "en",
): readonly DecisionScenario[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return scenarios;
  return scenarios.filter((scenario) => {
    const text = [
      pick(scenario.situation, locale),
      pick(scenario.reason, locale),
      pick(scenario.coexistenceTip, locale),
      scenario.recommendedTools.join(" "),
    ]
      .join(" ")
      .toLowerCase();
    return text.includes(normalized);
  });
}

export function buildCompetitorComparisonCsv(
  profiles: readonly CompetitorProfile[],
  scenarios: readonly DecisionScenario[],
  locale: "ko" | "en",
): string {
  const isKo = locale === "ko";
  const header = isKo
    ? ["구분", "식별자", "도구또는상황", "과금또는조합", "강점또는이유", "연동방식"]
    : ["Record Type", "ID", "Tool or Situation", "Pricing or Stack", "Strength or Reason", "Interop"];

  const profileRows = profiles.map((p) => [
    isKo ? "도구프로필" : "Profile",
    p.id,
    p.name,
    pick(p.pricingModel, locale),
    pick(p.primaryStrength, locale),
    pick(p.interopWithToonStudio, locale),
  ]);

  const scenarioRows = scenarios.map((s) => [
    isKo ? "선택가이드" : "Scenario",
    s.id,
    pick(s.situation, locale),
    s.recommendedTools.join(" + "),
    pick(s.reason, locale),
    pick(s.coexistenceTip, locale),
  ]);

  const lines = [header, ...profileRows, ...scenarioRows].map((cols) =>
    cols.map(escapeCompetitorComparisonCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCompetitorComparisonCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
