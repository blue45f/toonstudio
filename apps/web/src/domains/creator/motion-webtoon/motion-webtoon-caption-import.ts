/**
 * 모션 웹툰 자막 사이드카(`.srt` · `.vtt`) 양방향 라운드트립 임포터.
 *
 * - `serializeCaptionsSrt` / `serializeCaptionsVtt`(`motion-webtoon-captions.ts`)가 내보낸 파일과
 *   외부 번역·영상 편집 툴에서 수정한 표준 SubRip(`.srt`)·WebVTT(`.vtt`) 자막을 역직렬화한다.
 * - 큐 시작 시각(`startSeconds`)을 회차 누적 컷 창(`[cutStart, cutEnd)`)에 매핑하여
 *   컷 상대 `startOffsetSeconds`로 변환하고, 화자 태그(`<v Speaker>...</v>` 또는 `Speaker: ...`)를
 *   기존 캐릭터(`nameKo`/`nameEn` 대소문자 무시)에 연결하거나 신규 캐릭터로 자동 등록한다.
 * - WebVTT `line:XX%` 설정에서 상단(`0~35%` → `"top"`)·하단(`65~100%` → `"bottom"`) 자막 위치를 복원한다.
 */

import type { CaptionPosition } from "./motion-webtoon-captions";
import {
  clampCutDuration,
  createMotionId,
  type DialogueLine,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
} from "./motion-webtoon-model";

export type CaptionSidecarFormat = "srt" | "vtt";

export type CaptionImportMode =
  | "replace-matched-cuts"
  | "replace-all"
  | "append";

export type CaptionImportErrorCode =
  | "no_cuts"
  | "empty_captions"
  | "no_cues_in_range";

export interface ParsedSidecarCue {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly speaker: string;
  readonly text: string;
}

export interface ParsedCaptionSidecar {
  readonly format: CaptionSidecarFormat;
  readonly cues: readonly ParsedSidecarCue[];
  readonly importedPosition: CaptionPosition | null;
}

export interface ApplyCaptionSidecarOptions {
  readonly mode?: CaptionImportMode;
  readonly createDialogueId?: () => string;
  readonly createCharacterId?: () => string;
}

export type CaptionImportResult =
  | {
      readonly ok: true;
      readonly episode: MotionEpisode;
      readonly appliedCueCount: number;
      readonly updatedCutCount: number;
      readonly addedCharacterCount: number;
      readonly skippedCueCount: number;
      readonly importedPosition: CaptionPosition | null;
      readonly detectedFormat: CaptionSidecarFormat;
    }
  | {
      readonly ok: false;
      readonly code: CaptionImportErrorCode;
      readonly messageKo: string;
      readonly messageEn: string;
    };

const ENTITY_MAP: Readonly<Record<string, string>> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&amp;": "&",
};

/** 단일 패스 HTML/WebVTT 엔티티 복원 (이중 언이스케이프 방지). */
export function unescapeCaptionEntities(raw: string): string {
  return raw.replace(
    /&(?:lt|gt|quot|#39|apos|nbsp|amp);/giu,
    (entity) => ENTITY_MAP[entity.toLowerCase()] ?? entity,
  );
}

function stripVttInlineTags(raw: string): string {
  return raw.replace(/<\/?(?:b|i|u|c|v|lang|ruby|rt)(?:[.\s][^<>]*)?>/giu, "");
}

function roundMillis(seconds: number): number {
  return Math.round(seconds * 1_000) / 1_000;
}

/**
 * `HH:MM:SS,mmm`, `HH:MM:SS.mmm`, `MM:SS,mmm`, `MM:SS.mmm` 타임스탬프를 초 단위로 변환한다.
 */
export function parseCaptionTimestampSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  const match = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[,.](\d{1,3}))?$/u.exec(trimmed);
  if (!match) return null;

  const hours = match[1] !== undefined ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = match[4] !== undefined ? Number(match[4].padEnd(3, "0")) : 0;

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(millis) ||
    minutes >= 60 ||
    seconds >= 60
  ) {
    return null;
  }

  return roundMillis(hours * 3600 + minutes * 60 + seconds + millis / 1000);
}

