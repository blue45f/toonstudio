export type AiStageCategory = "all" | "story" | "art" | "spatial" | "review";

export interface PersonalInferenceStageCsvRow {
  readonly id: string;
  readonly category: Exclude<AiStageCategory, "all">;
  readonly badgeKo: string;
  readonly titleKo: string;
  readonly href: string;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapePersonalInferenceCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseAiStageCategoryParam(raw: string | null): AiStageCategory {
  if (raw === "story" || raw === "art" || raw === "spatial" || raw === "review") {
    return raw;
  }
  return "all";
}

export function buildPersonalInferenceStageCsv(
  cards: readonly PersonalInferenceStageCsvRow[],
  options: {
    readonly serverConnected: boolean;
    readonly userByokConnected: boolean;
    readonly preferOfflineZeroCost: boolean;
  },
): string {
  const header = [
    "단계ID",
    "공정분류",
    "단계배지",
    "기능명",
    "연결경로",
    "서버AI연결",
    "개인키연결",
    "오프라인모드",
  ];
  const rows = cards.map((card) => [
    card.id,
    card.category,
    card.badgeKo,
    card.titleKo,
    card.href,
    options.serverConnected ? "연결됨" : "미연결",
    options.userByokConnected ? "연결됨" : "없음",
    options.preferOfflineZeroCost ? "활성" : "기본",
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapePersonalInferenceCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadPersonalInferenceCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
