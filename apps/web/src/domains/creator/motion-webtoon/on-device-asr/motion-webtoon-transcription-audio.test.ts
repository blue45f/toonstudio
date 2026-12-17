import { describe, expect, it } from "vitest";

import {
  decodeMotionWebtoonAudio,
  downmixMotionWebtoonAudio,
  isMotionWebtoonAudioError,
  MOTION_WEBTOON_ASR_LIMITS,
  MotionWebtoonAudioError,
  resampleMotionWebtoonAudio,
  validateMotionWebtoonAudioFile,
  type MotionWebtoonAudioBufferLike,
  type MotionWebtoonAudioContextFactory,
} from "./motion-webtoon-transcription-audio";

const MIB = 1024 * 1024;

function buffer(channels: readonly Float32Array[], sampleRate: number, length = channels[0]?.length ?? 0): MotionWebtoonAudioBufferLike {
  return {
    numberOfChannels: channels.length,
    sampleRate,
    length,
    getChannelData: (channel) => {
      const data = channels[channel];
      if (!data) throw new Error(`채널 없음: ${channel}`);
      return data;
    },
  };
}

/** 큰 배열을 만들면 안 되는 길이 초과 시험용: 채널을 읽으면 실패한다. */
function lengthOnlyBuffer(length: number, sampleRate: number): MotionWebtoonAudioBufferLike {
  return {
    numberOfChannels: 1,
    sampleRate,
    length,
    getChannelData: () => {
      throw new Error("길이 확인 전에 채널을 읽었어요");
    },
  };
}

function contextFactory(decode: (rate: number, data: ArrayBuffer) => Promise<MotionWebtoonAudioBufferLike>, failingRates: readonly number[] = []) {
  const rates: number[] = [];
  const factory: MotionWebtoonAudioContextFactory = (rate) => {
    rates.push(rate);
    if (failingRates.includes(rate)) throw new Error("NotSupportedError");
    return { decodeAudioData: (data) => decode(rate, data) };
  };
  return { factory, rates };
}

function sine(frequency: number, sampleRate: number, seconds: number, amplitude = 0.5, phase = 0): Float32Array {
  const samples = new Float32Array(Math.round(sampleRate * seconds));
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = amplitude * Math.sin((2 * Math.PI * frequency * index) / sampleRate + phase);
  }
  return samples;
}

function zeroCrossings(samples: Float32Array): number {
  let count = 0;
  for (let index = 1; index < samples.length; index += 1) {
    if ((samples[index - 1] < 0) !== (samples[index] < 0)) count += 1;
  }
  return count;
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const value of samples) sum += value * value;
  return Math.sqrt(sum / samples.length);
}

async function failure(promise: Promise<unknown>): Promise<MotionWebtoonAudioError> {
  try {
    await promise;
  } catch (cause) {
    if (cause instanceof MotionWebtoonAudioError) return cause;
    throw cause;
  }
  throw new Error("실패하지 않았어요");
}

function syncFailure(run: () => void): MotionWebtoonAudioError {
  try {
    run();
  } catch (cause) {
    if (cause instanceof MotionWebtoonAudioError) return cause;
    throw cause;
  }
  throw new Error("실패하지 않았어요");
}

const AUDIO = new Blob([new Uint8Array([1, 2, 3, 4])]);