function detectCueLinePosition(settingsRaw: string | undefined): CaptionPosition | null {
  if (!settingsRaw) return null;
  const match = /(?:^|\s)line:(-?\d+(?:\.\d+)?)%/iu.exec(settingsRaw);
  if (!match) return null;
  const pct = Number(match[1]);
  if (!Number.isFinite(pct)) return null;
  if (pct >= 0 && pct <= 35) return "top";
  if (pct >= 65 && pct <= 100) return "bottom";
  return null;
}

function isValidVttVoiceClassChain(classPart: string): boolean {
  if (classPart.length === 0) return true;
  if (!classPart.startsWith(".")) return false;
  const tokens = classPart.slice(1).split(".");
  return tokens.every((token) => token.length > 0 && !/\s/u.test(token));
}

function parseVttVoiceCuePayload(
  rawPayload: string,
): { speaker: string; text: string } | null {
  const trimmed = rawPayload.trimStart();
  if (trimmed.length < 4 || trimmed[0] !== "<") return null;
  const second = trimmed[1];
  if (second !== "v" && second !== "V") return null;

  const closeIdx = trimmed.indexOf(">");
  if (closeIdx < 0) return null;

  const header = trimmed.slice(2, closeIdx);
  const wsMatch = /\s/u.exec(header);
  if (!wsMatch) return null;

  const classPart = header.slice(0, wsMatch.index);
  if (!isValidVttVoiceClassChain(classPart)) return null;

  const speakerRaw = header.slice(wsMatch.index + 1);
  if (speakerRaw.length === 0) return null;

  let bodyRaw = trimmed.slice(closeIdx + 1).trimEnd();
  if (bodyRaw.slice(-4).toLowerCase() === "</v>") {
    bodyRaw = bodyRaw.slice(0, -4);
  }

  return {
    speaker: unescapeCaptionEntities(stripVttInlineTags(speakerRaw)).trim(),
    text: unescapeCaptionEntities(stripVttInlineTags(bodyRaw)).trim(),
  };
}

function extractSpeakerAndBody(rawPayload: string): { speaker: string; text: string } {
  const voiceCue = parseVttVoiceCuePayload(rawPayload);
  if (voiceCue) {
    return voiceCue;
  }

  const cleaned = unescapeCaptionEntities(stripVttInlineTags(rawPayload)).trim();
  const colonMatch = /^([^\r\n:/.?!]{1,32}):\s+([\s\S]+)$/u.exec(cleaned);
  if (colonMatch) {
    const candidate = colonMatch[1]!.trim();
    if (!/^https?$/iu.test(candidate)) {
      return {
        speaker: candidate,
        text: colonMatch[2]!.trim(),
      };
    }
  }

  return { speaker: "", text: cleaned };
}

/**
 * `.srt` 또는 `.vtt` 원문 문자열을 구조화된 자막 큐 목록과 스타일 힌트로 파싱한다.
 */
