/**
 * 다중 컷 AI 무비 · 애니매틱 타임라인 엔진
 * (실시간 프레임 리졸버 · 인접 클립 크로스 디졸브 · 스테레오 패닝 · 자르기/붙이기 · 전역 자막 · SRT/번들 출력).
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type MovieCameraMotionId = "static" | "zoom-in" | "pan-down" | "shake";

export type MovieSfxPresetId = "none" | "rain" | "footstep" | "impact" | "clock" | "wind";

export const MOVIE_SFX_PRESET_LABELS: Readonly<Record<MovieSfxPresetId, string>> = Object.freeze({
  none: "효과음 없음",
  rain: "빗소리 앰비언스",
  footstep: "발걸음 폴리",
  impact: "클라이맥스 강조음",
  clock: "시계 초침",
  wind: "바람 · 공간음",
});

export const MOVIE_CAMERA_MOTION_LABELS: Readonly<Record<MovieCameraMotionId, string>> = Object.freeze({
  static: "고정 샷",
  "zoom-in": "줌인 강조",
  "pan-down": "세로 패닝",
  shake: "역동 흔들림",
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
  readonly stereoPan?: number;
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

export interface ResolvedMovieFrameSnapshot {
  readonly playheadSec: number;
  readonly totalSec: number;
  readonly activeClip: StoryMovieClip | null;
  readonly outgoingClip: StoryMovieClip | null;
  readonly dissolveOutgoingOpacity: number;
  readonly activeClipIndex: number;
  readonly localProgress: number;
  readonly opacity: number;
  readonly scale: number;
  readonly translateXPct: number;
  readonly translateYPct: number;
  readonly cutSubtitleKo: string;
  readonly activeGlobalSubtitles: readonly string[];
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

/**
 * 임의 재생 시각(`playheadSec`)에서 활성 클립, 직전 클립 크로스 디졸브 잔상, 카메라 변환,
 * 페이드 불투명도, 컷 대사 자막 및 겹치는 전역 자막을 결정론적으로 계산한다.
 */
