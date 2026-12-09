/**
 * 모션 웹툰 다회차(시즌) 시리즈 매니저 및 JSON 아카이브 백업·복원 모델.
 *
 * - 현재 회차의 등장인물·보이스 프리셋·기준 체크포인트 레시피(`baselineProvenance`)를 이어받고
 *   회차 번호를 자동 증가시킨 다음 화 생성(`createNextEpisodeFromTemplate`)
 * - A/B 연출 비교용 회차 전체 깊은 복제(`cloneEpisodeForVariant`)
 * - 브라우저 `localStorage`의 전체 회차 목록과 세션 화면비·스크롤 리그·페이싱·컷별 레시피·말풍선 안전영역을
 *   단일 `.json` 패키지로 무손실 직렬화·검증 복원(`serializeMotionSeasonArchive` / `parseMotionSeasonArchive`)
 */

import type { ComfyWorkflowTemplateId } from "@toonstudio/contracts/scenario-node-pipeline";

import { VOICE_CHARACTER_PRESET_IDS, type VoiceCharacterPresetId } from "@/shared/voice/voice-character-presets";

import type {
  BalloonSafeZoneMaskLayout,
  BalloonSafeZoneNormBox,
} from "../ai/studio-comfy-balloon-safezone-mask";
import {
  DEFAULT_MOTION_ASPECT_RATIO,
  isMotionAspectRatioId,
  type MotionAspectRatioId,
} from "./motion-webtoon-aspect-safezone";
import { clampCameraFocusPoint } from "./motion-webtoon-camera-focus";
import type {
  MotionScrollRigId,
  MotionSyncPacingId,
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
  clampIntensity,
  createMotionId,
  type CameraMove,
  type CutBalloonSafeZonePlacement,
  type CutDirection,
  type CutProvenanceSummary,
  type CutTransition,
  type DialogueLine,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
  type MotionSfxCue,
} from "./motion-webtoon-model";

export const MOTION_SEASON_ARCHIVE_SCHEMA_VERSION = 1 as const;

export interface MotionSeasonArchivePayload {
  readonly schema: "toonstudio-motion-season-archive";
  readonly schemaVersion: typeof MOTION_SEASON_ARCHIVE_SCHEMA_VERSION;
  readonly exportedAt: string;
  readonly activeEpisodeId: string;
  readonly aspectRatio: MotionAspectRatioId;
  readonly scrollRig: MotionScrollRigId;
  readonly syncPacing: MotionSyncPacingId;
  readonly episodes: readonly MotionEpisode[];
}

export type ParseSeasonArchiveResult =
  | {
      readonly ok: true;
      readonly archive: MotionSeasonArchivePayload;
    }
  | {
      readonly ok: false;
      readonly messageKo: string;
      readonly messageEn: string;
    };

const VALID_CAMERA_MOVES = new Set<string>(CAMERA_MOVES);
const VALID_TRANSITIONS = new Set<string>(CUT_TRANSITIONS);
const VALID_MOODS = new Set<string>(MOTION_SCENE_MOODS);
const VALID_EASINGS = new Set<string>(MOTION_EASING_PRESETS.map((p) => p.id));
const VALID_VOICE_PRESETS = new Set<string>(VOICE_CHARACTER_PRESET_IDS);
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
const VALID_COMFY_TEMPLATES = new Set<string>([
  "sdxl-base",
  "controlnet-lineart",
  "ipadapter-faceid",
  "controlnet-ipadapter-hybrid",
  "wanvideo-i2v",
]);
const VALID_SAFEZONE_LAYOUTS = new Set<string>([
  "none",
  "top-right-lead",
  "top-left-lead",
  "dual-diagonal",
  "top-band",
]);

