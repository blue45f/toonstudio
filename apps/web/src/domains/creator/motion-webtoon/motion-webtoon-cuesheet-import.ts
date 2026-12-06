/**
 * 모션 웹툰 프로덕션 큐시트 CSV 양방향 라운드트립 임포터.
 *
 * - `buildMotionEpisodeCueSheetCsv`(`motion-webtoon-cuesheet-csv.ts`)가 내보낸 UTF-8 BOM CSV 및
 *   수식 방어 접두사(`'=`, `'+`, `'-`, `'@`)를 역직렬화한다.
 * - 기존 컷의 이미지(`imageUrl`)와 대사(`dialogues`)는 100% 비파괴 보존하면서,
 *   외부 편집·더빙 팀이 수정한 `cameraMove`, `durationSeconds`, `transitionIn`, `sceneMood`,
 *   `duckingDb`, `sfxCueSummary`, `easingPreset`, `focusStart`, `focusEnd`, `aspectRatio`,
 *   `scrollRig`, `syncPacing`을 `cutId` 우선(`cutOrder` 1-기반 순번 폴백)으로 일괄 반영한다.
 */

import {
  isMotionAspectRatioId,
  type MotionAspectRatioId,
} from "./motion-webtoon-aspect-safezone";
import {
  clampCameraFocusPoint,
  isCenterCameraFocusPoint,
} from "./motion-webtoon-camera-focus";
import {
  type MotionScrollRigId,
  type MotionSyncPacingId,
} from "./motion-webtoon-cuesheet-csv";
import { clampDuckingDb } from "./motion-webtoon-ducking-envelope";
import {
  MOTION_EASING_PRESETS,
  type MotionEasingPresetId,
} from "./motion-webtoon-easing";
import {
  CAMERA_MOVES,
  CUT_TRANSITIONS,
  MOTION_SCENE_MOODS,
  clampCutDuration,
  type CameraMove,
  type CutCameraFocusPoint,
  type CutDirection,
  type CutTransition,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
  type MotionSfxCue,
} from "./motion-webtoon-model";

export type CueSheetImportErrorCode =
  | "empty_csv"
  | "missing_cut_columns"
  | "no_matching_cuts";

export type CueSheetImportResult =
  | {
      readonly ok: true;
      readonly episode: MotionEpisode;
      readonly updatedCutCount: number;
      readonly skippedRowCount: number;
      readonly importedAspectRatio: MotionAspectRatioId | null;
      readonly importedScrollRig: MotionScrollRigId | null;
      readonly importedSyncPacing: MotionSyncPacingId | null;
    }
  | {
      readonly ok: false;
      readonly code: CueSheetImportErrorCode;
      readonly messageKo: string;
      readonly messageEn: string;
    };

const VALID_CAMERA_MOVES = new Set<string>(CAMERA_MOVES);
const VALID_TRANSITIONS = new Set<string>(CUT_TRANSITIONS);
const VALID_MOODS = new Set<string>(MOTION_SCENE_MOODS);
const VALID_EASINGS = new Set<string>(MOTION_EASING_PRESETS.map((p) => p.id));
const VALID_RIGS = new Set<string>([
  "zdepth-5layer-parallax",
  "spring-balloon-physics",
  "camera-shake-haptic",
]);
const VALID_PACINGS = new Set<string>([
  "scroll-velocity-1to1",
  "viewport-dwell-trigger",
  "reduced-motion-safe",
]);
const SLUG_TO_ASPECT: Readonly<Record<string, MotionAspectRatioId>> = {
  "9x16": "9:16",
  "3x4": "3:4",
  "1x1": "1:1",
};

/** `escapeMotionCsvCell`이 수식 인젝션 방어용으로 붙인 선행 작은따옴표를 복원한다. */
export function unescapeMotionCsvCell(raw: string): string {
  if (raw.length >= 2 && raw.startsWith("'") && /^[=+\-@\t\r]/.test(raw.slice(1))) {
    return raw.slice(1);
  }
  return raw;
}

