import { clampDuckingDb, formatCutSfxCueSummary } from "./motion-webtoon-ducking-envelope";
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

export function escapeMotionCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 모션 웹툰 회차의 컷별 카메라 연출·전환·BGM 분위기·덕킹·효과음 큐시트를 UTF-8 BOM CSV로 내보낸다. */
export function buildMotionEpisodeCueSheetCsv(
  episode: MotionEpisode,
  scrollRig: MotionScrollRigId,
  syncPacing: MotionSyncPacingId,
): string {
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
    ]);
  } else {
    episode.cuts.forEach((cut, idx) => {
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
      ]);
    });
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeMotionCsvCell).join(",")).join("\r\n")}`;
}