function isAsciiDigitCode(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isUnicodeSpaceChar(ch: string): boolean {
  return /\s/u.test(ch);
}

function tryIncrementKoreanEpisodeTitle(trimmed: string): string | null {
  let i = 0;
  while (i < trimmed.length) {
    if (!isAsciiDigitCode(trimmed.charCodeAt(i))) {
      i += 1;
      continue;
    }
    const digitStart = i;
    while (i < trimmed.length && isAsciiDigitCode(trimmed.charCodeAt(i))) {
      i += 1;
    }
    const digitEnd = i;
    let wsEnd = digitEnd;
    while (wsEnd < trimmed.length && isUnicodeSpaceChar(trimmed[wsEnd]!)) {
      wsEnd += 1;
    }
    if (trimmed[wsEnd] === "화") {
      const nextNum = Number(trimmed.slice(digitStart, digitEnd)) + 1;
      return `${trimmed.slice(0, digitStart)}${nextNum}${trimmed.slice(digitEnd)}`;
    }
    i = wsEnd;
  }
  return null;
}

function tryIncrementEnglishEpisodeTitle(trimmed: string): string | null {
  const lower = trimmed.toLowerCase();
  let searchFrom = 0;
  while (searchFrom < lower.length) {
    const epIdx = lower.indexOf("ep", searchFrom);
    if (epIdx < 0) return null;

    let cursor = epIdx + 2;
    if (lower.startsWith("isode", cursor)) {
      cursor += 5;
    } else if (lower[cursor] === ".") {
      cursor += 1;
    }

    while (cursor < trimmed.length && isUnicodeSpaceChar(trimmed[cursor]!)) {
      cursor += 1;
    }

    const digitStart = cursor;
    while (cursor < trimmed.length && isAsciiDigitCode(trimmed.charCodeAt(cursor))) {
      cursor += 1;
    }
    if (cursor > digitStart) {
      const nextNum = Number(trimmed.slice(digitStart, cursor)) + 1;
      return `${trimmed.slice(0, digitStart)}${nextNum}${trimmed.slice(cursor)}`;
    }

    searchFrom = epIdx + 2;
  }
  return null;
}

/** 회차 제목에서 회차 번호(`1화` → `2화`, `Ep.1` → `Ep.2`, `Episode 1` → `Episode 2`)를 선형 스캔으로 자동 증가시킨다. */
export function incrementEpisodeTitle(
  rawTitle: string,
  lang: "ko" | "en",
): string {
  const trimmed = rawTitle.trim();
  if (!trimmed) {
    return lang === "ko" ? "새 회차 2화" : "Episode 2";
  }

  const incrementedKo = tryIncrementKoreanEpisodeTitle(trimmed);
  if (incrementedKo !== null) {
    return incrementedKo;
  }

  const incrementedEn = tryIncrementEnglishEpisodeTitle(trimmed);
  if (incrementedEn !== null) {
    return incrementedEn;
  }

  return lang === "ko" ? `${trimmed} 2화` : `${trimmed} Ep.2`;
}

/** 회차 내 박제된 레시피 중 시즌 후속 회차에 계승할 대표 기준 레시피를 추출한다. */
export function resolveDominantEpisodeProvenance(
  source: MotionEpisode,
): CutProvenanceSummary | undefined {
  if (source.baselineProvenance) {
    return { ...source.baselineProvenance };
  }
  const locked = source.cuts
    .map((cut) => cut.provenance)
    .filter((p): p is CutProvenanceSummary => Boolean(p));
  if (locked.length === 0) return undefined;
  const preferred =
    locked.find(
      (p) =>
        p.templateId === "controlnet-ipadapter-hybrid" &&
        Boolean(p.checkpointName.trim()),
    ) ??
    locked.find((p) => Boolean(p.checkpointName.trim())) ??
    locked[0]!;
  return { ...preferred };
}

/** 현재 회차의 등장 캐릭터·보이스 설정 및 기준 체크포인트 레시피를 이어받은 다음 화 빈 회차를 만든다. */
export function createNextEpisodeFromTemplate(
  source: MotionEpisode,
  createId: (prefix: string) => string = (prefix) => createMotionId(prefix),
): MotionEpisode {
  const copiedCharacters: MotionCharacter[] =
    source.characters.length > 0
      ? source.characters.map((c) => ({ ...c }))
      : [{ id: createId("char"), nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }];
  const baselineProvenance = resolveDominantEpisodeProvenance(source);

  return {
    id: createId("episode"),
    titleKo: incrementEpisodeTitle(source.titleKo, "ko"),
    titleEn: incrementEpisodeTitle(source.titleEn || source.titleKo, "en"),
    characters: copiedCharacters,
    cuts: [],
    ...(baselineProvenance ? { baselineProvenance } : {}),
  };
}

/** 현재 회차 전체(캐릭터·컷·포커스·덕킹·효과음·대사·레시피·말풍선 안전영역)를 새 회차 ID로 깊은 복제한다. */
export function cloneEpisodeForVariant(
  source: MotionEpisode,
  createId: (prefix: string) => string = (prefix) => createMotionId(prefix),
): MotionEpisode {
  const charIdMap = new Map<string, string>();
  const clonedCharacters: MotionCharacter[] = source.characters.map((c) => {
    const nextId = createId("char");
    charIdMap.set(c.id, nextId);
    return { ...c, id: nextId };
  });

  const clonedCuts: MotionCut[] = source.cuts.map((cut) => ({
    ...cut,
    id: createId("cut"),
    direction: {
      ...cut.direction,
      ...(cut.direction.focusStart
        ? { focusStart: { ...cut.direction.focusStart } }
        : {}),
      ...(cut.direction.focusEnd
        ? { focusEnd: { ...cut.direction.focusEnd } }
        : {}),
    },
    bgm: { ...cut.bgm },
    dialogues: cut.dialogues.map((d) => ({
      ...d,
      id: createId("dlg"),
      characterId: charIdMap.get(d.characterId) ?? d.characterId,
    })),
    ...(cut.sfxCues ? { sfxCues: cut.sfxCues.map((s) => ({ ...s })) } : {}),
    ...(cut.provenance ? { provenance: { ...cut.provenance } } : {}),
    ...(cut.balloonSafeZone
      ? {
          balloonSafeZone: {
            layout: cut.balloonSafeZone.layout,
            boxes: cut.balloonSafeZone.boxes.map((b) => ({ ...b })),
            subjectFocus: { ...cut.balloonSafeZone.subjectFocus },
          },
        }
      : {}),
  }));

  const baseKo = source.titleKo.trim() || "새 회차";
  const baseEn = source.titleEn.trim() || "Episode";

  return {
    id: createId("episode"),
    titleKo: `${baseKo} (디렉터스 컷)`,
    titleEn: `${baseEn} (Director's Cut)`,
    characters: clonedCharacters,
    cuts: clonedCuts,
    ...(source.baselineProvenance
      ? { baselineProvenance: { ...source.baselineProvenance } }
      : {}),
  };
}

/** 다회차 목록과 현재 세션 설정을 시즌 `.json` 문자열로 직렬화한다. */
export function serializeMotionSeasonArchive(input: {
  readonly episodes: readonly MotionEpisode[];
  readonly activeEpisodeId: string;
  readonly aspectRatio: MotionAspectRatioId;
  readonly scrollRig: MotionScrollRigId;
  readonly syncPacing: MotionSyncPacingId;
  readonly exportedAt?: string;
}): string {
  const payload: MotionSeasonArchivePayload = {
    schema: "toonstudio-motion-season-archive",
    schemaVersion: MOTION_SEASON_ARCHIVE_SCHEMA_VERSION,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    activeEpisodeId: input.activeEpisodeId,
    aspectRatio: input.aspectRatio,
    scrollRig: input.scrollRig,
    syncPacing: input.syncPacing,
    episodes: input.episodes,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

function sanitizeCharacter(raw: unknown, idx: number): MotionCharacter | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" && r.id.trim() ? r.id.trim() : `char-imp-${idx + 1}`;
  const nameKo = typeof r.nameKo === "string" && r.nameKo.trim() ? r.nameKo.trim() : `캐릭터 ${idx + 1}`;
  const nameEn = typeof r.nameEn === "string" && r.nameEn.trim() ? r.nameEn.trim() : nameKo;
  const presetId =
    typeof r.presetId === "string" && VALID_VOICE_PRESETS.has(r.presetId)
      ? (r.presetId as VoiceCharacterPresetId)
      : "narrator";
  return { id, nameKo, nameEn, presetId };
}

function sanitizeFocusPoint(raw: unknown) {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.x !== "number" || typeof r.y !== "number") return undefined;
  if (!Number.isFinite(r.x) || !Number.isFinite(r.y)) return undefined;
  return clampCameraFocusPoint({ x: r.x, y: r.y });
}

function sanitizeProvenance(raw: unknown): CutProvenanceSummary | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.templateId !== "string" ||
    !VALID_COMFY_TEMPLATES.has(r.templateId) ||
    typeof r.seed !== "number" ||
    !Number.isFinite(r.seed) ||
    typeof r.checkpointName !== "string"
  ) {
    return undefined;
  }
  const controlNetName =
    typeof r.controlNetName === "string" && r.controlNetName.trim()
      ? r.controlNetName.trim().slice(0, 160)
      : undefined;
  const imageContentHash =
    typeof r.imageContentHash === "string" && /^[0-9a-f]{8,64}$/iu.test(r.imageContentHash)
      ? r.imageContentHash.toLowerCase()
      : undefined;
  const commercialRightsVerified =
    typeof r.commercialRightsVerified === "boolean"
      ? r.commercialRightsVerified
      : undefined;

  return {
    templateId: r.templateId as ComfyWorkflowTemplateId,
    seed: Math.max(0, Math.min(0xffff_ffff, Math.trunc(r.seed))),
    checkpointName: r.checkpointName.trim().slice(0, 160),
    ...(controlNetName ? { controlNetName } : {}),
    ...(imageContentHash ? { imageContentHash } : {}),
    ...(commercialRightsVerified !== undefined ? { commercialRightsVerified } : {}),
  };
}

