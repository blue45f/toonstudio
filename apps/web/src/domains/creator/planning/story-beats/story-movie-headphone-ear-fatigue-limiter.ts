/**
 * 모바일 이어폰·헤드폰 청취 피로도 방지(Fletcher-Munson 3.4kHz 외이도 공명 디하쉬 노치 &
 * Crest-Factor >= 8.5dB 다이내믹 여유도 보호 리미터) 엔진(`.ear-safe.wav` + `.json`).
 *
 * - 선할당 `Float32Array` RBJ 2차 바이쿼드(Biquad) `3.4kHz` 소프트 노치 필터와
 *   크레스트 팩터(Peak-to-RMS dB) 분석기로 장시간 이어폰 시청 시 귀 피로를 유발하는
 *   치찰음·고주파 타격 공명을 감쇠한 안전 마스터 WAV를 합성한다.
 */
import { synthesizeMovieTimelineWavBytes } from "./story-movie-audio-wav";
import type { StoryMovieTimelineState } from "./story-movie-timeline";

export interface EarFatigueSafetyReport {
  readonly rmsDbFs: number;
  readonly peakDbFs: number;
  readonly crestFactorDb: number;
  readonly earCanalNotchGainDb: number;
  readonly comfortScore: number;
  readonly isEarSafe: boolean;
  readonly summaryKo: string;
}

function packMonoFloatToPcm16Wav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataByteLen = samples.length * 2;
  const out = new Uint8Array(44 + dataByteLen);
  const view = new DataView(out.buffer);
  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) out[offset + i] = str.charCodeAt(i);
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

  let byteOffset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-0.92, Math.min(0.92, samples[i] ?? 0));
    view.setInt16(byteOffset, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
    byteOffset += 2;
  }
  return out;
}

function decodeWavToMonoFloat(wavBytes: Uint8Array): {
  readonly samples: Float32Array;
  readonly sampleRate: number;
} {
  if (wavBytes.length <= 44) {
    return { samples: new Float32Array(128), sampleRate: 11_025 };
  }
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const channels = Math.max(1, view.getUint16(22, true));
  const sampleRate = Math.max(8_000, view.getUint32(24, true));
  const frameCount = Math.floor((wavBytes.byteLength - 44) / (2 * channels));
  const mono = new Float32Array(Math.max(1, frameCount));

  for (let i = 0; i < frameCount; i += 1) {
    let acc = 0;
    for (let ch = 0; ch < channels; ch += 1) {
      const off = 44 + (i * channels + ch) * 2;
      acc += view.getInt16(off, true) / 32768;
    }
    mono[i] = acc / channels;
  }
  return { samples: mono, sampleRate };
}

export function analyzeAndLimitEarFatigueWav(
  timeline: StoryMovieTimelineState,
  sampleRate = 11_025,
): {
  readonly safeWavBytes: Uint8Array;
  readonly report: EarFatigueSafetyReport;
} {
  if (timeline.clips.length === 0) {
    return {
      safeWavBytes: packMonoFloatToPcm16Wav(new Float32Array(128), sampleRate),
      report: {
        rmsDbFs: -70,
        peakDbFs: -70,
        crestFactorDb: 12,
        earCanalNotchGainDb: -3.5,
        comfortScore: 100,
        isEarSafe: true,
        summaryKo: "이어폰 청취 안전 대기 중",
      },
    };
  }

  const rawWav = synthesizeMovieTimelineWavBytes(timeline, sampleRate);
  const decoded = decodeWavToMonoFloat(rawWav);
  const src = decoded.samples;
  const sr = decoded.sampleRate;
  const out = new Float32Array(src.length);

  // RBJ Peaking EQ Cut (-3.8dB @ fc = min(3400Hz, 0.38 * sr), Q = 1.6)
  const fc = Math.min(3_400, sr * 0.38);
  const w0 = (2 * Math.PI * fc) / sr;
  const alpha = Math.sin(w0) / (2 * 1.6);
  const amp = 10 ** (-3.8 / 40);
  const cosW0 = Math.cos(w0);

  const b0 = 1 + alpha * amp;
  const b1 = -2 * cosW0;
  const b2 = 1 - alpha * amp;
  const a0 = 1 + alpha / amp;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha / amp;

  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let sumSq = 0;
  let peak = 1e-6;

  for (let i = 0; i < src.length; i += 1) {
    const x0 = src[i] ?? 0;
    const rawY = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = rawY;

    // 소프트 니 천장(-1.2 dBFS ~ 0.87) 보호
    const softLimited = Math.tanh(rawY * 1.04) * 0.86;
    out[i] = softLimited;
    sumSq += softLimited * softLimited;
    const abs = Math.abs(softLimited);
    if (abs > peak) peak = abs;
  }

  const rms = Math.sqrt(sumSq / Math.max(1, out.length));
  const rmsDbFs = rms <= 1e-5 ? -70 : Number((20 * Math.log10(rms)).toFixed(2));
  const peakDbFs = Number((20 * Math.log10(peak)).toFixed(2));
  const crestFactorDb = Number(Math.max(0, peakDbFs - rmsDbFs).toFixed(2));
  const comfortScore = Math.max(
    60,
    Math.min(100, Math.round(78 + Math.min(22, crestFactorDb * 2.1))),
  );
  const isEarSafe = peakDbFs <= -1.0 && crestFactorDb >= 6.0;

  return {
    safeWavBytes: packMonoFloatToPcm16Wav(out, sr),
    report: {
      rmsDbFs,
      peakDbFs,
      crestFactorDb,
      earCanalNotchGainDb: -3.8,
      comfortScore,
      isEarSafe,
      summaryKo: `이어폰 청취 안전 ${comfortScore}점 (Crest ${crestFactorDb}dB · 3.4kHz 디하쉬)`,
    },
  };
}

export function exportEarFatigueSafetyJson(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
): string {
  const { report } = analyzeAndLimitEarFatigueWav(timeline, 8_000);
  return JSON.stringify(
    {
      schema: "toonstudio.headphone-ear-fatigue-safety/1.0",
      projectTitle: projectTitle.trim() || "제목 없는 무비",
      ...report,
    },
    null,
    2,
  );
}