/** RFC 4180 호환 CSV 파서 (UTF-8 BOM 제거 및 따옴표 이스케이프 처리). */
export function parseMotionCsvRows(csvText: string): string[][] {
  const cleaned = csvText.replace(/^\uFEFF/u, "");
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(unescapeMotionCsvCell(cell));
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && cleaned[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(unescapeMotionCsvCell(cell));
      cell = "";
      if (currentRow.some((c) => c.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
    } else {
      cell += ch;
    }
  }

  if (inQuotes || cell.length > 0 || currentRow.length > 0) {
    currentRow.push(unescapeMotionCsvCell(cell));
    if (currentRow.some((c) => c.trim().length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/** `"36%/28%"`, `"36%,28%"`, `"0.36/0.28"` 형태의 포커스 셀 문자열을 정규화 좌표로 파싱한다. */
export function parseFocusCsvPoint(raw: string | undefined): CutCameraFocusPoint | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "none") return null;
  const match = /^(-?\d+(?:\.\d+)?)\s*(%)?\s*[/,:]\s*(-?\d+(?:\.\d+)?)\s*(%)?$/u.exec(trimmed);
  if (!match) return null;
  const rawX = Number(match[1]);
  const isPctX = Boolean(match[2]);
  const rawY = Number(match[3]);
  const isPctY = Boolean(match[4]);
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null;

  const normX = isPctX || Math.abs(rawX) > 1 ? rawX / 100 : rawX;
  const normY = isPctY || Math.abs(rawY) > 1 ? rawY / 100 : rawY;
  return clampCameraFocusPoint({ x: normX, y: normY });
}

/** `"impact@0.05s|dark@1.20s"` 형태의 효과음 요약 문자열을 `MotionSfxCue[]`로 파싱한다. */
export function parseCutSfxCueSummary(raw: string | undefined): readonly MotionSfxCue[] | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === "none") return [];

  const cues: MotionSfxCue[] = [];
  for (const token of trimmed.split("|")) {
    const part = token.trim();
    if (!part) continue;
    const match = /^([a-zA-Z0-9_-]+)@(-?\d+(?:\.\d+)?)s?$/u.exec(part);
    if (!match) continue;
    const kind = match[1]!;
    const sec = Number(match[2]);
    if (!Number.isFinite(sec)) continue;
    cues.push({
      kind,
      atSeconds: Math.max(0, Math.round(sec * 1000) / 1000),
    });
  }
  return cues;
}

function parseAspectCell(raw: string | undefined): MotionAspectRatioId | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (isMotionAspectRatioId(trimmed)) return trimmed;
  return SLUG_TO_ASPECT[trimmed.toLowerCase()] ?? null;
}

/**
 * 프로덕션 큐시트 CSV 문자열을 현재 `MotionEpisode`에 비파괴 병합한다.
 */
