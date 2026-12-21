/**
 * 모션 웹툰 회차 오프라인 PCM/WAV 오디오 바운스 및 컨테이너 멀티플렉싱 패킷 빌더.
 *
 * - 브라우저 `AudioContext` 유무와 무관하게 회차(`MotionEpisode`)의 컷별 `sceneMood` 3화음 패드,
 *   `duckingDb` 오토메이션 게인 커브(`buildEpisodeAudioAutomationCurve`), 컷별 `sfxCues` 스팅어를
 *   결정적 16-bit Little-Endian Linear PCM으로 합성한다.
 * - 표준 44바이트 RIFF/WAVE `.wav` 바이트와 MP4(`sowt` 트랙) / WebM(`A_PCM/INT/LIT` 인터리브 블록)
 *   멀티플렉싱 입력을 동시에 생성한다.
 */

import {
  buildEpisodeAudioAutomationCurve,
  sampleAudioGainAtTime,
} from "./motion-webtoon-ducking-envelope";
import {
  clampCutDuration,
  episodeDurationSeconds,
  type MotionEpisode,
  type MotionSceneMood,
} from "./motion-webtoon-model";
import { buildCutSfxCues } from "./motion-webtoon-sfx-auto";
import { sampleMotionDialogueAudio, type MotionDialoguePcm } from "./motion-dialogue-wave";
import {
  FLOW_MUSIC_DEFAULT_GAIN,
  FLOW_MUSIC_MAX_DURATION_SEC,
  sampleMotionCustomBgmAudio,
  type MotionCustomBgmPcm,
} from "./motion-webtoon-flow-music";

export interface MotionAudioBounceOptions {
  readonly sampleRate?: 22050 | 44100;
  readonly channels?: 1 | 2;
  readonly chunkDurationMs?: number;
  readonly masterGain?: number;
  /** 이미 생성·복원된 실제 음성. 이 함수는 네트워크 합성을 시작하지 않는다. */
  readonly dialogueAudio?: MotionDialoguePcm | null;
  /** 세션 메모리로 임포트한 Flow Music 커스텀 BGM PCM. 지정 시 합성 패드 대신 덕킹 커브 아래에 믹스한다. */
  readonly customBgmAudio?: MotionCustomBgmPcm | null;
}

export interface MotionPcmAudioPacket {
  readonly data: Uint8Array;
  readonly timestampUs: number;
  readonly durationUs: number;
}

export interface MotionEpisodeAudioBounceResult {
  readonly pcmS16Le: Uint8Array;
  readonly wavBytes: Uint8Array;
  readonly packets: readonly MotionPcmAudioPacket[];
  readonly sampleRate: 22050 | 44100;
  readonly channels: 1 | 2;
  readonly sampleFrames: number;
  readonly durationSec: number;
  readonly peakAmplitude: number;
}

const WAV_HEADER_BYTES = 44;
const TWO_PI = Math.PI * 2;

const MOOD_CHORD_HZ: Readonly<Record<MotionSceneMood, readonly [number, number, number]>> = {
  battle: [146.83, 174.61, 220.0],
  tension: [130.81, 155.56, 196.0],
  romance: [174.61, 220.0, 261.63],
  daily: [164.81, 207.65, 246.94],
  sad: [123.47, 146.83, 185.0],
  mystery: [138.59, 164.81, 207.65],
  comedy: [196.0, 246.94, 293.66],
  horror: [110.0, 130.81, 155.56],
};

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    target[offset + i] = text.charCodeAt(i) & 0x7f;
  }
}

function deterministicNoise(index: number): number {
  const x = Math.imul(index ^ 0x5f3759df, 0x27d4eb2d) >>> 0;
  const mixed = ((x ^ (x >>> 15)) * 0x85ebca6b) >>> 0;
  return (mixed / 0xffffffff) * 2 - 1;
}

function synthesizeStingerSample(kind: string, elapsedSec: number, sampleIdx: number): number {
  if (elapsedSec < 0) return 0;
  switch (kind) {
    case "impact": {
      if (elapsedSec > 0.36) return 0;
      const sweep = 180 * Math.exp(-elapsedSec * 5.4) + 48;
      const env = Math.exp(-elapsedSec * 8.2);
      const burst = Math.exp(-elapsedSec * 28) * 0.32 * deterministicNoise(sampleIdx);
      return env * Math.sin(TWO_PI * sweep * elapsedSec) + burst;
    }
    case "dark": {
      if (elapsedSec > 0.65) return 0;
      const env = Math.exp(-elapsedSec * 4.2);
      return env * (0.72 * Math.sin(TWO_PI * 82.41 * elapsedSec) + 0.28 * Math.sin(TWO_PI * 123.47 * elapsedSec));
    }
    case "heartbeat": {
      const first = elapsedSec <= 0.14 ? Math.exp(-elapsedSec * 20) * Math.sin(TWO_PI * 68 * elapsedSec) : 0;
      const secondT = elapsedSec - 0.18;
      const second =
        secondT >= 0 && secondT <= 0.16
          ? Math.exp(-secondT * 17) * Math.sin(TWO_PI * 58 * secondT) * 0.85
          : 0;
      return first + second;
    }
    case "bright": {
      if (elapsedSec > 0.45) return 0;
      const step = elapsedSec < 0.14 ? 523.25 : elapsedSec < 0.28 ? 659.25 : 783.99;
      return Math.exp(-elapsedSec * 6.5) * Math.sin(TWO_PI * step * elapsedSec);
    }
    default: {
      // soft
      if (elapsedSec > 0.55) return 0;
      return Math.exp(-elapsedSec * 5.2) * (0.68 * Math.sin(TWO_PI * 329.63 * elapsedSec) + 0.32 * Math.sin(TWO_PI * 493.88 * elapsedSec));
    }
  }
}

