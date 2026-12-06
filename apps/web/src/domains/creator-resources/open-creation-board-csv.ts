import { KIT_FORMATS, OPEN_PROVIDERS, type KitFormat, type OpenProvider, type OpenReference } from "./open-creation";

export type OpenCreationTab = "results" | "board" | "existing";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeOpenCreationCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseOpenProviderParam(raw: string | null): OpenProvider {
  if (raw && OPEN_PROVIDERS.some((item) => item.id === raw)) {
    return raw as OpenProvider;
  }
  return "artic";
}

export function parseKitFormatParam(raw: string | null): KitFormat {
  if (raw && KIT_FORMATS.some((item) => item.id === raw)) {
    return raw as KitFormat;
  }
  return "comic";
}

export function parseOpenTabParam(raw: string | null): OpenCreationTab {
  if (raw === "board" || raw === "existing") {
    return raw;
  }
  return "results";
}

export function buildOpenCreationBoardCsv(
  items: readonly OpenReference[],
  selectedIds: readonly string[] = [],
): string {
  const selectedSet = new Set(selectedIds);
  const header = [
    "순번",
    "자료ID",
    "제공처",
    "제목",
    "저작자",
    "시대날짜",
    "권리표시",
    "브리프선택",
    "크레딧",
    "원문URL",
    "조회시각",
  ];
  const rows = items.map((item, index) => {
    const providerLabel =
      OPEN_PROVIDERS.find((entry) => entry.id === item.provider)?.name ?? "기존 저장 보드";
    return [
      index + 1,
      item.id,
      providerLabel,
      item.title,
      item.creator || "",
      item.date || "",
      item.rights,
      selectedSet.has(item.id) ? "선택됨" : "미선택",
      item.credit || "",
      item.sourceUrl,
      item.fetchedAt,
    ];
  });
  const lines = [header, ...rows].map((cols) => cols.map(escapeOpenCreationCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}