export function applyCueSheetCsvToEpisode(
  episode: MotionEpisode,
  csvText: string,
): CueSheetImportResult {
  const rows = parseMotionCsvRows(csvText);
  if (rows.length < 2) {
    return {
      ok: false,
      code: "empty_csv",
      messageKo: "큐시트 CSV에 헤더와 최소 1개 이상의 데이터 행이 필요해요.",
      messageEn: "Cue-sheet CSV requires a header row and at least one data row.",
    };
  }

  const headers = rows[0]!.map((h) => h.trim());
  const colIndex = (name: string): number => headers.indexOf(name);
  const cutIdIdx = colIndex("cutId");
  const cutOrderIdx = colIndex("cutOrder");

  if (cutIdIdx < 0 && cutOrderIdx < 0) {
    return {
      ok: false,
      code: "missing_cut_columns",
      messageKo: "큐시트 CSV에 `cutId` 또는 `cutOrder` 컬럼이 없어요.",
      messageEn: "Cue-sheet CSV is missing `cutId` or `cutOrder` column.",
    };
  }

  const titleKoIdx = colIndex("episodeTitleKo");
  const titleEnIdx = colIndex("episodeTitleEn");
  const rigIdx = colIndex("scrollRig");
  const pacingIdx = colIndex("syncPacing");
  const cameraMoveIdx = colIndex("cameraMove");
  const durationIdx = colIndex("durationSeconds");
  const transitionIdx = colIndex("transitionIn");
  const moodIdx = colIndex("sceneMood");
  const duckingIdx = colIndex("duckingDb");
  const sfxIdx = colIndex("sfxCueSummary");
  const easingIdx = colIndex("easingPreset");
  const focusStartIdx = colIndex("focusStart");
  const focusEndIdx = colIndex("focusEnd");
  const aspectIdx = colIndex("aspectRatio");

  const nextCuts: MotionCut[] = [...episode.cuts];
  const cutIndexById = new Map<string, number>();
  nextCuts.forEach((c, idx) => cutIndexById.set(c.id, idx));

  let updatedCutCount = 0;
  let skippedRowCount = 0;
  let nextTitleKo = episode.titleKo;
  let nextTitleEn = episode.titleEn;
  let importedAspectRatio: MotionAspectRatioId | null = null;
  let importedScrollRig: MotionScrollRigId | null = null;
  let importedSyncPacing: MotionSyncPacingId | null = null;

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r]!;
    const cellAt = (idx: number): string | undefined =>
      idx >= 0 && idx < row.length ? row[idx]?.trim() : undefined;

    if (r === 1) {
      const tKo = cellAt(titleKoIdx);
      const tEn = cellAt(titleEnIdx);
      if (tKo) nextTitleKo = tKo;
      if (tEn) nextTitleEn = tEn;
    }

    const rowRig = cellAt(rigIdx);
    if (!importedScrollRig && rowRig && VALID_RIGS.has(rowRig)) {
      importedScrollRig = rowRig as MotionScrollRigId;
    }
    const rowPacing = cellAt(pacingIdx);
    if (!importedSyncPacing && rowPacing && VALID_PACINGS.has(rowPacing)) {
      importedSyncPacing = rowPacing as MotionSyncPacingId;
    }
    const rowAspect = parseAspectCell(cellAt(aspectIdx));
    if (!importedAspectRatio && rowAspect) {
      importedAspectRatio = rowAspect;
    }

    const rawCutId = cellAt(cutIdIdx);
    const rawCutOrder = Number(cellAt(cutOrderIdx));
    if (!rawCutId && rawCutOrder === 0 && episode.cuts.length === 0) {
      continue;
    }

    let targetIndex = rawCutId ? (cutIndexById.get(rawCutId) ?? -1) : -1;
    if (targetIndex < 0 && Number.isInteger(rawCutOrder) && rawCutOrder >= 1 && rawCutOrder <= nextCuts.length) {
      targetIndex = rawCutOrder - 1;
    }
    if (targetIndex < 0 || targetIndex >= nextCuts.length) {
      skippedRowCount += 1;
      continue;
    }

    const current = nextCuts[targetIndex]!;
    const rawMove = cellAt(cameraMoveIdx);
    const rawDur = Number(cellAt(durationIdx));
    const rawTr = cellAt(transitionIdx);
    const rawMood = cellAt(moodIdx);
    const rawDuckStr = cellAt(duckingIdx);
    const rawEasing = cellAt(easingIdx);
    const parsedFocusStart = parseFocusCsvPoint(cellAt(focusStartIdx));
    const parsedFocusEnd = parseFocusCsvPoint(cellAt(focusEndIdx));
    const parsedSfx = parseCutSfxCueSummary(cellAt(sfxIdx));

    const effectiveStart = parsedFocusStart ?? current.direction.focusStart;
    const effectiveEnd = parsedFocusEnd ?? current.direction.focusEnd;
    const bothCentered =
      isCenterCameraFocusPoint(effectiveStart) && isCenterCameraFocusPoint(effectiveEnd);

    const { focusStart: _oldFs, focusEnd: _oldFe, ...baseDir } = current.direction;
    const nextDirection: CutDirection = {
      ...baseDir,
      cameraMove:
        rawMove && VALID_CAMERA_MOVES.has(rawMove)
          ? (rawMove as CameraMove)
          : current.direction.cameraMove,
      durationSeconds:
        Number.isFinite(rawDur) && rawDur > 0
          ? clampCutDuration(rawDur)
          : current.direction.durationSeconds,
      ...(rawEasing && VALID_EASINGS.has(rawEasing)
        ? { easing: rawEasing as MotionEasingPresetId }
        : {}),
      ...(!bothCentered && effectiveStart ? { focusStart: effectiveStart } : {}),
      ...(!bothCentered && effectiveEnd ? { focusEnd: effectiveEnd } : {}),
    };

    const parsedDuckNum =
      rawDuckStr !== undefined && rawDuckStr !== "" ? Number(rawDuckStr) : NaN;
    const nextDuck = Number.isFinite(parsedDuckNum)
      ? clampDuckingDb(parsedDuckNum)
      : current.bgm.duckingDb;
    const { duckingDb: _oldDuck, ...baseBgm } = current.bgm;

    nextCuts[targetIndex] = {
      ...current,
      direction: nextDirection,
      transitionIn:
        rawTr && VALID_TRANSITIONS.has(rawTr) ? (rawTr as CutTransition) : current.transitionIn,
      bgm: {
        ...baseBgm,
        sceneMood:
          rawMood && VALID_MOODS.has(rawMood) ? (rawMood as MotionSceneMood) : current.bgm.sceneMood,
        ...(nextDuck !== undefined && nextDuck < 0 ? { duckingDb: nextDuck } : {}),
      },
      ...(parsedSfx !== null ? { sfxCues: parsedSfx } : {}),
    };
    updatedCutCount += 1;
  }

  if (updatedCutCount === 0 && episode.cuts.length > 0) {
    return {
      ok: false,
      code: "no_matching_cuts",
      messageKo: "현재 회차의 컷(`cutId` 또는 `cutOrder`)과 일치하는 행을 찾지 못했어요.",
      messageEn: "No CSV rows matched the cuts (`cutId` or `cutOrder`) in the current episode.",
    };
  }

  return {
    ok: true,
    episode: {
      ...episode,
      titleKo: nextTitleKo,
      titleEn: nextTitleEn,
      cuts: nextCuts,
    },
    updatedCutCount,
    skippedRowCount,
    importedAspectRatio,
    importedScrollRig,
    importedSyncPacing,
  };
}
