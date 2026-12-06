import type {
  StudioProductionTool,
  StudioToolchainProfileId,
} from "./studio-production-toolchain";
import {
  TOOL_STATE_LABELS,
  TOOL_STATE_ORDER,
  type StudioToolState,
} from "./studio-production-toolchain-labels";

export type BridgeTrackId =
  | "flamenco-render-queue"
  | "comfy-deterministic-seed"
  | "natron-opentoonz-comp"
  | "scribus-cmyk-preflight";

export type ToolchainStateFilter = "all" | StudioToolState;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeToolchainCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseBridgeTrackParam(raw: string | null): BridgeTrackId {
  if (
    raw === "comfy-deterministic-seed" ||
    raw === "natron-opentoonz-comp" ||
    raw === "scribus-cmyk-preflight"
  ) {
    return raw;
  }
  return "flamenco-render-queue";
}

export function parseToolchainStateFilterParam(
  raw: string | null,
): ToolchainStateFilter {
  if (raw && (TOOL_STATE_ORDER as readonly string[]).includes(raw)) {
    return raw as StudioToolState;
  }
  return "all";
}

export function buildStudioProductionToolchainCsv(
  tools: readonly StudioProductionTool[],
  stateByToolId: ReadonlyMap<string, StudioToolState>,
  profile: StudioToolchainProfileId,
): string {
  const header = [
    "도구ID",
    "도구명",
    "영역ID",
    "라이선스",
    "상업이용",
    "실행방식",
    "현재상태",
    "적용프로필",
  ];
  const rows = tools.map((tool) => {
    const state = stateByToolId.get(tool.id) ?? "unchecked";
    return [
      tool.id,
      tool.name,
      tool.category,
      tool.license,
      tool.commercialUse,
      tool.deployment,
      TOOL_STATE_LABELS[state].ko,
      profile,
    ];
  });
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeToolchainCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadStudioProductionToolchainCsv(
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