function sanitizeBalloonSafeZone(
  raw: unknown,
): CutBalloonSafeZonePlacement | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.layout !== "string" ||
    !VALID_SAFEZONE_LAYOUTS.has(r.layout) ||
    !Array.isArray(r.boxes)
  ) {
    return undefined;
  }
  const subjectFocus = sanitizeFocusPoint(r.subjectFocus) ?? { x: 0.5, y: 0.5 };
  const boxes: BalloonSafeZoneNormBox[] = r.boxes
    .map((b): BalloonSafeZoneNormBox | null => {
      if (!b || typeof b !== "object") return null;
      const br = b as Record<string, unknown>;
      if (
        typeof br.xNorm !== "number" ||
        typeof br.yNorm !== "number" ||
        typeof br.widthNorm !== "number" ||
        typeof br.heightNorm !== "number" ||
        !Number.isFinite(br.xNorm) ||
        !Number.isFinite(br.yNorm) ||
        !Number.isFinite(br.widthNorm) ||
        !Number.isFinite(br.heightNorm)
      ) {
        return null;
      }
      return {
        xNorm: Math.max(0, Math.min(1, br.xNorm)),
        yNorm: Math.max(0, Math.min(1, br.yNorm)),
        widthNorm: Math.max(0, Math.min(1, br.widthNorm)),
        heightNorm: Math.max(0, Math.min(1, br.heightNorm)),
        roleKo:
          typeof br.roleKo === "string" && br.roleKo.trim()
            ? br.roleKo.trim().slice(0, 120)
            : "말풍선 안전영역",
      };
    })
    .filter((b): b is BalloonSafeZoneNormBox => b !== null);

  return {
    layout: r.layout as BalloonSafeZoneMaskLayout,
    boxes,
    subjectFocus,
  };
}

