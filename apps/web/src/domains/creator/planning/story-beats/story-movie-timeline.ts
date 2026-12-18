/**
 * 다중 컷 AI 무비 · 애니매틱 타임라인 엔진 (클립 자르기·속도·역방향·페이드 · 전역 자막 · 효과음 · SRT/번들 출력).
 *
 * - 완성된 컷들을 4초/8초 등 클립으로 구성하고, 여러 컷에 걸쳐 이어지는 전역 자막(Global Subtitles)과
 *   컷별 대사 자막, 상업 이용 가능한 자체 합성 효과음 프리셋을 하나의 타임라인으로 통합한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type MovieCameraMotionId = "static" | "zoom-in" | "pan-down" | "shake";

export type MovieSfxPresetId = "none" | "rain" | "footstep" | "impact" | "clock" | "wind";

export const MOVIE_SFX_PRESET_LABELS: Readonly<Record<MovieSfxPresetId, string>> = Object.freeze({
  none: "효과음 없음",
  rain: "빗소리 앰비언스",
  footstep: "발걸음 폴리",
  impact: "클라이맥스 타격",
  clock: "시계 초침",
  wind: "바람 · 공간음",
});

export const MOVIE_CAMERA_MOTION_LABELS: Readonly<Record<MovieCameraMotionId, string>> = Object.freeze({
  static: "고정 샷",
  "zoom-in": "줌인 강조",
  "pan-down": "세로 패닝",
  shake: "충격 흔들림",
});

export interface StoryMovieClip {
  readonly id: string;
  readonly sourceCutId: string;
  readonly labelKo: string;
  readonly imageDataUrl?: string;
  readonly durationSec: number;
  readonly speed: number;
  readonly reversed: boolean;
  readonly fadeIn: boolean;
  readonly fadeOut: boolean;
  readonly cameraMotion: MovieCameraMotionId;
  readonly sfxPresetId: MovieSfxPresetId;
  readonly cutSubtitleKo: string;
}

export interface StoryMovieGlobalSubtitle {
  readonly id: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly textKo: string;
}

export interface StoryMovieTimelineState {
  readonly aspectRatio: "16:9" | "9:16" | "1:1";
  readonly clips: readonly StoryMovieClip[];
  readonly globalSubtitles: readonly StoryMovieGlobalSubtitle[];
}

export function effectiveClipDurationSec(clip: StoryMovieClip): number {
  const safeSpeed = Math.max(0.25, Math.min(4, clip.speed));
  return Number((Math.max(0.5, clip.durationSec) / safeSpeed).toFixed(2));
}

export function totalMovieTimelineDurationSec(timeline: StoryMovieTimelineState): number {
  return Number(
    timeline.clips.reduce((acc, clip) => acc + effectiveClipDurationSec(clip), 0).toFixed(2),
  );
}

function inferDefaultSfx(cut: PlotrCutCard): MovieSfxPresetId {
  const joined = `${cut.sfxText} ${cut.actionSummary} ${cut.locationName}`;
  if (/비|우산|빗물/u.test(joined)) return "rain";
  if (/쾅|콰앙|충격|번쩍/u.test(joined)) return "impact";
  if (/시계|초침/u.test(joined)) return "clock";
  if (/발걸음|걸어/u.test(joined)) return "footstep";
  if (/바람|휘이잉|옥상/u.test(joined)) return "wind";
  return "none";
}

function inferDefaultMotion(cut: PlotrCutCard): MovieCameraMotionId {
  if (cut.effectLine === "focus" || cut.framingPreset === "closeup") return "zoom-in";
  if (cut.panelType === "scroll-action" || cut.effectLine === "fall") return "pan-down";
  if (cut.effectLine === "flash" || cut.tensionScore >= 82) return "shake";
  return "static";
}

/**
 * 현재 문서의 컷 목록에서 무비 타임라인 초기 상태를 구성한다.
 */
export function buildMovieTimelineFromDocument(
  doc: PlotrDocumentState,
  defaultClipDurationSec: 4 | 8 = 4,
): StoryMovieTimelineState {
  const aspectRatio: "16:9" | "9:16" | "1:1" =
    doc.format === "promo-shorts" || doc.format === "webtoon"
      ? "9:16"
      : doc.format === "cuttoon"
        ? "1:1"
        : "16:9";

  const clips: StoryMovieClip[] = doc.cuts.map((cut, idx) => {
    const dlg = cut.dialogues[0];
    const sub = dlg
      ? dlg.kind === "narration"
        ? dlg.text
        : `${dlg.speaker ? `${dlg.speaker}: ` : ""}${dlg.text}`
      : "";
    return Object.freeze({
      id: `mclip-${cut.id}`,
      sourceCutId: cut.id,
      labelKo: `${idx + 1}. ${cut.sceneTitle}`,
      imageDataUrl: cut.generatedImage?.dataUrl ?? cut.contiSketchDataUrl,
      durationSec: cut.durationSec ? Math.max(1, Math.min(12, Math.round(cut.durationSec))) : defaultClipDurationSec,
      speed: 1,
      reversed: false,
      fadeIn: idx === 0,
      fadeOut: idx === doc.cuts.length - 1,
      cameraMotion: inferDefaultMotion(cut),
      sfxPresetId: inferDefaultSfx(cut),
      cutSubtitleKo: sub,
    });
  });

  return Object.freeze({
    aspectRatio,
    clips: Object.freeze(clips),
    globalSubtitles: Object.freeze([]),
  });
}

export function updateMovieClip(
  timeline: StoryMovieTimelineState,
  clipId: string,
  patch: Partial<Omit<StoryMovieClip, "id" | "sourceCutId">>,
): StoryMovieTimelineState {
  return {
    ...timeline,
    clips: Object.freeze(
      timeline.clips.map((c) => (c.id === clipId ? Object.freeze({ ...c, ...patch }) : c)),
    ),
  };
}

