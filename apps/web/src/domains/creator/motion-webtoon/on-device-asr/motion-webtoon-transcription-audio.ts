/**
 * 모션 웹툰 기기 안 전사의 오디오 준비(REA 15회차, 메인 스레드). 파일 검증 → 16 kHz 디코드 → 길이 상한 → 모노 다운믹스
 * → (필요하면) 리샘플 → 무음 판정 순서다. 실패는 MotionWebtoonAudioError의 code로만 알리고 문구는 화면이 고른다.
 *
 * - 디코드는 OfflineAudioContext를 16,000 Hz로 만들어 브라우저가 디코드하면서 리샘플하게 한다. 그 rate로 만들지 못하는
 *   브라우저(일부 Safari의 하한)만 48,000 Hz로 만들고 여기서 줄인다. decodeAudioData는 넘긴 버퍼를 분리하므로 디코드
 *   자체가 실패하면 다시 시도하지 않는다.
 * - 길이 상한은 큰 배열을 만들기 전에 확인한다. 상한은 기기 등급(업로드 디코드 상한과 같은 규칙)마다 다르다.
 * - 다운믹스는 transformers.js `read_audio`와 같다(2채널이면 √2·(L+R)/2, 그 밖에는 0번 채널).
 * - 워커로 넘길(전달) 배열은 이 모듈이 새로 만든 것이다. 디코드 버퍼의 채널 view를 그대로 넘기지 않는다.
 */
import { MOTION_WEBTOON_TRANSCRIPTION_AUDIO_EXTENSIONS } from "../motion-webtoon-transcription";

import { MOTION_WEBTOON_WHISPER_SAMPLE_RATE } from "./motion-webtoon-whisper-model";

export type MotionWebtoonAsrDeviceClass = "standard" | "constrained";

/** 기기 등급별 상한: 표준 10분·128MB, 메모리가 적은 기기 5분·64MB. */
export const MOTION_WEBTOON_ASR_LIMITS = Object.freeze({
  standard: Object.freeze({ maxBytes: 128 * 1024 * 1024, maxSeconds: 600 }),
  constrained: Object.freeze({ maxBytes: 64 * 1024 * 1024, maxSeconds: 300 }),
});

export type MotionWebtoonAudioFailure = "unsupported-format" | "empty-file" | "too-large" | "too-long" | "decode" | "silent";

export interface MotionWebtoonAudioErrorDetail {
  readonly maxMb?: number;
  readonly maxMinutes?: number;
  readonly actualMinutes?: number;
}

const AUDIO_FAILURES: ReadonlySet<unknown> = new Set<MotionWebtoonAudioFailure>([
  "unsupported-format",
  "empty-file",
  "too-large",
  "too-long",
  "decode",
  "silent",
]);

/** 오디오 준비 실패. 메시지는 영문 코드만 쓰고, 화면은 code와 detail로 문구를 고른다. */
export class MotionWebtoonAudioError extends Error {
  readonly code: MotionWebtoonAudioFailure;
  readonly detail?: MotionWebtoonAudioErrorDetail;

  constructor(code: MotionWebtoonAudioFailure, detail?: MotionWebtoonAudioErrorDetail) {
    super(code);
    this.name = "MotionWebtoonAudioError";
    this.code = code;
    if (detail) this.detail = detail;
  }
}

/** 동적 import한 조율 청크가 던진 오류도 구조(이름과 코드)로 알아본다. */
export function isMotionWebtoonAudioError(value: unknown): value is MotionWebtoonAudioError {
  return value instanceof Error
    && value.name === "MotionWebtoonAudioError"
    && AUDIO_FAILURES.has((value as { code?: unknown }).code);
}

const BYTES_PER_MB = 1024 * 1024;
/** 16 kHz 컨텍스트를 만들지 못할 때 쓰는 디코드 rate. */
const FALLBACK_DECODE_RATE = 48_000;
/** 이보다 작은 최대 절댓값이면 소리가 없다고 본다. */
const SILENCE_PEAK = 1e-4;

/** 확장자·빈 파일·크기를 디코드 전에 확인한다. 확장자는 대소문자를 가리지 않는다. */
export function validateMotionWebtoonAudioFile(
  file: { readonly name: string; readonly size: number },
  deviceClass: MotionWebtoonAsrDeviceClass,
): void {
  const dot = file.name.lastIndexOf(".");
  const extension = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  if (!extension || !MOTION_WEBTOON_TRANSCRIPTION_AUDIO_EXTENSIONS.has(extension)) {
    throw new MotionWebtoonAudioError("unsupported-format");
  }
  if (file.size === 0) throw new MotionWebtoonAudioError("empty-file");
  const limit = MOTION_WEBTOON_ASR_LIMITS[deviceClass];
  if (file.size > limit.maxBytes) {
    throw new MotionWebtoonAudioError("too-large", { maxMb: Math.round(limit.maxBytes / BYTES_PER_MB) });
  }
}

/** AudioBuffer에서 이 모듈이 쓰는 부분(시험은 가짜 버퍼를 넣는다). */
export interface MotionWebtoonAudioBufferLike {
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  readonly length: number;
  getChannelData(channel: number): Float32Array;
}

export type MotionWebtoonAudioContextFactory = (sampleRate: number) => {
  decodeAudioData(data: ArrayBuffer): Promise<MotionWebtoonAudioBufferLike>;
};

