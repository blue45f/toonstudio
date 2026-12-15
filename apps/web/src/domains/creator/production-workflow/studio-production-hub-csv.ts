import type { StudioProductionSurface } from "./StudioProductionHubPageProduction";

export const PRODUCTION_HUB_SURFACES = [
  { id: "projects", ko: "작업 홈", en: "Projects", shortcut: "Alt+1" },
  { id: "review", ko: "검토·승인", en: "Review", shortcut: "Alt+2" },
  { id: "versions", ko: "변경 기록", en: "Versions", shortcut: "Alt+3" },
  { id: "present", ko: "발표 데크", en: "Present", shortcut: "Alt+4" },
  { id: "share", ko: "공유 설정", en: "Share", shortcut: "Alt+5" },
  { id: "join", ko: "협업 참여", en: "Join", shortcut: "Alt+6" },
] as const satisfies readonly {
  id: StudioProductionSurface;
  ko: string;
  en: string;
  shortcut: string;
}[];

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const SENSITIVE_QUERY_KEYS = new Set(["token", "invite", "reviewToken", "access_token"]);

export function escapeProductionHubCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildProductionHubSafeShareHref(
  origin: string,
  pathname: string,
  search: string,
): string {
  const params = new URLSearchParams(search);
  for (const key of [...params.keys()]) {
    if (SENSITIVE_QUERY_KEYS.has(key)) {
      params.delete(key);
    }
  }
  const query = params.toString();
  return `${origin}${pathname}${query ? `?${query}` : ""}`;
}

export function buildProductionHubSurfacesCsv(options: {
  readonly activeSurface: StudioProductionSurface;
  readonly projectScopeKey: string;
  readonly demoMode: boolean;
}): string {
  const header = ["표면ID", "표면명", "단축키", "경로", "현재선택", "범위키", "데모모드"];
  const rows = PRODUCTION_HUB_SURFACES.map((item) => [
    item.id,
    item.ko,
    item.shortcut,
    `/studio/${item.id}${options.demoMode ? "?demo=1" : ""}`,
    item.id === options.activeSurface ? "active" : "available",
    options.projectScopeKey,
    options.demoMode ? "demo" : "workspace",
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeProductionHubCsvCell(cell)).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadProductionHubSurfacesCsv(options: {
  readonly activeSurface: StudioProductionSurface;
  readonly projectScopeKey: string;
  readonly demoMode: boolean;
}): void {
  const csv = buildProductionHubSurfacesCsv(options);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `toonstudio-production-surfaces-${options.activeSurface}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