/**
 * `MotionEpisode` 전체를 오프라인 16-bit PCM·RIFF/WAVE·타임스탬프 패킷 배열로 합성한다.
 */
export function synthesizeMotionEpisodeAudio(
  episode: MotionEpisode,
  options: MotionAudioBounceOptions = {},
): MotionEpisodeAudioBounceResult {
  if (options.dialogueAudio && (!Number.isFinite(options.dialogueAudio.sampleRate) || options.dialogueAudio.sampleRate < 8000 || options.dialogueAudio.sampleRate > 192000 ||
    options.dialogueAudio.samples.length > options.dialogueAudio.sampleRate * 60 || options.dialogueAudio.samples.some((sample) => !Number.isFinite(sample)))) throw new TypeError("Invalid dialogue PCM");
  const customBgm = options.customBgmAudio ?? null;
  if (customBgm) {
    if (
      !Number.isFinite(customBgm.sampleRate) ||
      customBgm.sampleRate < 8000 ||
      customBgm.sampleRate > 192000 ||
      customBgm.samples.length === 0 ||
      customBgm.samples.length > customBgm.sampleRate * (FLOW_MUSIC_MAX_DURATION_SEC + 5) ||
      !Number.isFinite(customBgm.durationSec) ||
      customBgm.durationSec <= 0
    ) {
      throw new TypeError("Invalid custom BGM PCM");
    }
  }
  const customBgmGain = customBgm
    ? Math.min(1, Math.max(0.05, Number.isFinite(customBgm.gain) ? customBgm.gain : FLOW_MUSIC_DEFAULT_GAIN))
    : 0;
  const sampleRate: 22050 | 44100 = options.sampleRate === 44100 ? 44100 : 22050;
  const channels: 1 | 2 = options.channels === 2 ? 2 : 1;
  const chunkDurationMs = Math.max(20, Math.min(500, Math.round(options.chunkDurationMs ?? 100)));
  const masterGain = Math.min(1, Math.max(0.05, options.masterGain ?? 0.82));
  const durationSec = Math.max(0.25, episodeDurationSeconds(episode));
  const sampleFrames = Math.max(1, Math.round(durationSec * sampleRate));
  const blockAlign = channels * 2;
  const dataByteLength = sampleFrames * blockAlign;

  const left = new Float32Array(sampleFrames);
  const right = channels === 2 ? new Float32Array(sampleFrames) : null;
  const duckCurve = buildEpisodeAudioAutomationCurve(episode);

  let cutCursorSec = 0;
  for (const cut of episode.cuts) {
    const cutDuration = clampCutDuration(cut.direction.durationSeconds);
    const startSample = Math.max(0, Math.floor(cutCursorSec * sampleRate));
    const endSample = Math.min(sampleFrames, Math.ceil((cutCursorSec + cutDuration) * sampleRate));
    const cutSamples = Math.max(1, endSample - startSample);
    const fadeSamples = Math.min(Math.floor(cutSamples * 0.2), Math.floor(sampleRate * 0.25));
    const [f1, f2, f3] = MOOD_CHORD_HZ[cut.bgm.sceneMood] ?? MOOD_CHORD_HZ.daily;

    const resolvedSfx =
      cut.sfxCues && cut.sfxCues.length > 0
        ? cut.sfxCues
        : buildCutSfxCues({
            dialogues: cut.dialogues.map((d) => d.text),
            moodHint: cut.bgm.sceneMood,
          });

    for (let s = startSample; s < endSample; s += 1) {
      const localIdx = s - startSample;
      const absSec = s / sampleRate;
      const cutLocalSec = absSec - cutCursorSec;

      let crossEnv = 1;
      if (fadeSamples > 0) {
        if (localIdx < fadeSamples) crossEnv = localIdx / fadeSamples;
        else if (localIdx > cutSamples - fadeSamples) crossEnv = (cutSamples - localIdx) / fadeSamples;
      }

      const duckGain = sampleAudioGainAtTime(duckCurve, absSec).gain;
      let bgmL: number;
      let bgmR: number;
      if (customBgm) {
        const bgmMixGain = customBgmGain * duckGain;
        const sourceL = sampleMotionCustomBgmAudio(customBgm, absSec, durationSec, 0);
        const sourceR = customBgm.rightSamples
          ? sampleMotionCustomBgmAudio(customBgm, absSec, durationSec, 1)
          : sourceL;
        bgmL = (right ? sourceL : (sourceL + sourceR) * 0.5) * bgmMixGain;
        bgmR = sourceR * bgmMixGain;
      } else {
        const bgmAmp = 0.28 * crossEnv * duckGain;
        bgmL =
          ((Math.sin(TWO_PI * f1 * absSec) +
            0.76 * Math.sin(TWO_PI * f2 * absSec) +
            0.6 * Math.sin(TWO_PI * f3 * absSec)) /
            2.36) *
          bgmAmp;
        bgmR =
          channels === 2
            ? ((Math.sin(TWO_PI * f1 * absSec + 0.12) +
                0.76 * Math.sin(TWO_PI * (f2 * 1.0015) * absSec) +
                0.6 * Math.sin(TWO_PI * f3 * absSec - 0.12)) /
                2.36) *
              bgmAmp
            : bgmL;
      }

      let sfxMix = 0;
      for (const cue of resolvedSfx) {
        const cueElapsed = cutLocalSec - Math.max(0, cue.atSeconds);
        if (cueElapsed >= 0 && cueElapsed <= 0.7) {
          sfxMix += synthesizeStingerSample(cue.kind, cueElapsed, s) * 0.42;
        }
      }

      left[s] = (left[s] ?? 0) + bgmL + sfxMix;
      if (right) {
        right[s] = (right[s] ?? 0) + bgmR + sfxMix;
      }
    }

    cutCursorSec += cutDuration;
  }

  const pcmS16Le = new Uint8Array(dataByteLength);
  const pcmView = new DataView(pcmS16Le.buffer);
  let peakAmplitude = 0;
  let offset = 0;

  for (let i = 0; i < sampleFrames; i += 1) {
    const dialogue = options.dialogueAudio ? sampleMotionDialogueAudio(options.dialogueAudio, i, sampleRate) * 0.95 : 0;
    const clampedL = Math.tanh(((left[i] ?? 0) + dialogue) * masterGain);
    const absL = Math.abs(clampedL);
    if (absL > peakAmplitude) peakAmplitude = absL;
    pcmView.setInt16(offset, Math.round(clampedL * 32_767), true);
    offset += 2;

    if (right) {
      const clampedR = Math.tanh(((right[i] ?? 0) + dialogue) * masterGain);
      const absR = Math.abs(clampedR);
      if (absR > peakAmplitude) peakAmplitude = absR;
      pcmView.setInt16(offset, Math.round(clampedR * 32_767), true);
      offset += 2;
    }
  }

  const wavBytes = new Uint8Array(WAV_HEADER_BYTES + dataByteLength);
  const wavView = new DataView(wavBytes.buffer);
  writeAscii(wavBytes, 0, "RIFF");
  wavView.setUint32(4, 36 + dataByteLength, true);
  writeAscii(wavBytes, 8, "WAVE");
  writeAscii(wavBytes, 12, "fmt ");
  wavView.setUint32(16, 16, true);
  wavView.setUint16(20, 1, true);
  wavView.setUint16(22, channels, true);
  wavView.setUint32(24, sampleRate, true);
  wavView.setUint32(28, sampleRate * blockAlign, true);
  wavView.setUint16(32, blockAlign, true);
  wavView.setUint16(34, 16, true);
  writeAscii(wavBytes, 36, "data");
  wavView.setUint32(40, dataByteLength, true);
  wavBytes.set(pcmS16Le, WAV_HEADER_BYTES);

  const framesPerPacket = Math.max(1, Math.round((sampleRate * chunkDurationMs) / 1000));
  const packets: MotionPcmAudioPacket[] = [];
  for (let frameStart = 0; frameStart < sampleFrames; frameStart += framesPerPacket) {
    const frameEnd = Math.min(sampleFrames, frameStart + framesPerPacket);
    const byteStart = frameStart * blockAlign;
    const byteEnd = frameEnd * blockAlign;
    const timestampUs = Math.round((frameStart / sampleRate) * 1_000_000);
    const durationUs = Math.max(1, Math.round(((frameEnd - frameStart) / sampleRate) * 1_000_000));
    packets.push({
      data: pcmS16Le.subarray(byteStart, byteEnd),
      timestampUs,
      durationUs,
    });
  }

  return {
    pcmS16Le,
    wavBytes,
    packets,
    sampleRate,
    channels,
    sampleFrames,
    durationSec: Math.round((sampleFrames / sampleRate) * 1000) / 1000,
    peakAmplitude: Math.round(peakAmplitude * 10000) / 10000,
  };
}

export function motionAudioWavFileName(title: string): string {
  return `${title.trim() || "toonstudio"}-motion-audio.wav`;
}