export function resolveMovieFrameAtTime(
  timeline: StoryMovieTimelineState,
  playheadSecRaw: number,
): ResolvedMovieFrameSnapshot {
  const totalSec = totalMovieTimelineDurationSec(timeline);
  const playheadSec = Math.max(0, Math.min(totalSec, Number.isFinite(playheadSecRaw) ? playheadSecRaw : 0));
  const activeGlobalSubtitles = timeline.globalSubtitles
    .filter((g) => playheadSec >= g.startSec && playheadSec <= g.endSec)
    .map((g) => g.textKo);

  if (timeline.clips.length === 0) {
    return {
      playheadSec,
      totalSec,
      activeClip: null,
      outgoingClip: null,
      dissolveOutgoingOpacity: 0,
      activeClipIndex: -1,
      localProgress: 0,
      opacity: 1,
      scale: 1,
      translateXPct: 0,
      translateYPct: 0,
      cutSubtitleKo: "",
      activeGlobalSubtitles,
    };
  }

  let cursor = 0;
  let chosenIdx = timeline.clips.length - 1;
  let clipStart = 0;
  let clipDur = effectiveClipDurationSec(timeline.clips[chosenIdx]!);

  for (let i = 0; i < timeline.clips.length; i += 1) {
    const d = effectiveClipDurationSec(timeline.clips[i]!);
    if (playheadSec < cursor + d || i === timeline.clips.length - 1) {
      chosenIdx = i;
      clipStart = cursor;
      clipDur = Math.max(0.05, d);
      break;
    }
    cursor += d;
  }

  const clip = timeline.clips[chosenIdx]!;
  const localElapsed = Math.max(0, Math.min(clipDur, playheadSec - clipStart));
  const rawProgress = localElapsed / clipDur;
  const localProgress = clip.reversed ? 1 - rawProgress : rawProgress;

  // 인접 클립 진입 첫 0.32초 구간 크로스 디졸브 잔상 계산
  const dissolveWindow = Math.min(0.32, clipDur * 0.22);
  const prevClip = chosenIdx > 0 ? timeline.clips[chosenIdx - 1] ?? null : null;
  const dissolveOutgoingOpacity =
    prevClip && dissolveWindow > 0 && localElapsed < dissolveWindow
      ? Number((1 - localElapsed / dissolveWindow).toFixed(3))
      : 0;

  const fadeWindow = Math.min(0.45, clipDur * 0.28);
  let opacity = 1;
  if (clip.fadeIn && fadeWindow > 0 && localElapsed < fadeWindow) {
    opacity = Math.min(opacity, localElapsed / fadeWindow);
  }
  if (clip.fadeOut && fadeWindow > 0 && clipDur - localElapsed < fadeWindow) {
    opacity = Math.min(opacity, (clipDur - localElapsed) / fadeWindow);
  }
  opacity = Number(Math.max(0.08, Math.min(1, opacity)).toFixed(3));

  let scale = 1;
  let translateXPct = 0;
  let translateYPct = 0;
  if (clip.cameraMotion === "zoom-in") {
    scale = Number((1 + localProgress * 0.14).toFixed(4));
  } else if (clip.cameraMotion === "pan-down") {
    scale = 1.12;
    translateYPct = Number(((0.5 - localProgress) * 9).toFixed(2));
  } else if (clip.cameraMotion === "shake") {
    scale = 1.05;
    const damp = Math.exp(-localProgress * 2.4);
    translateXPct = Number((Math.sin(localProgress * Math.PI * 14) * 2.2 * damp).toFixed(2));
    translateYPct = Number((Math.cos(localProgress * Math.PI * 11) * 1.4 * damp).toFixed(2));
  }

  return {
    playheadSec: Number(playheadSec.toFixed(2)),
    totalSec,
    activeClip: clip,
    outgoingClip: dissolveOutgoingOpacity > 0 ? prevClip : null,
    dissolveOutgoingOpacity,
    activeClipIndex: chosenIdx,
    localProgress: Number(localProgress.toFixed(3)),
    opacity,
    scale,
    translateXPct,
    translateYPct,
    cutSubtitleKo: clip.cutSubtitleKo,
    activeGlobalSubtitles,
  };
}

function inferDefaultSfx(cut: PlotrCutCard): MovieSfxPresetId {
  const joined = `${cut.sfxText} ${cut.actionSummary} ${cut.locationName}`;
  if (/비|우산|빗물/u.test(joined)) return "rain";
  if (/쾅|콰앙|번쩍/u.test(joined)) return "impact";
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
    const stereoPan = cut.cameraSide === "left" ? -0.45 : cut.cameraSide === "right" ? 0.45 : 0;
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
      stereoPan,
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

export function buildMovieTimelineSrt(timeline: StoryMovieTimelineState): string {
  const cues: { readonly startSec: number; readonly endSec: number; readonly text: string }[] = [];
  let cursor = 0;
  for (const clip of timeline.clips) {
    const dur = effectiveClipDurationSec(clip);
    if (clip.cutSubtitleKo.trim()) {
      cues.push({ startSec: cursor, endSec: cursor + dur, text: clip.cutSubtitleKo.trim() });
    }
    cursor += dur;
  }
  for (const gsub of timeline.globalSubtitles) {
    cues.push({ startSec: gsub.startSec, endSec: gsub.endSec, text: `[전역] ${gsub.textKo}` });
  }
  cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  return cues
    .map((cue, idx) => `${idx + 1}\n${formatSrtTime(cue.startSec)} --> ${formatSrtTime(cue.endSec)}\n${cue.text}`)
    .join("\n\n");
}

export function serializeMovieTimelinePackageJson(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
): string {
  return JSON.stringify(
    {
      schemaVersion: 2,
      kind: "toonstudio-movie-animatic-timeline",
      title: projectTitle.trim() || "story-movie",
      totalDurationSec: totalMovieTimelineDurationSec(timeline),
      aspectRatio: timeline.aspectRatio,
      audioFormat: "stereo-16bit-pcm-wav",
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
