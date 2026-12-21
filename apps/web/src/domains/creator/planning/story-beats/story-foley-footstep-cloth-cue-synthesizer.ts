/**
 * 지문 기반 폴리 효과음(Foley Spotting: 구두 발걸음 · 의상 스침 · 금속/검극 · 문/소품 충격) 자동 스포팅 추출기 &
 * 물리 공진 모달 합성 `16-bit PCM RIFF WAVE` 폴리 스템(`.foley.wav`) 및 스포팅 시트(`.foley.tsv`) 컴파일러.
 *
 * - 선할당 `Float32Array` 감쇠 정현파 공진기 + 대역 제한 노이즈 엔벨로프로
 *   무외부의존성 온디바이스 폴리 가이드 오디오 트랙을 합성한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export type FoleySurfaceCategory =
  | "footstep-stone"
  | "cloth-rustle"
  | "metallic-clink"
  | "door-prop-thud";

export interface FoleySpottingCue {
  readonly cueNumber: number;
  readonly cutOrderNumber: number;
  readonly category: FoleySurfaceCategory;
  readonly labelKo: string;
  readonly triggerTimeSec: number;
  readonly durationSec: number;
  readonly triggerExcerpt: string;
}

const FOLEY_LABEL_KO: Readonly<Record<FoleySurfaceCategory, string>> = Object.freeze({
  "footstep-stone": "구두·석재 발걸음",
  "cloth-rustle": "망토·의상 스침",
  "metallic-clink": "검극·금속 마찰",
  "door-prop-thud": "문·소품 착지음",
});

function inferCutFoleyCategories(text: string): readonly FoleySurfaceCategory[] {
  const found: FoleySurfaceCategory[] = [];
  if (/걸어|발걸음|구두|계단|달려|다가가|멈춰/u.test(text)) {
    found.push("footstep-stone");
  }
  if (/옷|망토|돌아서|소매|드레스|바람|몸을\s*돌/u.test(text)) {
    found.push("cloth-rustle");
  }
  if (/검|단검|창|금속|열쇠|챙|시계|사슬|반지/u.test(text)) {
    found.push("metallic-clink");
  }
  if (/문|책상|잔|서류|내려놓|닫히|열리|쾅|의자/u.test(text)) {
    found.push("door-prop-thud");
  }
  if (found.length === 0) {
    found.push("cloth-rustle");
  }
  return found.slice(0, 2);
}

export function extractFoleySpottingCues(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): readonly FoleySpottingCue[] {
  const cutMap = new Map(doc?.cuts.map((c) => [c.id, c]) ?? []);
  const cues: FoleySpottingCue[] = [];
  let cursorSec = 0;

  timeline.clips.forEach((clip, idx) => {
    const dur = Math.max(0.4, effectiveClipDurationSec(clip));
    const cut = cutMap.get(clip.sourceCutId);
    const desc = cut
      ? `${cut.actionSummary} ${cut.sfxText} ${cut.compositionBrief}`
      : `${clip.labelKo} ${clip.cutSubtitleKo}`;
    const cats = inferCutFoleyCategories(desc);

    cats.forEach((cat, subIdx) => {
      const offset = Math.min(dur * 0.7, 0.14 + subIdx * 0.42);
      const cueDur = cat === "cloth-rustle" ? 0.32 : 0.22;
      cues.push({
        cueNumber: cues.length + 1,
        cutOrderNumber: idx + 1,
        category: cat,
        labelKo: FOLEY_LABEL_KO[cat],
        triggerTimeSec: Number((cursorSec + offset).toFixed(3)),
        durationSec: cueDur,
        triggerExcerpt: desc.trim().slice(0, 32) || clip.labelKo,
      });
    });

    cursorSec += dur;
  });

  return cues;
}

export function synthesizeFoleyStemWavBytes(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
  sampleRate = 11_025,
): {
  readonly wavBytes: Uint8Array;
  readonly cues: readonly FoleySpottingCue[];
} {
  const cues = extractFoleySpottingCues(timeline, doc);
  const totalSec = Math.min(60, Math.max(0.5, totalMovieTimelineDurationSec(timeline)));
  const totalSamples = Math.max(64, Math.round(totalSec * sampleRate));

  // 선할당 Float32Array 모노 오디오 믹스 버퍼
  const pcmFloat = new Float32Array(totalSamples);

  let lcg = 0x5f3759df;
  const nextNoise = (): number => {
    lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
    return (lcg / 0xffffffff) * 2 - 1;
  };

  for (const cue of cues) {
    const startSample = Math.floor(cue.triggerTimeSec * sampleRate);
    const lenSamples = Math.max(16, Math.floor(cue.durationSec * sampleRate));

    for (let s = 0; s < lenSamples; s += 1) {
      const idx = startSample + s;
      if (idx >= totalSamples) break;
      const t = s / sampleRate;
      const noise = nextNoise();
      let sample: number;

      if (cue.category === "footstep-stone") {
        const env = Math.exp(-t * 28);
        sample = (Math.sin(2 * Math.PI * 135 * t) * 0.65 + noise * 0.35) * env * 0.55;
      } else if (cue.category === "metallic-clink") {
        const env = Math.exp(-t * 18);
        sample =
          (Math.sin(2 * Math.PI * 1480 * t) * 0.55 +
            Math.sin(2 * Math.PI * 2310 * t) * 0.45) *
          env *
          0.48;
      } else if (cue.category === "door-prop-thud") {
        const env = Math.exp(-t * 22);
        sample = (Math.sin(2 * Math.PI * 86 * t) * 0.78 + noise * 0.22) * env * 0.6;
      } else {
        // cloth-rustle: 부드러운 벨 모양 노이즈 스윕
        const u = s / lenSamples;
        const bell = Math.sin(Math.PI * u);
        sample = noise * bell * 0.24;
      }

      pcmFloat[idx] = Math.max(-0.98, Math.min(0.98, (pcmFloat[idx] ?? 0) + sample));
    }
  }

  const dataByteLen = totalSamples * 2;
  const out = new Uint8Array(44 + dataByteLen);
  const view = new DataView(out.buffer);
  const writeAscii = (off: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) out[off + i] = str.charCodeAt(i);
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLen, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataByteLen, true);

  for (let i = 0; i < totalSamples; i += 1) {
    const v = Math.max(-1, Math.min(1, pcmFloat[i] ?? 0));
    view.setInt16(44 + i * 2, Math.round(v * 32767), true);
  }

  return { wavBytes: out, cues };
}

export function exportFoleySpottingSheetTsv(
  cues: readonly FoleySpottingCue[],
): string {
  const header = [
    "cue_no",
    "cut_no",
    "trigger_sec",
    "duration_sec",
    "foley_category",
    "label_ko",
    "stage_excerpt",
  ].join("\t");

  const rows = cues.map((c) =>
    [
      c.cueNumber,
      `#${c.cutOrderNumber}`,
      c.triggerTimeSec.toFixed(3),
      c.durationSec.toFixed(2),
      c.category,
      c.labelKo,
      c.triggerExcerpt.replace(/[\t\r\n]+/gu, " "),
    ].join("\t"),
  );

  return [header, ...rows].join("\n");
}