describe("모션 웹툰 전사 오디오 파일 검증", () => {
  it("확장자는 대소문자를 가리지 않고, 목록 밖이거나 확장자가 없으면 형식 오류다", () => {
    expect(() => validateMotionWebtoonAudioFile({ name: "녹음.WAV", size: 10 }, "standard")).not.toThrow();
    expect(() => validateMotionWebtoonAudioFile({ name: "voice.m4a", size: 10 }, "constrained")).not.toThrow();
    expect(syncFailure(() => validateMotionWebtoonAudioFile({ name: "notes.txt", size: 10 }, "standard")).code).toBe("unsupported-format");
    expect(syncFailure(() => validateMotionWebtoonAudioFile({ name: "voice", size: 10 }, "standard")).code).toBe("unsupported-format");
    expect(syncFailure(() => validateMotionWebtoonAudioFile({ name: "voice.", size: 10 }, "standard")).code).toBe("unsupported-format");
  });

  it("0바이트는 빈 파일이고, 크기 상한(표준 128MB·메모리가 적은 기기 64MB)을 넘으면 상한을 알린다", () => {
    expect(syncFailure(() => validateMotionWebtoonAudioFile({ name: "a.mp3", size: 0 }, "standard")).code).toBe("empty-file");
    expect(() => validateMotionWebtoonAudioFile({ name: "a.mp3", size: 128 * MIB }, "standard")).not.toThrow();
    const standard = syncFailure(() => validateMotionWebtoonAudioFile({ name: "a.mp3", size: 128 * MIB + 1 }, "standard"));
    expect(standard.code).toBe("too-large");
    expect(standard.detail).toEqual({ maxMb: 128 });
    const constrained = syncFailure(() => validateMotionWebtoonAudioFile({ name: "a.mp3", size: 64 * MIB + 1 }, "constrained"));
    expect(constrained.detail).toEqual({ maxMb: 64 });
    expect(MOTION_WEBTOON_ASR_LIMITS.standard.maxSeconds).toBe(600);
    expect(MOTION_WEBTOON_ASR_LIMITS.constrained.maxSeconds).toBe(300);
  });

  it("오류는 이름과 코드로 알아보고 메시지에는 코드만 쓴다", () => {
    const error = new MotionWebtoonAudioError("silent");
    expect(error.name).toBe("MotionWebtoonAudioError");
    expect(error.message).toBe("silent");
    expect(isMotionWebtoonAudioError(error)).toBe(true);
    const copied = Object.assign(new Error("decode"), { name: "MotionWebtoonAudioError", code: "decode" });
    expect(isMotionWebtoonAudioError(copied)).toBe(true);
    expect(isMotionWebtoonAudioError(Object.assign(new Error("x"), { name: "MotionWebtoonAudioError", code: "nope" }))).toBe(false);
    expect(isMotionWebtoonAudioError({ name: "MotionWebtoonAudioError", code: "decode" })).toBe(false);
  });
});

describe("모션 웹툰 전사 오디오 디코드", () => {
  it("16 kHz로 디코드한 모노는 사본을 그대로 쓰고 파일 바이트를 디코더에 넘긴다", async () => {
    const channel = sine(440, 16_000, 0.5);
    const seen: number[] = [];
    const { factory, rates } = contextFactory(async (rate, data) => {
      seen.push(data.byteLength);
      return buffer([channel], rate);
    });
    const decoded = await decodeMotionWebtoonAudio(AUDIO, "standard", factory);
    expect(rates).toEqual([16_000]);
    expect(seen).toEqual([4]);
    expect(decoded.durationSeconds).toBeCloseTo(0.5, 6);
    expect(decoded.samples).toEqual(channel);
    // 워커로 넘길 배열은 디코드 버퍼의 채널 view가 아니다.
    expect(decoded.samples).not.toBe(channel);
    expect(decoded.samples.buffer).not.toBe(channel.buffer);
  });

  it("16 kHz 컨텍스트를 만들지 못하면 48 kHz로 디코드해 길이가 1/3이 된다", async () => {
    const { factory, rates } = contextFactory(async (rate) => buffer([sine(440, rate, 1)], rate), [16_000]);
    const decoded = await decodeMotionWebtoonAudio(AUDIO, "standard", factory);
    expect(rates).toEqual([16_000, 48_000]);
    expect(decoded.samples.length).toBe(16_000);
    expect(decoded.durationSeconds).toBeCloseTo(1, 6);
  });

  it("컨텍스트를 어느 rate로도 만들지 못하거나 디코드가 실패하면 decode다(다시 시도하지 않는다)", async () => {
    const none = contextFactory(async (rate) => buffer([sine(440, rate, 1)], rate), [16_000, 48_000]);
    expect((await failure(decodeMotionWebtoonAudio(AUDIO, "standard", none.factory))).code).toBe("decode");
    let calls = 0;
    const rejecting = contextFactory(async () => {
      calls += 1;
      throw new Error("EncodingError");
    });
    expect((await failure(decodeMotionWebtoonAudio(AUDIO, "standard", rejecting.factory))).code).toBe("decode");
    expect(calls).toBe(1);
    expect(rejecting.rates).toEqual([16_000]);
    const empty = contextFactory(async (rate) => buffer([new Float32Array(0)], rate));
    expect((await failure(decodeMotionWebtoonAudio(AUDIO, "standard", empty.factory))).code).toBe("decode");
    const noChannels = contextFactory(async (rate) => buffer([], rate, 16_000));
    expect((await failure(decodeMotionWebtoonAudio(AUDIO, "standard", noChannels.factory))).code).toBe("decode");
  });

  it("스테레오는 √2·(L+R)/2로 섞고, 3채널은 0번 채널을 쓴다", async () => {
    const left = new Float32Array([0.5, -0.25, 0.1]);
    const right = new Float32Array([0.5, 0.25, 0.3]);
    const mixed = downmixMotionWebtoonAudio(buffer([left, right], 16_000));
    const expected = [Math.SQRT2 * 0.5, 0, Math.SQRT2 * 0.2];
    expect(mixed).toHaveLength(3);
    mixed.forEach((value, index) => expect(value).toBeCloseTo(expected[index] ?? Number.NaN, 6));
    const first = new Float32Array([0.2, 0.3]);
    expect(downmixMotionWebtoonAudio(buffer([first, new Float32Array(2), new Float32Array(2)], 16_000))).toBe(first);
    const { factory } = contextFactory(async (rate) => buffer([left, right], rate));
    const decoded = await decodeMotionWebtoonAudio(AUDIO, "standard", factory);
    expect(Array.from(decoded.samples)).toEqual(Array.from(mixed));
  });

  it("길이 상한(표준 600초·메모리가 적은 기기 300초)을 넘으면 큰 배열을 만들기 전에 알리고 실제 길이는 0.1분 단위로 올린다", async () => {
    const atLimit = contextFactory(async (rate) => buffer([sine(440, rate, 0.01)], rate, 600 * rate));
    // 길이만 상한과 같은 버퍼: 상한과 같으면 통과한다(채널은 짧게 둔다).
    await expect(decodeMotionWebtoonAudio(AUDIO, "standard", atLimit.factory)).resolves.toBeDefined();
    const standard = contextFactory(async (rate) => lengthOnlyBuffer(600 * rate + rate / 10, rate));
    const tooLong = await failure(decodeMotionWebtoonAudio(AUDIO, "standard", standard.factory));
    expect(tooLong.code).toBe("too-long");
    expect(tooLong.detail).toEqual({ maxMinutes: 10, actualMinutes: 10.1 });
    const constrained = contextFactory(async (rate) => lengthOnlyBuffer(301 * rate, rate));
    const short = await failure(decodeMotionWebtoonAudio(AUDIO, "constrained", constrained.factory));
    expect(short.detail).toEqual({ maxMinutes: 5, actualMinutes: 5.1 });
    const exactTenth = contextFactory(async (rate) => lengthOnlyBuffer(606 * rate, rate));
    expect((await failure(decodeMotionWebtoonAudio(AUDIO, "standard", exactTenth.factory))).detail?.actualMinutes).toBe(10.1);
  });

  it("최대 절댓값이 1e-4보다 작으면 소리가 없다고 본다", async () => {
    const quiet = new Float32Array(16_000).fill(5e-5);
    const silent = contextFactory(async (rate) => buffer([quiet], rate));
    expect((await failure(decodeMotionWebtoonAudio(AUDIO, "standard", silent.factory))).code).toBe("silent");
    const blip = new Float32Array(16_000);
    blip[8_000] = 2e-4;
    const audible = contextFactory(async (rate) => buffer([blip], rate));
    await expect(decodeMotionWebtoonAudio(AUDIO, "standard", audible.factory)).resolves.toBeDefined();
  });
});

