/**
 * 한국어 자모 조음 동화(Co-Articulation) 24fps 실시간 립싱크 비젬(Viseme) 보간기 ·
 * Live2D / Spine / Blender / Rhubarb 호환 `mouthCues` JSON 출고 엔진 및
 * 2-포먼트(F1/F2 Klatt 공명기) 한국어 모음 가이드 보컬 합성기.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";
import {
  XSHEET_FPS,
  decomposeHangulTextToLipSyncTrack,
  type AnimationMouthCue,
} from "./story-xsheet-and-contact-sheet";

/** Rhubarb / Preston Blair 표준 입모양 코드 (`A` 폐구 ~ `F` 원순 돌출). */
export type RhubarbPrestonBlairShape = "A" | "B" | "C" | "D" | "E" | "F";

export interface VisemeArticulationTarget {
  readonly koreanViseme: AnimationMouthCue;
  readonly rhubarbShape: RhubarbPrestonBlairShape;
  readonly jawOpen: number;
  readonly lipSpread: number;
  readonly f1Hz: number;
  readonly f2Hz: number;
}

export const KOREAN_VISEME_TARGETS: Readonly<Record<AnimationMouthCue, VisemeArticulationTarget>> =
  Object.freeze({
    M: Object.freeze({ koreanViseme: "M", rhubarbShape: "A", jawOpen: 0.04, lipSpread: 0.52, f1Hz: 260, f2Hz: 980 }),
    I: Object.freeze({ koreanViseme: "I", rhubarbShape: "B", jawOpen: 0.28, lipSpread: 0.88, f1Hz: 290, f2Hz: 2280 }),
    E: Object.freeze({ koreanViseme: "E", rhubarbShape: "C", jawOpen: 0.54, lipSpread: 0.68, f1Hz: 530, f2Hz: 1840 }),
    A: Object.freeze({ koreanViseme: "A", rhubarbShape: "D", jawOpen: 0.92, lipSpread: 0.6, f1Hz: 730, f2Hz: 1150 }),
    O: Object.freeze({ koreanViseme: "O", rhubarbShape: "E", jawOpen: 0.62, lipSpread: 0.26, f1Hz: 450, f2Hz: 820 }),
    U: Object.freeze({ koreanViseme: "U", rhubarbShape: "F", jawOpen: 0.32, lipSpread: 0.16, f1Hz: 320, f2Hz: 760 }),
  });

export interface LiveMovieVisemeFrameState {
  readonly frameNumber: number;
  readonly koreanViseme: AnimationMouthCue;
  readonly rhubarbShape: RhubarbPrestonBlairShape;
  readonly syllable: string;
  readonly speaker: string;
  readonly jawOpenRatio: number;
  readonly lipSpreadRatio: number;
  readonly isSpeaking: boolean;
}

export interface RhubarbLipSyncCueEntry {
  readonly start: number;
  readonly end: number;
  readonly value: RhubarbPrestonBlairShape;
  readonly koreanViseme: AnimationMouthCue;
  readonly syllable: string;
  readonly speaker: string;
}

export interface RhubarbLipSyncDocument {
  readonly metadata: {
    readonly soundFile: string;
    readonly duration: number;
    readonly fps: 24;
    readonly generator: "toonstudio-korean-coarticulatory-lipsync";
  };
  readonly mouthCues: readonly RhubarbLipSyncCueEntry[];
}

function resolveClipSpeaker(
  cutId: string,
  fallbackText: string,
  doc?: PlotrDocumentState,
): string {
  const cut = doc?.cuts.find((c) => c.id === cutId);
  const firstSpeaker = cut?.dialogues.find((d) => d.kind === "speech" && d.speaker.trim())?.speaker.trim();
  if (firstSpeaker) return firstSpeaker;
  const colonIdx = fallbackText.indexOf(":");
  if (colonIdx > 0 && colonIdx <= 12) return fallbackText.slice(0, colonIdx).trim();
  return "화자";
}

function stripSpeakerPrefix(subtitle: string): string {
  const colonIdx = subtitle.indexOf(":");
  if (colonIdx > 0 && colonIdx <= 12) return subtitle.slice(colonIdx + 1).trim();
  return subtitle.trim();
}

/**
 * 전체 무비 타임라인에서 연속적이고 빈틈이 없는(`[0 .. totalSec]`) Rhubarb / Live2D 립싱크 큐 배열을 생성한다.
 */