export function parseCaptionSidecar(rawText: string): ParsedCaptionSidecar {
  const normalized = rawText.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  const isVtt = /^\s*WEBVTT(?:\s|$)/iu.test(normalized);
  const blocks = normalized.split(/\n\s*\n/u);

  const cues: ParsedSidecarCue[] = [];
  let importedPosition: CaptionPosition | null = null;

  for (const rawBlock of blocks) {
    const trimmedBlock = rawBlock.trim();
    if (!trimmedBlock) continue;
    if (/^(?:NOTE|STYLE|REGION)(?:\s|$)/iu.test(trimmedBlock)) continue;

    let lines = trimmedBlock.split("\n");
    if (/^WEBVTT(?:\s|$)/iu.test(lines[0]!.trim())) {
      const inlineTimingIdx = lines.findIndex((line) => line.includes("-->"));
      if (inlineTimingIdx < 0) continue;
      const startSlice =
        inlineTimingIdx > 1 && /^\d+$/u.test(lines[inlineTimingIdx - 1]!.trim())
          ? inlineTimingIdx - 1
          : inlineTimingIdx;
      lines = lines.slice(startSlice);
    }

    const timingIdx = lines.findIndex((line) => line.includes("-->"));
    if (timingIdx < 0) continue;

    const timingMatch = /^(\S+)\s*-->\s*(\S+)(?:\s+(.*))?$/u.exec(
      lines[timingIdx]!.trim(),
    );
    if (!timingMatch) continue;

    const startSeconds = parseCaptionTimestampSeconds(timingMatch[1]!);
    const endSeconds = parseCaptionTimestampSeconds(timingMatch[2]!);
    if (startSeconds === null || endSeconds === null || endSeconds < startSeconds) {
      continue;
    }

    if (importedPosition === null) {
      importedPosition = detectCueLinePosition(timingMatch[3]);
    }

    const payload = lines.slice(timingIdx + 1).join("\n").trim();
    if (!payload) continue;

    const { speaker, text } = extractSpeakerAndBody(payload);
    if (!text) continue;

    cues.push({
      startSeconds,
      endSeconds,
      speaker,
      text,
    });
  }

  return {
    format: isVtt ? "vtt" : "srt",
    cues,
    importedPosition,
  };
}

/**
 * 파싱된 `.srt` / `.vtt` 자막을 회차 컷 대사 및 캐릭터 목록에 비파괴 반영한다.
 */