function sanitizeCut(raw: unknown, idx: number): MotionCut | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" && r.id.trim() ? r.id.trim() : `cut-imp-${idx + 1}`;
  const imageUrl = typeof r.imageUrl === "string" ? r.imageUrl : "";
  const altKo = typeof r.altKo === "string" ? r.altKo : `컷 ${idx + 1}`;
  const altEn = typeof r.altEn === "string" ? r.altEn : `Cut ${idx + 1}`;

  const rawDir = (r.direction && typeof r.direction === "object" ? r.direction : {}) as Record<
    string,
    unknown
  >;
  const cameraMove: CameraMove =
    typeof rawDir.cameraMove === "string" && VALID_CAMERA_MOVES.has(rawDir.cameraMove)
      ? (rawDir.cameraMove as CameraMove)
      : "zoom-in";
  const durationSeconds = clampCutDuration(
    typeof rawDir.durationSeconds === "number" ? rawDir.durationSeconds : 6,
  );
  const intensity = clampIntensity(
    typeof rawDir.intensity === "number" ? rawDir.intensity : 0.5,
  );
  const easing =
    typeof rawDir.easing === "string" && VALID_EASINGS.has(rawDir.easing)
      ? (rawDir.easing as MotionEasingPresetId)
      : undefined;
  const focusStart = sanitizeFocusPoint(rawDir.focusStart);
  const focusEnd = sanitizeFocusPoint(rawDir.focusEnd);

  const direction: CutDirection = {
    cameraMove,
    durationSeconds,
    intensity,
    ...(easing ? { easing } : {}),
    ...(focusStart ? { focusStart } : {}),
    ...(focusEnd ? { focusEnd } : {}),
  };

  const transitionIn: CutTransition =
    typeof r.transitionIn === "string" && VALID_TRANSITIONS.has(r.transitionIn)
      ? (r.transitionIn as CutTransition)
      : "cut";

  const rawBgm = (r.bgm && typeof r.bgm === "object" ? r.bgm : {}) as Record<string, unknown>;
  const sceneMood: MotionSceneMood =
    typeof rawBgm.sceneMood === "string" && VALID_MOODS.has(rawBgm.sceneMood)
      ? (rawBgm.sceneMood as MotionSceneMood)
      : "daily";
  const crossfadeSeconds =
    typeof rawBgm.crossfadeSeconds === "number" && Number.isFinite(rawBgm.crossfadeSeconds)
      ? Math.max(0, Math.min(10, rawBgm.crossfadeSeconds))
      : 2;
  const duckingDb =
    typeof rawBgm.duckingDb === "number" ? clampDuckingDb(rawBgm.duckingDb) : 0;

  const dialogues: DialogueLine[] = Array.isArray(r.dialogues)
    ? r.dialogues
        .map((d, dIdx): DialogueLine | null => {
          if (!d || typeof d !== "object") return null;
          const dr = d as Record<string, unknown>;
          if (typeof dr.text !== "string") return null;
          return {
            id:
              typeof dr.id === "string" && dr.id.trim()
                ? dr.id.trim()
                : `${id}-dlg-${dIdx + 1}`,
            text: dr.text,
            characterId: typeof dr.characterId === "string" ? dr.characterId : "",
            startOffsetSeconds:
              typeof dr.startOffsetSeconds === "number" && Number.isFinite(dr.startOffsetSeconds)
                ? Math.max(0, dr.startOffsetSeconds)
                : 0,
          };
        })
        .filter((d): d is DialogueLine => d !== null)
    : [];

  const sfxCues: MotionSfxCue[] | undefined = Array.isArray(r.sfxCues)
    ? r.sfxCues
        .map((s): MotionSfxCue | null => {
          if (!s || typeof s !== "object") return null;
          const sr = s as Record<string, unknown>;
          if (typeof sr.kind !== "string" || !sr.kind.trim()) return null;
          const atSeconds =
            typeof sr.atSeconds === "number" && Number.isFinite(sr.atSeconds)
              ? Math.max(0, sr.atSeconds)
              : 0;
          return { kind: sr.kind.trim(), atSeconds };
        })
        .filter((s): s is MotionSfxCue => s !== null)
    : undefined;

  const provenance = sanitizeProvenance(r.provenance);
  const balloonSafeZone = sanitizeBalloonSafeZone(r.balloonSafeZone);

  return {
    id,
    imageUrl,
    altKo,
    altEn,
    direction,
    transitionIn,
    bgm: {
      sceneMood,
      crossfadeSeconds,
      ...(duckingDb < 0 ? { duckingDb } : {}),
    },
    dialogues,
    ...(sfxCues ? { sfxCues } : {}),
    ...(provenance ? { provenance } : {}),
    ...(balloonSafeZone ? { balloonSafeZone } : {}),
  };
}

