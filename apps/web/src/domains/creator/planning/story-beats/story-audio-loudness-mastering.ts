/**
 * ITU-R BS.1770 K-가중 통합 라우드니스(`-16.0 LUFS`) 계측기 및
 * 대사·전역 자막 구간 자동 덕킹(Dialogue Auto-Ducking) 방송 표준 오디오 마스터링 커널.
 */
import {
  MAX_MOVIE_AUDIO_SECONDS,
  MOVIE_AUDIO_SAMPLE_RATE,
  synthesizeMovieTimelineWavBytes,
} from "./story-movie-audio-wav";
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface WavLoudnessReport {
  readonly integratedLufs: number;
  readonly peakDbFs: number;
  readonly sampleRate: number;
  readonly channels: number;
  readonly durationSec: number;
}

/**
 * 16비트 PCM RIFF WAV 버퍼에 K-가중 고역 프리엠퍼시스 + 저역 RLB 필터를 적용해
 * 통합 라우드니스(`LUFS`)와 샘플 피크(`dBFS`)를 무할당 스칼라 루프로 측정한다.
 */
export function measureWavLoudnessLufs(wavBytes: Uint8Array): WavLoudnessReport {
  if (wavBytes.byteLength <= 44) {
    return { integratedLufs: -70, peakDbFs: -70, sampleRate: 22_050, channels: 1, durationSec: 0 };
  }
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const channels = Math.max(1, Math.min(2, view.getUint16(22, true)));
  const sampleRate = Math.max(8_000, view.getUint32(24, true));
  const blockAlign = channels * 2;
  const totalFrames = Math.floor((wavBytes.byteLength - 44) / blockAlign);
  if (totalFrames <= 0) {
    return { integratedLufs: -70, peakDbFs: -70, sampleRate, channels, durationSec: 0 };
  }

  let hpPrevInL = 0;
  let hpPrevOutL = 0;
  let hpPrevInR = 0;
  let hpPrevOutR = 0;
  const hpAlpha = sampleRate / (sampleRate + 2 * Math.PI * 60);

  let energySum = 0;
  let activeFrames = 0;
  let peakAbs = 1e-7;

  for (let f = 0; f < totalFrames; f += 1) {
    const off = 44 + f * blockAlign;
    const rawL = view.getInt16(off, true) / 32_768;
    const rawR = channels === 2 ? view.getInt16(off + 2, true) / 32_768 : rawL;

    const absMax = Math.max(Math.abs(rawL), Math.abs(rawR));
    if (absMax > peakAbs) peakAbs = absMax;

    const hpL = hpAlpha * (hpPrevOutL + rawL - hpPrevInL);
    const shelfL = hpL + 0.55 * (rawL - hpPrevInL);
    hpPrevInL = rawL;
    hpPrevOutL = hpL;

    const hpR = hpAlpha * (hpPrevOutR + rawR - hpPrevInR);
    const shelfR = hpR + 0.55 * (rawR - hpPrevInR);
    hpPrevInR = rawR;
    hpPrevOutR = hpR;

    const framePower = channels === 2 ? 0.5 * (shelfL * shelfL + shelfR * shelfR) : shelfL * shelfL;
    if (framePower > 1e-7) {
      energySum += framePower;
      activeFrames += 1;
    }
  }

  const meanSquare = activeFrames > 0 ? energySum / activeFrames : 0;
  const integratedLufs =
    meanSquare > 1e-10 ? Number(Math.max(-70, -0.691 + 10 * Math.log10(meanSquare)).toFixed(2)) : -70;
  const peakDbFs = Number((20 * Math.log10(peakAbs)).toFixed(2));

  return {
    integratedLufs,
    peakDbFs,
    sampleRate,
    channels,
    durationSec: Number((totalFrames / sampleRate).toFixed(2)),
  };
}

/**
 * 대사·전역 자막 구간에서 배경 폴리 효과음을 `-7.5dB`(`0.42x`) 부드럽게 자동 덕킹하고,
 * 웹툰 무비·유튜브·쇼츠 표준 라우드니스(`targetLufs = -16.0 LUFS`, 천장 `-1.0 dBFS`)로 마스터링된 WAV를 반환한다.
 */
