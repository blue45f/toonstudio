/**
 * 홍보 쇼츠 · 무비 트레일러용 BPM 음악 박자 그리드 동기화 자동 편집기 및
 * 유클리드 리듬(Bjorklund E(k, n)) 강박 액센트 · Premiere/Audition 박자 마커 CSV 출고 엔진.
 *
 * - 각 클립 길이를 4분음표 박자 주기(T_beat = 60 / BPM)의 정수배(1, 2, 4, 8박)로 정밀 양자화하되,
 *   대사 가독 최소 시간(글자 수 / 7.2초)을 보장하고 고텐션 컷은 빠른 2박·강박 줌인/쉐이크로 배정한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  type MovieCameraMotionId,
  type StoryMovieClip,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export type MovieBpmPresetId = "lyrical-90" | "cinematic-120" | "action-140" | "trailer-160";

export interface MovieBpmPresetSpec {
  readonly id: MovieBpmPresetId;
  readonly bpm: number;
  readonly timeSignatureBeats: 4;
  readonly labelKo: string;
  readonly accentDensityRatio: number;
}

export const MOVIE_BPM_PRESETS: readonly MovieBpmPresetSpec[] = Object.freeze([
  Object.freeze({
    id: "lyrical-90",
    bpm: 90,
    timeSignatureBeats: 4,
    labelKo: "90 BPM 서정 로맨스",
    accentDensityRatio: 0.25,
  }),
  Object.freeze({
    id: "cinematic-120",
    bpm: 120,
    timeSignatureBeats: 4,
    labelKo: "120 BPM 시네마 드라마",
    accentDensityRatio: 0.38,
  }),
  Object.freeze({
    id: "action-140",
    bpm: 140,
    timeSignatureBeats: 4,
    labelKo: "140 BPM 액션 쇼츠",
    accentDensityRatio: 0.5,
  }),
  Object.freeze({
    id: "trailer-160",
    bpm: 160,
    timeSignatureBeats: 4,
    labelKo: "160 BPM 하이라이트 질주",
    accentDensityRatio: 0.62,
  }),
]);

/**
 * Bjorklund 유클리드 리듬 알고리즘 E(pulses, steps)으로 `steps`개 슬롯 위에
 * `pulses`개 강박 액센트를 최대한 균등하게 분포시킨 `Uint8Array(steps)` 비트마스크를 생성한다.
 */
export function computeEuclideanRhythmMask(pulsesRaw: number, stepsRaw: number): Uint8Array {
  const steps = Math.max(1, Math.min(256, Math.round(stepsRaw)));
  const pulses = Math.max(0, Math.min(steps, Math.round(pulsesRaw)));
  const out = new Uint8Array(steps);
  if (pulses === 0) return out;
  if (pulses >= steps) {
    out.fill(1);
    return out;
  }
  // Bresenham-Euclidean 강박 시작(downbeat-first) 위상 누적: 첫 슬롯(i=0) 정박 고정 및 정확히 pulses개 균등 배치
  let bucket = steps;
  for (let i = 0; i < steps; i += 1) {
    if (bucket >= steps) {
      bucket -= steps;
      out[i] = 1;
    }
    bucket += pulses;
  }
  return out;
}

export interface BpmBeatSyncedResult {
  readonly timeline: StoryMovieTimelineState;
  readonly bpm: number;
  readonly beatPeriodSec: number;
  readonly totalBeats: number;
  readonly totalBars: number;
  readonly accentClipCount: number;
}

/**
 * 문서의 컷별 텐션·대사 분량과 유클리드 강박 마스크를 결합해
 * 무비 타임라인 전체를 선택된 BPM 정박 그리드(`1/2/4/8`박)에 동기화한다.
 */
