import type { StudioImmersiveCapabilitySnapshot } from "./studio-immersive-capabilities";
import type { StudioImmersiveStage, StudioImmersiveWorkflow } from "./studio-immersive-workflows";

export type ImmersiveStageFilter = "all" | StudioImmersiveStage;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeImmersiveHubCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseImmersiveStageParam(raw: string | null): ImmersiveStageFilter {
  if (
    raw === "draw" ||
    raw === "character" ||
    raw === "scene" ||
    raw === "motion" ||
    raw === "experience"
  ) {
    return raw;
  }
  return "all";
}

export function buildStudioImmersiveHubCsv(
  workflows: readonly StudioImmersiveWorkflow[],
  capabilities: StudioImmersiveCapabilitySnapshot | null,
  stageFilter: ImmersiveStageFilter,
): string {
  const header = [
    "동선ID",
    "제작단계",
    "동선명",
    "기준결과물",
    "이동경로",
    "태그",
    "WebGL2상태",
    "AR상태",
    "VR상태",
  ];
  const filtered =
    stageFilter === "all"
      ? workflows
      : workflows.filter((item) => item.stage === stageFilter);
  const webgl2 = capabilities?.webgl2 ?? "unknown";
  const ar = capabilities?.immersiveAr ?? "unknown";
  const vr = capabilities?.immersiveVr ?? "unknown";
  const rows = filtered.map((wf) => [
    wf.id,
    wf.stage,
    wf.titleKo,
    wf.outputKo,
    wf.href,
    wf.tags.join(" | "),
    webgl2,
    ar,
    vr,
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeImmersiveHubCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadImmersiveHubCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