export function buildMovieRhubarbLipSyncDocument(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): RhubarbLipSyncDocument {
  const totalSec = Number(totalMovieTimelineDurationSec(timeline).toFixed(3));
  const rawCues: RhubarbLipSyncCueEntry[] = [];
  let cursorSec = 0;

  for (const clip of timeline.clips) {
    const durSec = effectiveClipDurationSec(clip);
    const clipStartSec = cursorSec;
    const clipEndSec = cursorSec + durSec;
    cursorSec = clipEndSec;

    const cleanDialogue = stripSpeakerPrefix(clip.cutSubtitleKo);
    const speaker = resolveClipSpeaker(clip.sourceCutId, clip.cutSubtitleKo, doc);
    const startFrame = Math.max(1, Math.round(clipStartSec * XSHEET_FPS) + 1);
    const endFrame = Math.max(startFrame, Math.round(clipEndSec * XSHEET_FPS));
    const frameCues = cleanDialogue
      ? decomposeHangulTextToLipSyncTrack(cleanDialogue, startFrame, endFrame)
      : [];

    if (frameCues.length === 0) {
      rawCues.push({
        start: Number(clipStartSec.toFixed(3)),
        end: Number(clipEndSec.toFixed(3)),
        value: "A",
        koreanViseme: "M",
        syllable: "",
        speaker,
      });
      continue;
    }

    const firstCueSec = Math.max(clipStartSec, (frameCues[0]!.frame - 1) / XSHEET_FPS);
    if (firstCueSec > clipStartSec + 0.01) {
      rawCues.push({
        start: Number(clipStartSec.toFixed(3)),
        end: Number(firstCueSec.toFixed(3)),
        value: "A",
        koreanViseme: "M",
        syllable: "",
        speaker,
      });
    }

    for (let i = 0; i < frameCues.length; i += 1) {
      const curr = frameCues[i]!;
      const next = frameCues[i + 1];
      const segStart = Math.max(clipStartSec, (curr.frame - 1) / XSHEET_FPS);
      const segEnd = next
        ? Math.min(clipEndSec, Math.max(segStart + 1 / XSHEET_FPS, (next.frame - 1) / XSHEET_FPS))
        : clipEndSec;
      const target = KOREAN_VISEME_TARGETS[curr.mouth];
      rawCues.push({
        start: Number(segStart.toFixed(3)),
        end: Number(segEnd.toFixed(3)),
        value: target.rhubarbShape,
        koreanViseme: curr.mouth,
        syllable: curr.syllable,
        speaker,
      });
    }
  }

  // 연속 동일 무음 폐구('A'/'M') 구간 병합으로 깔끔한 키프레임 시트 유지
  const merged: RhubarbLipSyncCueEntry[] = [];
  for (const cue of rawCues) {
    if (cue.end <= cue.start) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.koreanViseme === "M" &&
      cue.koreanViseme === "M" &&
      prev.syllable === "" &&
      cue.syllable === "" &&
      Math.abs(cue.start - prev.end) < 0.005
    ) {
      merged[merged.length - 1] = { ...prev, end: cue.end };
    } else {
      merged.push(cue);
    }
  }

  const safeName = (projectTitle.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
  return {
    metadata: {
      soundFile: `${safeName}-mastered-16lufs.wav`,
      duration: totalSec,
      fps: 24,
      generator: "toonstudio-korean-coarticulatory-lipsync",
    },
    mouthCues: merged,
  };
}