const createOfflineContext: MotionWebtoonAudioContextFactory = (sampleRate) =>
  new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate });

/** 16 kHz로 만들고, 만들 때 예외가 나면 48 kHz로 만든다. 둘 다 안 되면 이 브라우저는 디코드할 수 없다. */
function createDecodeContext(factory: MotionWebtoonAudioContextFactory): ReturnType<MotionWebtoonAudioContextFactory> {
  try {
    return factory(MOTION_WEBTOON_WHISPER_SAMPLE_RATE);
  } catch {
    try {
      return factory(FALLBACK_DECODE_RATE);
    } catch {
      throw new MotionWebtoonAudioError("decode");
    }
  }
}

/** transformers.js `read_audio`와 같은 다운믹스. 2채널이 아니면 0번 채널 view를 그대로 돌려준다(복사하지 않는다). */
export function downmixMotionWebtoonAudio(buffer: MotionWebtoonAudioBufferLike): Float32Array {
  if (buffer.numberOfChannels !== 2) return buffer.getChannelData(0);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const mixed = new Float32Array(buffer.length);
  for (let index = 0; index < mixed.length; index += 1) {
    mixed[index] = (Math.SQRT2 * (left[index] + right[index])) / 2;
  }
  return mixed;
}

/**
 * fromRate → toRate(기본 16 kHz) 리샘플. 줄일 때(비율 r > 1)는 폭 round(r)의 상자 필터(이동 평균)로 거른 값을
 * 선형 보간하고, 늘릴 때는 선형 보간만 한다. 출력 길이는 floor(n / r)이고 늘 새 배열이다.
 */
export function resampleMotionWebtoonAudio(
  input: Float32Array,
  fromRate: number,
  toRate: number = MOTION_WEBTOON_WHISPER_SAMPLE_RATE,
): Float32Array {
  if (!(fromRate > 0) || !(toRate > 0)) throw new RangeError("motion-webtoon-audio:sample-rate");
  if (fromRate === toRate) return input.slice();
  const ratio = fromRate / toRate;
  const output = new Float32Array(Math.floor(input.length / ratio));
  if (input.length === 0) return output;
  const last = input.length - 1;
  const width = ratio > 1 ? Math.max(1, Math.round(ratio)) : 1;
  const before = Math.floor((width - 1) / 2);
  const after = width - 1 - before;
  // 상자 필터 값을 필요한 자리에서만 구한다(출력 하나에 두 자리, 전체 O(n)). 가장자리는 있는 샘플만 평균한다.
  const smoothed = (index: number): number => {
    if (width === 1) return input[index];
    const from = Math.max(0, index - before);
    const to = Math.min(last, index + after);
    let sum = 0;
    for (let cursor = from; cursor <= to; cursor += 1) sum += input[cursor];
    return sum / (to - from + 1);
  };
  for (let index = 0; index < output.length; index += 1) {
    const position = index * ratio;
    const base = Math.min(Math.floor(position), last);
    const fraction = position - base;
    const left = smoothed(base);
    const right = fraction > 0 && base < last ? smoothed(base + 1) : left;
    output[index] = left + (right - left) * fraction;
  }
  return output;
}

function hasSound(samples: Float32Array): boolean {
  for (let index = 0; index < samples.length; index += 1) {
    if (Math.abs(samples[index]) >= SILENCE_PEAK) return true;
  }
  return false;
}

/** 0.1분 단위로 올린다(부동소수 오차로 한 칸 더 올라가지 않게 아주 작은 값을 빼고 올린다). */
function minutesRoundedUp(seconds: number): number {
  return Math.ceil(seconds / 6 - 1e-9) / 10;
}

/**
 * 오디오 파일을 16 kHz 모노 float32로 디코드한다. 검증(validateMotionWebtoonAudioFile)은 호출자가 먼저 한다.
 * 실패는 MotionWebtoonAudioError(decode·too-long·silent)다.
 */
export async function decodeMotionWebtoonAudio(
  file: Blob,
  deviceClass: MotionWebtoonAsrDeviceClass,
  createContext: MotionWebtoonAudioContextFactory = createOfflineContext,
): Promise<{ readonly samples: Float32Array; readonly durationSeconds: number }> {
  const context = createDecodeContext(createContext);
  let buffer: MotionWebtoonAudioBufferLike;
  try {
    buffer = await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new MotionWebtoonAudioError("decode");
  }
  const { length, sampleRate, numberOfChannels } = buffer;
  if (!(length > 0) || !(numberOfChannels > 0) || !(sampleRate > 0)) throw new MotionWebtoonAudioError("decode");
  const durationSeconds = length / sampleRate;
  const limit = MOTION_WEBTOON_ASR_LIMITS[deviceClass];
  if (durationSeconds > limit.maxSeconds) {
    throw new MotionWebtoonAudioError("too-long", {
      maxMinutes: limit.maxSeconds / 60,
      actualMinutes: minutesRoundedUp(durationSeconds),
    });
  }
  const mixed = downmixMotionWebtoonAudio(buffer);
  let samples: Float32Array;
  if (sampleRate !== MOTION_WEBTOON_WHISPER_SAMPLE_RATE) samples = resampleMotionWebtoonAudio(mixed, sampleRate);
  else samples = numberOfChannels === 2 ? mixed : mixed.slice();
  if (!hasSound(samples)) throw new MotionWebtoonAudioError("silent");
  return { samples, durationSeconds };
}