function sanitizeEpisode(raw: unknown, idx: number): MotionEpisode | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id.trim()) return null;
  if (!Array.isArray(r.cuts) || !Array.isArray(r.characters)) return null;

  const characters = r.characters
    .map((c, cIdx) => sanitizeCharacter(c, cIdx))
    .filter((c): c is MotionCharacter => c !== null);
  const cuts = r.cuts
    .map((c, cIdx) => sanitizeCut(c, cIdx))
    .filter((c): c is MotionCut => c !== null);

  const titleKo =
    typeof r.titleKo === "string" && r.titleKo.trim()
      ? r.titleKo.trim()
      : `가져온 회차 ${idx + 1}`;
  const titleEn =
    typeof r.titleEn === "string" && r.titleEn.trim()
      ? r.titleEn.trim()
      : `Imported Episode ${idx + 1}`;
  const baselineProvenance = sanitizeProvenance(r.baselineProvenance);

  return {
    id: r.id.trim(),
    titleKo,
    titleEn,
    characters,
    cuts,
    ...(baselineProvenance ? { baselineProvenance } : {}),
  };
}

/** 시즌 `.json` 아카이브(또는 단일 `MotionEpisode` JSON)를 검증·정규화하여 파싱한다. */
export function parseMotionSeasonArchive(rawJson: string): ParseSeasonArchiveResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.replace(/^\uFEFF/u, ""));
  } catch {
    return {
      ok: false,
      messageKo: "올바른 JSON 형식의 시즌 아카이브 파일이 아니에요.",
      messageEn: "Invalid JSON format in season archive file.",
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      messageKo: "시즌 아카이브 객체 구조를 확인하지 못했어요.",
      messageEn: "Season archive root must be a JSON object.",
    };
  }

  const record = parsed as Record<string, unknown>;
  const rawEpisodes = Array.isArray(record.episodes)
    ? record.episodes
    : typeof record.id === "string" && Array.isArray(record.cuts)
      ? [record]
      : null;

  if (!rawEpisodes || rawEpisodes.length === 0) {
    return {
      ok: false,
      messageKo: "아카이브 안에 복원할 모션 웹툰 회차가 없어요.",
      messageEn: "No motion webtoon episodes found in the archive.",
    };
  }

  const episodes = rawEpisodes
    .map((ep, idx) => sanitizeEpisode(ep, idx))
    .filter((ep): ep is MotionEpisode => ep !== null);

  if (episodes.length === 0) {
    return {
      ok: false,
      messageKo: "유효한 회차 데이터(`id`, `cuts`, `characters`)를 찾지 못했어요.",
      messageEn: "No valid episode records (`id`, `cuts`, `characters`) found.",
    };
  }

  const requestedActive =
    typeof record.activeEpisodeId === "string" ? record.activeEpisodeId.trim() : "";
  const activeEpisodeId = episodes.some((e) => e.id === requestedActive)
    ? requestedActive
    : episodes[0]!.id;

  const aspectRatio: MotionAspectRatioId =
    typeof record.aspectRatio === "string" && isMotionAspectRatioId(record.aspectRatio)
      ? record.aspectRatio
      : DEFAULT_MOTION_ASPECT_RATIO;

  const scrollRig: MotionScrollRigId =
    typeof record.scrollRig === "string" && VALID_RIGS.has(record.scrollRig)
      ? (record.scrollRig as MotionScrollRigId)
      : "zdepth-5layer-parallax";

  const syncPacing: MotionSyncPacingId =
    typeof record.syncPacing === "string" && VALID_PACINGS.has(record.syncPacing)
      ? (record.syncPacing as MotionSyncPacingId)
      : "scroll-velocity-1to1";

  return {
    ok: true,
    archive: {
      schema: "toonstudio-motion-season-archive",
      schemaVersion: MOTION_SEASON_ARCHIVE_SCHEMA_VERSION,
      exportedAt:
        typeof record.exportedAt === "string" ? record.exportedAt : new Date().toISOString(),
      activeEpisodeId,
      aspectRatio,
      scrollRig,
      syncPacing,
      episodes,
    },
  };
}