describe("모션 웹툰 전사 리샘플", () => {
  it("48 kHz 440 Hz 사인을 16 kHz로 줄여도 영점 교차 수가 거의 같다", () => {
    const input = sine(440, 48_000, 1, 0.5, 0.3);
    const output = resampleMotionWebtoonAudio(input, 48_000);
    expect(output.length).toBe(16_000);
    expect(Math.abs(zeroCrossings(output) - zeroCrossings(input))).toBeLessThanOrEqual(2);
  });

  it("16 kHz로 줄일 때 12 kHz 사인은 상자 필터로 크게 줄어든다", () => {
    for (const phase of [0, Math.PI / 4, 1]) {
      const input = sine(12_000, 48_000, 1, 0.8, phase);
      const output = resampleMotionWebtoonAudio(input, 48_000);
      expect(rms(output)).toBeLessThan(rms(input) * 0.5);
    }
  });

  it("출력 길이는 floor(n / r)이고, 같은 rate는 사본, 늘릴 때는 선형 보간이다", () => {
    expect(resampleMotionWebtoonAudio(new Float32Array(44_101), 44_100).length).toBe(16_000);
    const same = new Float32Array([0.1, 0.2]);
    const copy = resampleMotionWebtoonAudio(same, 16_000);
    expect(copy).toEqual(same);
    expect(copy).not.toBe(same);
    const up = resampleMotionWebtoonAudio(new Float32Array([0, 1, 0]), 8_000);
    expect(Array.from(up)).toEqual([0, 0.5, 1, 0.5, 0, 0]);
    expect(resampleMotionWebtoonAudio(new Float32Array(0), 48_000).length).toBe(0);
    expect(() => resampleMotionWebtoonAudio(new Float32Array(3), 0)).toThrow(RangeError);
  });
});