export function buildMovieRhubarbLipSyncJson(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): string {
  return JSON.stringify(buildMovieRhubarbLipSyncDocument(projectTitle, timeline, doc), null, 2);
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * 현재 재생 위치(`playheadSec`)에서의 조음 동화(Co-Articulation) 보간된 실시간 입모양(개구량·입술 폭·음절)을 계산한다.
 */
export function resolveMovieVisemeAtTime(
  timeline: StoryMovieTimelineState,
  playheadSec: number,
  doc?: PlotrDocumentState,
): LiveMovieVisemeFrameState {
  const clampedSec = Math.max(0, playheadSec);
  const frameNumber = Math.max(1, Math.floor(clampedSec * XSHEET_FPS) + 1);
  const sheet = buildMovieRhubarbLipSyncDocument("", timeline, doc);

  if (sheet.mouthCues.length === 0) {
    return {
      frameNumber,
      koreanViseme: "M",
      rhubarbShape: "A",
      syllable: "",
      speaker: "",
      jawOpenRatio: KOREAN_VISEME_TARGETS.M.jawOpen,
      lipSpreadRatio: KOREAN_VISEME_TARGETS.M.lipSpread,
      isSpeaking: false,
    };
  }

  let activeIdx = sheet.mouthCues.length - 1;
  for (let i = 0; i < sheet.mouthCues.length; i += 1) {
    const cue = sheet.mouthCues[i]!;
    if (clampedSec >= cue.start && clampedSec < cue.end) {
      activeIdx = i;
      break;
    }
  }

  const curr = sheet.mouthCues[activeIdx]!;
  const next = sheet.mouthCues[Math.min(sheet.mouthCues.length - 1, activeIdx + 1)]!;
  const currTarget = KOREAN_VISEME_TARGETS[curr.koreanViseme];
  const nextTarget = KOREAN_VISEME_TARGETS[next.koreanViseme];
  const span = Math.max(0.02, curr.end - curr.start);
  const localProgress = (clampedSec - curr.start) / span;
  // 음절 후반 35% 구간에서 다음 음절 목표 입모양으로 부드럽게 선행 조음 동화(Co-articulation)
  const blend = localProgress > 0.65 ? smoothstep((localProgress - 0.65) / 0.35) * 0.65 : 0;

  const jawOpenRatio = Number(
    (currTarget.jawOpen * (1 - blend) + nextTarget.jawOpen * blend).toFixed(3),
  );
  const lipSpreadRatio = Number(
    (currTarget.lipSpread * (1 - blend) + nextTarget.lipSpread * blend).toFixed(3),
  );

  return {
    frameNumber,
    koreanViseme: curr.koreanViseme,
    rhubarbShape: curr.value,
    syllable: curr.syllable,
    speaker: curr.speaker,
    jawOpenRatio,
    lipSpreadRatio,
    isSpeaking: curr.koreanViseme !== "M" || curr.syllable !== "",
  };
}

/**
 * 대사 음절 타이밍 검수용 2-포먼트(F1/F2 Klatt 공명 필터) 한국어 모음 가이드 보이스 트랙 WAV를 무할당 루프로 합성한다.
 */
export function synthesizeKoreanFormantGuideWavBytes(
  timeline: StoryMovieTimelineState,
  sampleRate = 11_025,
  doc?: PlotrDocumentState,
): Uint8Array {
  const sheet = buildMovieRhubarbLipSyncDocument("", timeline, doc);
  const totalSec = Math.max(0.5, Math.min(90, sheet.metadata.duration || 0.5));
  const frameCount = Math.max(1, Math.round(totalSec * sampleRate));
  const left = new Float32Array(frameCount);
  const right = new Float32Array(frameCount);

  let phase = 0;
  let y1F1 = 0, y2F1 = 0;
  let y1F2 = 0, y2F2 = 0;
  const twoPi = Math.PI * 2;

  for (const cue of sheet.mouthCues) {
    if (cue.koreanViseme === "M" && !cue.syllable) continue;
    const target = KOREAN_VISEME_TARGETS[cue.koreanViseme];
    const startSample = Math.max(0, Math.floor(cue.start * sampleRate));
    const endSample = Math.min(frameCount, Math.ceil(cue.end * sampleRate));
    const segLen = Math.max(1, endSample - startSample);

    // 2극 공명기 계수 (대역폭 BW1 = 90Hz, BW2 = 130Hz)
    const r1 = Math.exp((-Math.PI * 90) / sampleRate);
    const a1F1 = -2 * r1 * Math.cos((twoPi * target.f1Hz) / sampleRate);
    const a2F1 = r1 * r1;
    const g1 = 1 - r1;

    const r2 = Math.exp((-Math.PI * 130) / sampleRate);
    const a1F2 = -2 * r2 * Math.cos((twoPi * target.f2Hz) / sampleRate);
    const a2F2 = r2 * r2;
    const g2 = (1 - r2) * 0.55;

    for (let s = startSample; s < endSample; s += 1) {
      const rel = (s - startSample) / segLen;
      // 자연스러운 음절 어택·릴리스 엔벨로프
      const env = Math.sin(Math.PI * Math.min(1, rel)) ** 0.45;
      const f0Hz = 168 + 14 * Math.sin(rel * Math.PI);
      phase += f0Hz / sampleRate;
      if (phase >= 1) phase -= 1;
      // 부드러운 Rosenberg 성문 파형 근사
      const glottal = phase < 0.42 ? 0.5 * (1 - Math.cos((Math.PI * phase) / 0.42)) - 0.45 : -0.45 * Math.exp(-(phase - 0.42) * 6);

      const out1 = g1 * glottal - a1F1 * y1F1 - a2F1 * y2F1;
      y2F1 = y1F1;
      y1F1 = out1;

      const out2 = g2 * glottal - a1F2 * y1F2 - a2F2 * y2F2;
      y2F2 = y1F2;
      y1F2 = out2;

      const sample = Math.max(-0.85, Math.min(0.85, (out1 + out2) * env * 0.42));
      left[s] = sample;
      right[s] = sample;
    }
  }

  const dataBytes = frameCount * 4;
  const wav = new Uint8Array(44 + dataBytes);
  const view = new DataView(wav.buffer);
  const write4 = (off: number, s: string) => {
    for (let i = 0; i < 4; i += 1) wav[off + i] = s.charCodeAt(i);
  };
  write4(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  write4(8, "WAVE");
  write4(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  write4(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < frameCount; i += 1) {
    const pcmL = Math.max(-32_768, Math.min(32_767, Math.round((left[i] ?? 0) * 30_000)));
    const pcmR = Math.max(-32_768, Math.min(32_767, Math.round((right[i] ?? 0) * 30_000)));
    view.setInt16(44 + i * 4, pcmL, true);
    view.setInt16(46 + i * 4, pcmR, true);
  }
  return wav;
}