/** 클립을 절반 지점에서 앞·뒤 두 클립으로 분할('자르기')한다. */
export function splitMovieClipAtMidpoint(
  timeline: StoryMovieTimelineState,
  clipId: string,
): StoryMovieTimelineState {
  const idx = timeline.clips.findIndex((c) => c.id === clipId);
  const target = idx >= 0 ? timeline.clips[idx] : undefined;
  if (!target || target.durationSec < 1.5) return timeline;
  const halfA = Number((target.durationSec / 2).toFixed(1));
  const halfB = Number((target.durationSec - halfA).toFixed(1));
  const partA: StoryMovieClip = Object.freeze({
    ...target,
    id: `${target.id}-a`,
    labelKo: `${target.labelKo} (앞)`,
    durationSec: halfA,
    fadeOut: false,
  });
  const partB: StoryMovieClip = Object.freeze({
    ...target,
    id: `${target.id}-b`,
    labelKo: `${target.labelKo} (뒤)`,
    durationSec: halfB,
    fadeIn: false,
  });
  const next = [...timeline.clips];
  next.splice(idx, 1, partA, partB);
  return { ...timeline, clips: Object.freeze(next) };
}

/** 같은 원본 컷에서 나뉜 인접 클립이나 연속 클립을 다시 하나로 합친다('붙이기'). */
export function mergeMovieClipWithNext(
  timeline: StoryMovieTimelineState,
  clipId: string,
): StoryMovieTimelineState {
  const idx = timeline.clips.findIndex((c) => c.id === clipId);
  const curr = idx >= 0 ? timeline.clips[idx] : undefined;
  const next = idx >= 0 ? timeline.clips[idx + 1] : undefined;
  if (!curr || !next) return timeline;
  const merged: StoryMovieClip = Object.freeze({
    ...curr,
    durationSec: Number((curr.durationSec + next.durationSec).toFixed(1)),
    fadeOut: next.fadeOut,
    cutSubtitleKo: [curr.cutSubtitleKo, next.cutSubtitleKo].filter(Boolean).join(" / "),
  });
  const copy = [...timeline.clips];
  copy.splice(idx, 2, merged);
  return { ...timeline, clips: Object.freeze(copy) };
}

export function moveMovieClip(
  timeline: StoryMovieTimelineState,
  clipId: string,
  direction: -1 | 1,
): StoryMovieTimelineState {
  const idx = timeline.clips.findIndex((c) => c.id === clipId);
  const targetIdx = idx + direction;
  if (idx < 0 || targetIdx < 0 || targetIdx >= timeline.clips.length) return timeline;
  const copy = [...timeline.clips];
  const [item] = copy.splice(idx, 1);
  if (!item) return timeline;
  copy.splice(targetIdx, 0, item);
  return { ...timeline, clips: Object.freeze(copy) };
}

export function addGlobalMovieSubtitle(
  timeline: StoryMovieTimelineState,
  entry: { readonly startSec: number; readonly endSec: number; readonly textKo: string },
): StoryMovieTimelineState {
  const clean = entry.textKo.trim();
  if (!clean) return timeline;
  const startSec = Math.max(0, Number(entry.startSec.toFixed(1)));
  const endSec = Math.max(startSec + 0.5, Number(entry.endSec.toFixed(1)));
  const created: StoryMovieGlobalSubtitle = Object.freeze({
    id: `gsub-${timeline.globalSubtitles.length + 1}-${Math.round(startSec * 10)}`,
    startSec,
    endSec,
    textKo: clean,
  });
  return {
    ...timeline,
    globalSubtitles: Object.freeze([...timeline.globalSubtitles, created]),
  };
}

export function removeGlobalMovieSubtitle(
  timeline: StoryMovieTimelineState,
  subtitleId: string,
): StoryMovieTimelineState {
  return {
    ...timeline,
    globalSubtitles: Object.freeze(timeline.globalSubtitles.filter((s) => s.id !== subtitleId)),
  };
}

function formatSrtTime(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${pad(hours)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

/**
 * 컷별 대사 자막과 여러 컷에 걸치는 전역 자막을 시간순으로 병합해 표준 SubRip(`.srt`) 텍스트를 생성한다.
 */
export function buildMovieTimelineSrt(timeline: StoryMovieTimelineState): string {
  const cues: { readonly startSec: number; readonly endSec: number; readonly text: string }[] = [];
  let cursor = 0;
  for (const clip of timeline.clips) {
    const dur = effectiveClipDurationSec(clip);
    if (clip.cutSubtitleKo.trim()) {
      cues.push({
        startSec: cursor,
        endSec: cursor + dur,
        text: clip.cutSubtitleKo.trim(),
      });
    }
    cursor += dur;
  }
  for (const gsub of timeline.globalSubtitles) {
    cues.push({
      startSec: gsub.startSec,
      endSec: gsub.endSec,
      text: `[전역] ${gsub.textKo}`,
    });
  }
  cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  return cues
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSrtTime(cue.startSec)} --> ${formatSrtTime(cue.endSec)}\n${cue.text}`,
    )
    .join("\n\n");
}

export function serializeMovieTimelinePackageJson(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      kind: "toonstudio-movie-animatic-timeline",
      title: projectTitle.trim() || "story-movie",
      totalDurationSec: totalMovieTimelineDurationSec(timeline),
      aspectRatio: timeline.aspectRatio,
      clipCount: timeline.clips.length,
      globalSubtitleCount: timeline.globalSubtitles.length,
      clips: timeline.clips,
      globalSubtitles: timeline.globalSubtitles,
      srt: buildMovieTimelineSrt(timeline),
    },
    null,
    2,
  );
}
