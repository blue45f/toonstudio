import {
  DEFAULT_MOTION_ASPECT_RATIO,
  getMotionAspectRatioPreset,
  isMotionAspectRatioId,
  type MotionAspectRatioId,
} from "./motion-webtoon-aspect-safezone";
import { resolveCutFocusEndpoints } from "./motion-webtoon-camera-focus";
import { clampDuckingDb, formatCutSfxCueSummary } from "./motion-webtoon-ducking-envelope";
import { resolveCutEasingPresetId } from "./motion-webtoon-keyframes";
import type { MotionEpisode } from "./motion-webtoon-model";

export type MotionScrollRigId =
  | "zdepth-5layer-parallax"
  | "spring-balloon-physics"
  | "camera-shake-haptic";

export type MotionSyncPacingId =
  | "scroll-velocity-1to1"
  | "viewport-dwell-trigger"
  | "reduced-motion-safe";

const VALID_RIGS: ReadonlySet<MotionScrollRigId> = new Set([
  "zdepth-5layer-parallax",
  "spring-balloon-physics",
  "camera-shake-haptic",
]);

const VALID_PACINGS: ReadonlySet<MotionSyncPacingId> = new Set([
  "scroll-velocity-1to1",
  "viewport-dwell-trigger",
  "reduced-motion-safe",
]);

const SLUG_TO_ASPECT: Readonly<Record<string, MotionAspectRatioId>> = {
  "9x16": "9:16",
  "3x4": "3:4",
  "1x1": "1:1",
};

export function parseMotionRigParams(search: string): {
  readonly scrollRig: MotionScrollRigId;
  readonly syncPacing: MotionSyncPacingId;
} {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const rigRaw = params.get("rig") as MotionScrollRigId | null;
  const pacingRaw = params.get("pacing") as MotionSyncPacingId | null;
  return {
    scrollRig: rigRaw && VALID_RIGS.has(rigRaw) ? rigRaw : "zdepth-5layer-parallax",
    syncPacing: pacingRaw && VALID_PACINGS.has(pacingRaw) ? pacingRaw : "scroll-velocity-1to1",
  };
}

export function parseMotionAspectParam(search: string): MotionAspectRatioId {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const raw = params.get("aspect")?.trim();
  if (!raw) return DEFAULT_MOTION_ASPECT_RATIO;
  if (isMotionAspectRatioId(raw)) return raw;
  return SLUG_TO_ASPECT[raw.toLowerCase()] ?? DEFAULT_MOTION_ASPECT_RATIO;
}

export function formatFocusCsvPoint(point: { readonly x: number; readonly y: number }): string {
  return `${Math.round(point.x * 100)}%/${Math.round(point.y * 100)}%`;
}

export function motionCueSheetCsvFileName(
  title: string,
  aspectRatio?: MotionAspectRatioId,
): string {
  const safeBase =
    title
      .trim()
      .replace(/[\\/:*?"<>|]/g, "")
      .replace(/\s+/g, "-")
      .slice(0, 60) || "toonstudio";
  if (aspectRatio && aspectRatio !== DEFAULT_MOTION_ASPECT_RATIO) {
    const { slug } = getMotionAspectRatioPreset(aspectRatio);
    return `${safeBase}-${slug}-cuesheet.csv`;
  }
  return `${safeBase}-cuesheet.csv`;
}

export function escapeMotionCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface MotionCueSheetCsvOptions {
  readonly aspectRatio?: MotionAspectRatioId;
}

/**
 * 모션 웹툰 회차의 컷별 카메라 연출·이징·시작/종료 시선 포커스(`focusStart`·`focusEnd`)·
 * 전환·BGM 분위기·덕킹·효과음·타깃 화면비(`aspectRatio`·`exportResolution`) 큐시트를 UTF-8 BOM CSV로 내보낸다.
 */
export function buildMotionEpisodeCueSheetCsv(
  episode: MotionEpisode,
  scrollRig: MotionScrollRigId,
  syncPacing: MotionSyncPacingId,
  options?: MotionCueSheetCsvOptions,
): string {
  const effectiveAspect = options?.aspectRatio ?? DEFAULT_MOTION_ASPECT_RATIO;
  const preset = getMotionAspectRatioPreset(effectiveAspect);
  const exportResolution = `${preset.videoWidth}x${preset.videoHeight}`;

  const rows: string[][] = [
    [
      "episodeId",
      "episodeTitleKo",
      "episodeTitleEn",
      "scrollRig",
      "syncPacing",
      "cutOrder",
      "cutId",
      "cameraMove",
      "durationSeconds",
      "transitionIn",
      "sceneMood",
      "dialogueCount",
      "duckingDb",
      "sfxCueSummary",
      "easingPreset",
      "focusStart",
      "focusEnd",
      "aspectRatio",
      "exportResolution",
    ],
  ];
  if (episode.cuts.length === 0) {
    rows.push([
      episode.id,
      episode.titleKo,
      episode.titleEn,
      scrollRig,
      syncPacing,
      "0",
      "",
      "none",
      "0",
      "none",
      "none",
      "0",
      "0",
      "none",
      "none",
      "50%/50%",
      "50%/50%",
      effectiveAspect,
      exportResolution,
    ]);
  } else {
    episode.cuts.forEach((cut, idx) => {
      const endpoints = resolveCutFocusEndpoints(cut.direction);
      rows.push([
        episode.id,
        episode.titleKo,
        episode.titleEn,
        scrollRig,
        syncPacing,
        String(idx + 1),
        cut.id,
        cut.direction.cameraMove,
        String(cut.direction.durationSeconds),
        cut.transitionIn,
        cut.bgm.sceneMood,
        String(cut.dialogues.length),
        String(clampDuckingDb(cut.bgm.duckingDb)),
        formatCutSfxCueSummary(cut),
        resolveCutEasingPresetId(cut.direction),
        formatFocusCsvPoint(endpoints.start),
        formatFocusCsvPoint(endpoints.end),
        effectiveAspect,
        exportResolution,
      ]);
    });
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeMotionCsvCell).join(",")).join("\r\n")}`;
}
