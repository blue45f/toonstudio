export interface CreatorHomeCsvStage {
  readonly id: string | number;
  readonly title: string;
  readonly href: string;
  readonly body: string;
}

export interface CreatorHomeCsvFeature {
  readonly tag: string;
  readonly title: string;
  readonly href: string;
  readonly body: string;
}

export interface CreatorHomeCsvCopy {
  readonly stages: readonly CreatorHomeCsvStage[];
  readonly features: readonly CreatorHomeCsvFeature[];
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCreatorHomeCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseCreatorHomeStageParam(
  search: string,
  stageCount: number,
): number {
  const raw = new URLSearchParams(search).get("stage");
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 0;
  return Math.max(0, Math.min(stageCount - 1, parsed - 1));
}

export function writeWindowCreatorHomeStage(stageIndex: number): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  if (stageIndex <= 0) params.delete("stage");
  else params.set("stage", String(stageIndex + 1));
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
  try {
    window.history.replaceState(null, "", nextUrl);
  } catch {
    // ignore history errors in restricted environments
  }
  return `${window.location.origin}${nextUrl}`;
}

export function buildCreatorHomeWorkflowCsv(
  copy: CreatorHomeCsvCopy,
  isKo: boolean,
): string {
  const header = isKo
    ? ["구분", "식별자", "제목", "이동경로", "요약"]
    : ["Section", "ID", "Title", "Route", "Summary"];

  const stageRows = copy.stages.map((stage) => [
    isKo ? "제작단계" : "Stage",
    String(stage.id),
    stage.title,
    stage.href,
    stage.body,
  ]);

  const featureRows = copy.features.map((feat) => [
    isKo ? "창작도구" : "Toolkit",
    feat.tag,
    feat.title,
    feat.href,
    feat.body,
  ]);

  const lines = [header, ...stageRows, ...featureRows].map((cols) =>
    cols.map(escapeCreatorHomeCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCreatorHomeCsv(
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