export function masterMovieTimelineWavBroadcastLufs(
  timeline: StoryMovieTimelineState,
  options?: {
    readonly sampleRate?: number;
    readonly targetLufs?: number;
    readonly duckingGain?: number;
  },
): {
  readonly wavBytes: Uint8Array;
  readonly beforeReport: WavLoudnessReport;
  readonly afterReport: WavLoudnessReport;
  readonly duckedWindowCount: number;
} {
  const durationSec = totalMovieTimelineDurationSec(timeline);
  if (!Number.isFinite(durationSec) || durationSec > MAX_MOVIE_AUDIO_SECONDS) {
    throw new RangeError("Movie soundtrack exceeds supported duration");
  }
  const sampleRate = options?.sampleRate ?? MOVIE_AUDIO_SAMPLE_RATE;
  const targetLufs = options?.targetLufs ?? -16.0;
  const duckGainTarget = Math.max(0.15, Math.min(1, options?.duckingGain ?? 0.42));

  const rawWav = synthesizeMovieTimelineWavBytes(timeline, sampleRate);
  const beforeReport = measureWavLoudnessLufs(rawWav);
  const outWav = new Uint8Array(rawWav);
  const view = new DataView(outWav.buffer, outWav.byteOffset, outWav.byteLength);
  const channels = Math.max(1, Math.min(2, view.getUint16(22, true)));
  const safeRate = Math.max(8_000, view.getUint32(24, true));
  const blockAlign = channels * 2;
  const totalFrames = Math.floor((outWav.byteLength - 44) / blockAlign);

  const speechWindows: { readonly s0: number; readonly s1: number }[] = [];
  let cursorSec = 0;
  for (const clip of timeline.clips) {
    const dur = effectiveClipDurationSec(clip);
    if (clip.cutSubtitleKo.trim().length > 0) {
      speechWindows.push({
        s0: cursorSec + Math.min(0.12, dur * 0.1),
        s1: cursorSec + Math.max(0.2, dur * 0.88),
      });
    }
    cursorSec += dur;
  }
  for (const gsub of timeline.globalSubtitles) {
    if (gsub.textKo.trim().length > 0 && gsub.endSec > gsub.startSec) {
      speechWindows.push({ s0: gsub.startSec, s1: gsub.endSec });
    }
  }

  const rampSec = 0.08;
  if (speechWindows.length > 0) {
    for (let f = 0; f < totalFrames; f += 1) {
      const t = f / safeRate;
      let env = 1;
      for (let w = 0; w < speechWindows.length; w += 1) {
        const win = speechWindows[w]!;
        if (t >= win.s0 && t <= win.s1) {
          const dIn = Math.min(1, (t - win.s0) / rampSec);
          const dOut = Math.min(1, (win.s1 - t) / rampSec);
          const weight = 0.5 * (1 - Math.cos(Math.PI * Math.min(dIn, dOut)));
          const g = 1 - weight * (1 - duckGainTarget);
          if (g < env) env = g;
        }
      }
      if (env < 0.999) {
        const off = 44 + f * blockAlign;
        view.setInt16(off, Math.round(view.getInt16(off, true) * env), true);
        if (channels === 2) {
          view.setInt16(off + 2, Math.round(view.getInt16(off + 2, true) * env), true);
        }
      }
    }
  }

  const midReport = measureWavLoudnessLufs(outWav);
  if (midReport.integratedLufs > -68) {
    const deltaDb = Math.max(-18, Math.min(24, targetLufs - midReport.integratedLufs));
    const linearGain = Math.pow(10, deltaDb / 20);
    const ceiling = 0.89125;

    for (let f = 0; f < totalFrames; f += 1) {
      const off = 44 + f * blockAlign;
      for (let ch = 0; ch < channels; ch += 1) {
        const s = (view.getInt16(off + ch * 2, true) / 32_768) * linearGain;
        const abs = Math.abs(s);
        const limited =
          abs <= ceiling * 0.85 ? s : Math.sign(s) * ceiling * Math.tanh(abs / ceiling);
        view.setInt16(
          off + ch * 2,
          Math.max(-32_767, Math.min(32_767, Math.round(limited * 32_767))),
          true,
        );
      }
    }
  }

  const afterReport = measureWavLoudnessLufs(outWav);
  return {
    wavBytes: outWav,
    beforeReport,
    afterReport,
    duckedWindowCount: speechWindows.length,
  };
}
