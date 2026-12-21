/**
 * 장소 공간 체적 기반 Sabine 잔향 시간($RT_{60} = 0.161 V / A$) 음향 시뮬레이터 &
 * Schroeder 콤·올패스 무할당 공간 잔향 WAV 컨볼버(`.reverb.wav` / `.acoustics.json`).
 *
 * - 컷별 `locationName`에서 공간 체적($\text{m}^3$)과 흡음 계수를 추론해 $RT_{60}$을 계산하고,
 *   선할당 `Float32Array` 원형 지연 라인(3병렬 콤 + 1단 올패스, 내부 루프 힙 할당 0)으로
 *   공간감이 살아 있는 16-bit PCM RIFF WAVE 공간 대사·룸톤 가이드를 합성한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface ClipSabineRoomAcoustic {
  readonly clipId: string;
  readonly locationLabelKo: string;
  readonly roomVolumeM3: number;
  readonly absorptionSabins: number;
  readonly rt60Sec: number;
  readonly wetMixRatio: number;
}

export interface EpisodeRoomAcousticsReport {
  readonly clipAcoustics: readonly ClipSabineRoomAcoustic[];
  readonly meanRt60Sec: number;
  readonly summaryKo: string;
}

function packMonoFloatToPcm16Wav(samples: Float32Array, sampleRate: number): Uint8Array {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buf = new Uint8Array(44 + dataBytes);
  const view = new DataView(buf.buffer);
  const writeFourCc = (off: number, str: string) => {
    for (let i = 0; i < 4; i += 1) buf[off + i] = str.charCodeAt(i);
  };
  writeFourCc(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeFourCc(8, "WAVE");
  writeFourCc(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeFourCc(36, "data");
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < numSamples; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return buf;
}

function inferRoomGeometryFromLocation(locationRaw: string): {
  readonly labelKo: string;
  readonly volumeM3: number;
  readonly absorptionSabins: number;
  readonly wetMix: number;
} {
  const loc = locationRaw.trim();
  if (/성당|대신전|연회장|대강당|지하\s*던전|동굴|역사/u.test(loc)) {
    return { labelKo: loc || "대형 홀", volumeM3: 4200, absorptionSabins: 480, wetMix: 0.42 };
  }
  if (/복도|계단실|주차장|창고|터널/u.test(loc)) {
    return { labelKo: loc || "반사형 복도", volumeM3: 620, absorptionSabins: 115, wetMix: 0.34 };
  }
  if (/옥상|정원|거리|숲|광장|야외|해변/u.test(loc)) {
    return { labelKo: loc || "개방 야외", volumeM3: 180, absorptionSabins: 175, wetMix: 0.12 };
  }
  return { labelKo: loc || "실내 방", volumeM3: 110, absorptionSabins: 42, wetMix: 0.24 };
}

export function analyzeMovieSabineRoomAcoustics(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): EpisodeRoomAcousticsReport {
  const cutById = new Map<string, PlotrCutCard>(
    (doc?.cuts ?? []).map((c) => [c.id, c]),
  );
  const clipAcoustics: ClipSabineRoomAcoustic[] = [];
  let sumRt60 = 0;

  for (const clip of timeline.clips) {
    const cut = cutById.get(clip.sourceCutId);
    const geom = inferRoomGeometryFromLocation(cut?.locationName ?? clip.labelKo);
    const rt60Sec = Number(
      Math.max(0.12, Math.min(2.6, (0.161 * geom.volumeM3) / geom.absorptionSabins)).toFixed(2),
    );
    sumRt60 += rt60Sec;
    clipAcoustics.push({
      clipId: clip.id,
      locationLabelKo: geom.labelKo,
      roomVolumeM3: geom.volumeM3,
      absorptionSabins: geom.absorptionSabins,
      rt60Sec,
      wetMixRatio: geom.wetMix,
    });
  }

  const meanRt60Sec =
    clipAcoustics.length > 0
      ? Number((sumRt60 / clipAcoustics.length).toFixed(2))
      : 0.35;

  return {
    clipAcoustics,
    meanRt60Sec,
    summaryKo: `Sabine 평균 잔향 RT60 ${meanRt60Sec}s (${clipAcoustics.length}클립)`,
  };
}

export function synthesizeSabineRoomReverbWavBytes(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
  sampleRate = 11_025,
): {
  readonly wavBytes: Uint8Array;
  readonly report: EpisodeRoomAcousticsReport;
} {
  const report = analyzeMovieSabineRoomAcoustics(timeline, doc);
  const totalSec = Math.max(0.5, Math.min(180, totalMovieTimelineDurationSec(timeline)));
  const totalSamples = Math.max(64, Math.round(totalSec * sampleRate));

  // 선할당 Float32Array 드라이·웨트 버퍼 및 Schroeder 3병렬 콤 + 1단 올패스 원형 지연선
  const dry = new Float32Array(totalSamples);
  const wetOut = new Float32Array(totalSamples);
  const d1 = Math.max(37, Math.round(sampleRate * 0.0297));
  const d2 = Math.max(53, Math.round(sampleRate * 0.0371));
  const d3 = Math.max(71, Math.round(sampleRate * 0.0411));
  const dAp = Math.max(23, Math.round(sampleRate * 0.0097));
  const comb1 = new Float32Array(d1);
  const comb2 = new Float32Array(d2);
  const comb3 = new Float32Array(d3);
  const allpass = new Float32Array(dAp);

  let cursorSample = 0;
  for (let i = 0; i < timeline.clips.length; i += 1) {
    const clip = timeline.clips[i]!;
    const ac = report.clipAcoustics[i]!;
    const clipSamples = Math.max(1, Math.round(effectiveClipDurationSec(clip) * sampleRate));
    const endSample = Math.min(totalSamples, cursorSample + clipSamples);
    const baseFreq = 165 + (i % 4) * 28;

    for (let s = cursorSample; s < endSample; s += 1) {
      const localT = (s - cursorSample) / sampleRate;
      const pulseEnv = localT < 0.24 ? Math.exp(-localT * 14) : 0;
      const sustainEnv = clip.cutSubtitleKo.trim()
        ? 0.22 * Math.exp(-localT * 1.4) * (0.6 + 0.4 * Math.sin(localT * 18))
        : 0.08 * Math.exp(-localT * 2.1);
      dry[s] =
        (Math.sin(2 * Math.PI * baseFreq * localT) * 0.65 +
          Math.sin(2 * Math.PI * baseFreq * 2.02 * localT) * 0.35) *
        (pulseEnv * 0.6 + sustainEnv) *
        (0.75 + ac.wetMixRatio * 0.4);
    }
    cursorSample = endSample;
  }

  const gBase = Math.max(0.42, Math.min(0.86, 0.48 + report.meanRt60Sec * 0.22));
  let idx1 = 0;
  let idx2 = 0;
  let idx3 = 0;
  let idxAp = 0;

  for (let n = 0; n < totalSamples; n += 1) {
    const x = dry[n] ?? 0;
    const y1 = comb1[idx1] ?? 0;
    const y2 = comb2[idx2] ?? 0;
    const y3 = comb3[idx3] ?? 0;
    comb1[idx1] = x + y1 * gBase;
    comb2[idx2] = x + y2 * (gBase * 0.96);
    comb3[idx3] = x + y3 * (gBase * 0.92);
    idx1 = (idx1 + 1) % d1;
    idx2 = (idx2 + 1) % d2;
    idx3 = (idx3 + 1) % d3;

    const combSum = (y1 + y2 + y3) * 0.333;
    const bufAp = allpass[idxAp] ?? 0;
    const apOut = -0.5 * combSum + bufAp;
    allpass[idxAp] = combSum + 0.5 * apOut;
    idxAp = (idxAp + 1) % dAp;

    const mixed = x * 0.68 + apOut * 0.38;
    wetOut[n] = mixed < -0.98 ? -0.98 : mixed > 0.98 ? 0.98 : mixed;
  }

  return {
    wavBytes: packMonoFloatToPcm16Wav(wetOut, sampleRate),
    report,
  };
}

export function exportSabineRoomAcousticsJson(
  title: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): string {
  const report = analyzeMovieSabineRoomAcoustics(timeline, doc);
  return JSON.stringify(
    {
      standard: "ToonStudio-Sabine-Room-Acoustics-v1",
      title,
      ...report,
    },
    null,
    2,
  );
}
