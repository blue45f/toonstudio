export const ANCHOR_ANGLE_PRESETS = [
  { id: "front-side-back-4view", ko: "정면·측면·후면 4뷰 시트", en: "Front/Side/Back 4-View Sheet", sim: "0.962" },
  { id: "3quarter-expression-sheet", ko: "반측면 6종 표정 시트", en: "3/4 Angle 6-Expression Sheet", sim: "0.948" },
  { id: "dynamic-action-turnaround", ko: "역동 액션 턴어라운드", en: "Dynamic Action Turnaround", sim: "0.941" },
] as const;

export const ANCHOR_DRIFT_GUARDS = [
  { id: "cosine-094-strict", ko: "코사인 ≥ 0.94 엄격 잠금", en: "Cosine >= 0.94 Strict Lock" },
  { id: "costume-palette-lock", ko: "의상 OKLab 팔레트 고정", en: "Costume OKLab Palette Lock" },
  { id: "prop-silhouette-pin", ko: "소품·실루엣 Hu 모멘트 핀", en: "Prop & Silhouette Hu-Moment Pin" },
] as const;

export type AnchorAnglePresetId = (typeof ANCHOR_ANGLE_PRESETS)[number]["id"];
export type AnchorDriftGuardId = (typeof ANCHOR_DRIFT_GUARDS)[number]["id"];

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeAnchorLabCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseAnchorLabSearch(search: string): {
  readonly angle: AnchorAnglePresetId;
  readonly guard: AnchorDriftGuardId;
} {
  const params = new URLSearchParams(search);
  const rawAngle = params.get("angle");
  const rawGuard = params.get("guard");
  const angle = ANCHOR_ANGLE_PRESETS.find((item) => item.id === rawAngle)?.id ?? "front-side-back-4view";
  const guard = ANCHOR_DRIFT_GUARDS.find((item) => item.id === rawGuard)?.id ?? "cosine-094-strict";
  return { angle, guard };
}

export function buildAnchorLabShareHref(
  origin: string,
  pathname: string,
  angle: AnchorAnglePresetId,
  guard: AnchorDriftGuardId,
): string {
  const params = new URLSearchParams();
  params.set("angle", angle);
  params.set("guard", guard);
  return `${origin}${pathname}?${params.toString()}`;
}

export function buildAnchorLabPresetsCsv(options: {
  readonly activeAngle: AnchorAnglePresetId;
  readonly activeGuard: AnchorDriftGuardId;
  readonly frameCount: number;
  readonly shotCount: number;
  readonly isKo: boolean;
}): string {
  const header = options.isKo
    ? ["분류", "식별자", "명칭", "기준유사도", "선택여부", "앵커프레임수", "샷수"]
    : ["Category", "Id", "Label", "TargetCosine", "Active", "AnchorFrames", "ShotFrames"];
  const rows: (string | number)[][] = [
    ...ANCHOR_ANGLE_PRESETS.map((item) => [
      "angle",
      item.id,
      options.isKo ? item.ko : item.en,
      item.sim,
      item.id === options.activeAngle ? "selected" : "available",
      options.frameCount,
      options.shotCount,
    ]),
    ...ANCHOR_DRIFT_GUARDS.map((item) => [
      "guard",
      item.id,
      options.isKo ? item.ko : item.en,
      "-",
      item.id === options.activeGuard ? "selected" : "available",
      options.frameCount,
      options.shotCount,
    ]),
  ];
  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeAnchorLabCsvCell(cell)).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadAnchorLabPresetsCsv(options: {
  readonly activeAngle: AnchorAnglePresetId;
  readonly activeGuard: AnchorDriftGuardId;
  readonly frameCount: number;
  readonly shotCount: number;
  readonly isKo: boolean;
}): void {
  const csv = buildAnchorLabPresetsCsv(options);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `toonstudio-anchor-presets-${options.activeAngle}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