export function syncMovieTimelineToBpmGrid(
  timeline: StoryMovieTimelineState,
  presetId: MovieBpmPresetId,
  doc?: PlotrDocumentState,
): BpmBeatSyncedResult {
  const spec = MOVIE_BPM_PRESETS.find((p) => p.id === presetId) ?? MOVIE_BPM_PRESETS[1]!;
  const beatPeriodSec = 60 / spec.bpm;
  const n = timeline.clips.length;
  if (n === 0) {
    return {
      timeline,
      bpm: spec.bpm,
      beatPeriodSec: Number(beatPeriodSec.toFixed(4)),
      totalBeats: 0,
      totalBars: 0,
      accentClipCount: 0,
    };
  }

  const accentPulses = Math.max(1, Math.round(n * spec.accentDensityRatio));
  const euclideanMask = computeEuclideanRhythmMask(accentPulses, n);
  const cutById = new Map((doc?.cuts ?? []).map((c) => [c.id, c]));

  let totalBeats = 0;
  let accentClipCount = 0;

  const syncedClips: StoryMovieClip[] = timeline.clips.map((clip, idx) => {
    const cut = cutById.get(clip.sourceCutId);
    const tension = cut?.tensionScore ?? 55;
    const subtitleChars = clip.cutSubtitleKo.replace(/^[^:]{1,12}:\s*/u, "").trim().length;
    const minReadSec = subtitleChars > 0 ? Math.max(1.0, subtitleChars / 7.2) : 0.75;

    // 텐션이 높을수록 짧은 박자(2박·4박), 설정·여운 컷일수록 긴 호흡(4박·8박) 배정
    const desiredBeatsRaw =
      tension >= 84
        ? 2
        : tension >= 64
          ? 4
          : idx === 0 || idx === n - 1
            ? 6
            : 4;
    const minBeatsForDialogue = Math.ceil(minReadSec / beatPeriodSec);
    const rawBeats = Math.max(2, desiredBeatsRaw, minBeatsForDialogue);
    // 2박(반마디) 배수로 스냅해 마디 정렬(Downbeat Lock) 유지
    const snappedBeats = Math.min(16, Math.ceil(rawBeats / 2) * 2);
    totalBeats += snappedBeats;

    const isAccent = euclideanMask[idx] === 1 || tension >= 82;
    if (isAccent) accentClipCount += 1;

    const nextMotion: MovieCameraMotionId = isAccent
      ? tension >= 86
        ? "shake"
        : "zoom-in"
      : clip.cameraMotion === "static" && idx % 2 === 1
        ? "pan-down"
        : clip.cameraMotion;

    const exactSec = Number((snappedBeats * beatPeriodSec).toFixed(2));
    return Object.freeze({
      ...clip,
      durationSec: exactSec,
      speed: 1,
      cameraMotion: nextMotion,
      fadeIn: idx === 0,
      fadeOut: idx === n - 1,
    });
  });

  return {
    timeline: Object.freeze({
      ...timeline,
      clips: Object.freeze(syncedClips),
    }),
    bpm: spec.bpm,
    beatPeriodSec: Number(beatPeriodSec.toFixed(4)),
    totalBeats,
    totalBars: Number((totalBeats / spec.timeSignatureBeats).toFixed(2)),
    accentClipCount,
  };
}

function formatTimecode24Fps(sec: number): string {
  const totalFrames = Math.max(0, Math.round(sec * 24));
  const ff = totalFrames % 24;
  const totalSeconds = Math.floor(totalFrames / 24);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

/**
 * Premiere Pro · Adobe Audition · DaVinci Resolve에서 바로 불러올 수 있는
 * 마디·박자·컷 전환 마커 CSV(`Marker Name,Description,In,Out,Duration,Marker Type`)를 생성한다.
 */
export function buildBpmBeatMarkerCsv(
  timeline: StoryMovieTimelineState,
  bpm = 120,
): string {
  const safeBpm = Math.max(40, Math.min(240, bpm));
  const beatSec = 60 / safeBpm;
  const rows: string[] = ["Marker Name,Description,In,Out,Duration,Marker Type"];

  let cursorSec = 0;
  timeline.clips.forEach((clip, idx) => {
    const dur = effectiveClipDurationSec(clip);
    const beatIndex = Math.round(cursorSec / beatSec) + 1;
    const barNumber = Math.floor((beatIndex - 1) / 4) + 1;
    const beatInBar = ((beatIndex - 1) % 4) + 1;
    const safeLabel = clip.labelKo.replace(/"/gu, "'");
    const safeSub = (clip.cutSubtitleKo || clip.cameraMotion).replace(/"/gu, "'");

    rows.push(
      `"Cut #${idx + 1} (Bar ${barNumber}.${beatInBar})","${safeLabel} | ${safeSub}",${formatTimecode24Fps(cursorSec)},${formatTimecode24Fps(cursorSec + dur)},${formatTimecode24Fps(dur)},Cue`,
    );
    cursorSec += dur;
  });

  return rows.join("\n") + "\n";
}