export function applyCaptionSidecarToEpisode(
  episode: MotionEpisode,
  rawText: string,
  options: ApplyCaptionSidecarOptions = {},
): CaptionImportResult {
  if (episode.cuts.length === 0) {
    return {
      ok: false,
      code: "no_cuts",
      messageKo: "자막 파일을 불러오려면 먼저 회차에 최소 1개 이상의 컷을 추가해 주세요.",
      messageEn: "Add at least one cut before importing an SRT or WebVTT file.",
    };
  }

  const parsed = parseCaptionSidecar(rawText);
  if (parsed.cues.length === 0) {
    return {
      ok: false,
      code: "empty_captions",
      messageKo: "유효한 SRT 또는 WebVTT 자막 큐(타임스탬프와 대사)를 찾지 못했어요.",
      messageEn: "No valid SRT or WebVTT subtitle cues were found.",
    };
  }

  const mode: CaptionImportMode = options.mode ?? "replace-matched-cuts";
  const createDialogueId = options.createDialogueId ?? (() => createMotionId("dlg"));
  const createCharacterId = options.createCharacterId ?? (() => createMotionId("char"));

  const windows: Array<{ cutStart: number; cutEnd: number; duration: number }> = [];
  let cursor = 0;
  for (const cut of episode.cuts) {
    const duration = clampCutDuration(cut.direction.durationSeconds);
    windows.push({ cutStart: cursor, cutEnd: cursor + duration, duration });
    cursor += duration;
  }
  const totalDurationSeconds = cursor;

  const nextCharacters: MotionCharacter[] = [...episode.characters];
  let addedCharacterCount = 0;

  const resolveCharacterId = (speaker: string): string => {
    const trimmed = speaker.trim();
    if (trimmed.length > 0) {
      const lower = trimmed.toLowerCase();
      const existing = nextCharacters.find(
        (c) =>
          c.nameKo.trim().toLowerCase() === lower ||
          c.nameEn.trim().toLowerCase() === lower,
      );
      if (existing) return existing.id;

      const created: MotionCharacter = {
        id: createCharacterId(),
        nameKo: trimmed,
        nameEn: trimmed,
        presetId: "narrator",
      };
      nextCharacters.push(created);
      addedCharacterCount += 1;
      return created.id;
    }

    if (nextCharacters.length > 0) {
      return nextCharacters[0]!.id;
    }

    const fallback: MotionCharacter = {
      id: createCharacterId(),
      nameKo: "내레이터",
      nameEn: "Narrator",
      presetId: "narrator",
    };
    nextCharacters.push(fallback);
    addedCharacterCount += 1;
    return fallback.id;
  };

  interface PendingCuePlacement {
    readonly text: string;
    readonly speaker: string;
    readonly startOffsetSeconds: number;
    readonly order: number;
  }

  const placementsByCut = new Map<number, PendingCuePlacement[]>();
  let appliedCueCount = 0;
  let skippedCueCount = 0;

  parsed.cues.forEach((cue, order) => {
    const cutIndex = windows.findIndex(
      (w) => cue.startSeconds >= w.cutStart && cue.startSeconds < w.cutEnd,
    );
    if (cutIndex < 0) {
      skippedCueCount += 1;
      return;
    }

    const offset = roundMillis(cue.startSeconds - windows[cutIndex]!.cutStart);
    const list = placementsByCut.get(cutIndex) ?? [];
    list.push({
      text: cue.text,
      speaker: cue.speaker,
      startOffsetSeconds: offset,
      order,
    });
    placementsByCut.set(cutIndex, list);
    appliedCueCount += 1;
  });

  if (appliedCueCount === 0) {
    const totalLabel = roundMillis(totalDurationSeconds);
    return {
      ok: false,
      code: "no_cues_in_range",
      messageKo: `모든 자막 큐의 시작 시각이 회차 전체 재생 길이(${totalLabel}초)를 벗어나 있어요.`,
      messageEn: `All subtitle cues start after the episode's total duration (${totalLabel}s).`,
    };
  }

  let updatedCutCount = 0;
  const nextCuts: MotionCut[] = episode.cuts.map((cut, cutIndex) => {
    const incoming = placementsByCut.get(cutIndex);
    const windowDuration = windows[cutIndex]!.duration;

    if (mode === "append") {
      if (!incoming || incoming.length === 0) return cut;
      const ordered = [...incoming].sort(
        (a, b) => a.startOffsetSeconds - b.startOffsetSeconds || a.order - b.order,
      );
      const addedLines: DialogueLine[] = ordered.map((item) => ({
        id: createDialogueId(),
        text: item.text,
        characterId: resolveCharacterId(item.speaker),
        startOffsetSeconds: item.startOffsetSeconds,
      }));
      updatedCutCount += 1;
      return {
        ...cut,
        dialogues: [...cut.dialogues, ...addedLines].sort(
          (a, b) => a.startOffsetSeconds - b.startOffsetSeconds,
        ),
      };
    }

    if (mode === "replace-matched-cuts" && (!incoming || incoming.length === 0)) {
      return cut;
    }

    const inWindowExisting = cut.dialogues
      .filter((d) => Math.max(0, d.startOffsetSeconds) < windowDuration)
      .sort((a, b) => a.startOffsetSeconds - b.startOffsetSeconds);
    const outOfWindowExisting = cut.dialogues.filter(
      (d) => Math.max(0, d.startOffsetSeconds) >= windowDuration,
    );

    const ordered = [...(incoming ?? [])].sort(
      (a, b) => a.startOffsetSeconds - b.startOffsetSeconds || a.order - b.order,
    );
    if (ordered.length === 0 && inWindowExisting.length === 0) {
      return cut;
    }

    const replacedLines: DialogueLine[] = ordered.map((item, idx) => ({
      id: inWindowExisting[idx]?.id ?? createDialogueId(),
      text: item.text,
      characterId: resolveCharacterId(item.speaker),
      startOffsetSeconds: item.startOffsetSeconds,
    }));

    updatedCutCount += 1;
    return {
      ...cut,
      dialogues: [...replacedLines, ...outOfWindowExisting],
    };
  });

  return {
    ok: true,
    episode: {
      ...episode,
      characters: nextCharacters,
      cuts: nextCuts,
    },
    appliedCueCount,
    updatedCutCount,
    addedCharacterCount,
    skippedCueCount,
    importedPosition: parsed.importedPosition,
    detectedFormat: parsed.format,
  };
}
