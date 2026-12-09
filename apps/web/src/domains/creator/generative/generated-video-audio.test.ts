import { afterEach, describe, expect, it, vi } from "vitest";
import { generatedVideoAudioPcmBudget, generatedVideoAudioSourcePcmBytes, generatedVideoAudioWave, GENERATED_VIDEO_AUDIO_LIMITS, mixGeneratedVideoAudio, readGeneratedVideoAudio, validateGeneratedVideoAudioTracks, type GeneratedVideoAudioMix, type GeneratedVideoAudioTrack } from "./generated-video-audio";

const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("../animation/lip-sync-audio", async (importOriginal) => ({ ...await importOriginal<typeof import("../animation/lip-sync-audio")>(), readLipSyncAudio: mocks.read }));
afterEach(() => { vi.clearAllMocks(); });
function track(values: readonly number[], overrides: Partial<GeneratedVideoAudioTrack> = {}): GeneratedVideoAudioTrack {
  return { id: "voice", name: "voice.wav", blob: new Blob(["original file"]), sampleRate: 48000, channels: [Float32Array.from(values)], durationSec: values.length / 48000, timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: values.length / 48000, volume: 1, ...overrides };
}
function samples(mix: GeneratedVideoAudioMix): number[][] {
  const view = new DataView(mix.pcmS16Le.buffer, mix.pcmS16Le.byteOffset, mix.pcmS16Le.byteLength);
  return Array.from({ length: mix.sampleFrames }, (_, i) => [view.getInt16(i * 4, true), view.getInt16(i * 4 + 2, true)]);
}

describe("생성 영상의 실제 대사·효과음 PCM 혼합", () => {
  it("배치 전후를 무음으로 두고 in을 포함·out을 제외하며 마지막 포함 샘플을 유지한다", async () => {
    const input = track([0.9, 0.1, 0.2, 0.8], { timelineStartSec: 2 / 48000, sourceStartSec: 1 / 48000, sourceEndSec: 3 / 48000 });
    const original = input.channels[0]?.slice(); const mixed = await mixGeneratedVideoAudio([input], 6 / 48000);
    expect(samples(mixed)).toEqual([[0, 0], [0, 0], [3277, 3277], [6553, 6553], [0, 0], [0, 0]]);
    expect(input.channels[0]).toEqual(original); expect(mixed.sampleFrames).toBe(6); expect(mixed.durationSec).toBe(6 / 48000);
  });
  it("24kHz를 48kHz로 선형 보간하고 모노를 양쪽에 복제한다", async () => {
    const input = track([0, 0.5, 1], { sampleRate: 24000, durationSec: 3 / 24000, sourceEndSec: 3 / 24000 });
    const mixed = await mixGeneratedVideoAudio([input], 6 / 48000);
    expect(samples(mixed)).toEqual([[0, 0], [8192, 8192], [16384, 16384], [24575, 24575], [32767, 32767], [32767, 32767]]);
  });
  it("스테레오 채널·음량을 보존하고 원본 끝 바깥 샘플을 보간에 쓰지 않는다", async () => {
    const left = Float32Array.from([0.25, 1, -1]); const right = Float32Array.from([-0.25, -1, 1]);
    const input = track([], { channels: [left, right], sampleRate: 24000, durationSec: 3 / 24000, sourceEndSec: 2 / 24000, volume: 0.5 });
    const mixed = await mixGeneratedVideoAudio([input], 4 / 48000);
    expect(samples(mixed)).toEqual([[4096, -4096], [10240, -10240], [16384, -16384], [16384, -16384]]);
  });
  it("겹친 트랙을 전부 합산한 뒤 한 번만 포화시키고 포화된 채널 샘플 수를 알린다", async () => {
    const mixed = await mixGeneratedVideoAudio([track([0.9]), track([0.9], { id: "two" }), track([-0.8], { id: "three" })], 1 / 48000);
    expect(samples(mixed)).toEqual([[32767, 32767]]); expect(mixed.clippedSampleCount).toBe(0);
    const clipped = await mixGeneratedVideoAudio([track([0.75, -0.75]), track([0.75, -0.75], { id: "two" })], 2 / 48000);
    expect(samples(clipped)).toEqual([[32767, 32767], [-32768, -32768]]); expect(clipped.clippedSampleCount).toBe(4);
    expect(samples(await mixGeneratedVideoAudio([track([1], { volume: 0 })], 1 / 48000))).toEqual([[0, 0]]);
  });
  it("표본 중간 시작은 다음 출력 표본에서 시작하며 입력 편집값을 스냅샷으로 사용한다", async () => {
    const input = track([0.5, 0.5], { timelineStartSec: 0.5 / 48000 }); const mutable = { ...input };
    const pending = mixGeneratedVideoAudio([mutable], 3 / 48000); mutable.volume = 2; mutable.timelineStartSec = 0;
    expect(samples(await pending)).toEqual([[0, 0], [16384, 16384], [16384, 16384]]);
  });
  it("4분 출력의 맨 끝 한 표본을 잃지 않고 범위 밖 한 표본은 오류로 알린다", async () => {
    const input = track([1], { timelineStartSec: 240 - 1 / 48000 });
    const mixed = await mixGeneratedVideoAudio([input], 240);
    expect(mixed.sampleFrames).toBe(11520000); expect(mixed.pcmS16Le.byteLength).toBe(46080000);
    const view = new DataView(mixed.pcmS16Le.buffer); expect(view.getInt16(0, true)).toBe(0); expect(view.getInt16(mixed.pcmS16Le.byteLength - 4, true)).toBe(32767); expect(view.getInt16(mixed.pcmS16Le.byteLength - 2, true)).toBe(32767);
    expect(() => validateGeneratedVideoAudioTracks([{ ...input, timelineStartSec: 240 }], 240)).toThrow("영상 범위");
    expect(() => validateGeneratedVideoAudioTracks([], 240 + 1 / 48000)).toThrow("4분");
  });
  it("파일 구간·음량·길이·중복ID·트랙 수를 검증하고 조용히 자르지 않는다", () => {
    const input = track([1, 1]);
    for (const patch of [{ timelineStartSec: -1 }, { volume: -0.1 }, { volume: 2.1 }, { sourceStartSec: -1 }, { sourceStartSec: input.durationSec }, { sourceEndSec: input.durationSec + 1 / 48000 }, { sourceEndSec: Number.NaN }]) expect(() => validateGeneratedVideoAudioTracks([{ ...input, ...patch }], 1)).toThrow();
    expect(() => validateGeneratedVideoAudioTracks([input, input], 1)).toThrow("중복");
    expect(() => validateGeneratedVideoAudioTracks(Array.from({ length: 5 }, (_, i) => ({ ...input, id: `${i}` })), 1)).toThrow("4개");
    expect(() => validateGeneratedVideoAudioTracks([{ ...input, channels: [new Float32Array(180 * 8000 + 1)], sampleRate: 8000, durationSec: 180 + 1 / 8000 }], 240)).toThrow();
  });
  it("공유 PCM은 한 번만 세고 WAV 복사까지 포함한 메모리 예산을 사전 계산한다", () => {
    const shared = new Float32Array([0.5, -0.5]); const input = track([1], { channels: [shared.subarray(0, 1), shared.subarray(1)] });
    expect(generatedVideoAudioSourcePcmBytes([input, { ...input, id: "copy" }])).toBe(8);
    expect(generatedVideoAudioPcmBudget(8, 240)).toEqual({ sourcePcmBytes: 8, outputPcmBytes: 46080000, peakPcmBytes: 92160008, sampleFrames: 11520000 });
    expect(() => generatedVideoAudioPcmBudget(129 * 1024 * 1024, 1)).toThrow("128MiB");
    expect(() => generatedVideoAudioPcmBudget(100 * 1024 * 1024, 240)).toThrow("176MiB");
    expect(GENERATED_VIDEO_AUDIO_LIMITS.maxTracks).toBe(4);
  });
  it("손상된 사용 구간을 완료로 만들지 않고 입력 PCM을 바꾸지 않는다", async () => {
    await expect(mixGeneratedVideoAudio([track([0, Number.NaN])], 2 / 48000)).rejects.toThrow("손상");
    await expect(mixGeneratedVideoAudio([track([Number.POSITIVE_INFINITY])], 1 / 48000)).rejects.toThrow("손상");
  });
  it("시작 전과 긴 혼합 중 취소하면 결과를 반환하지 않는다", async () => {
    const before = new AbortController(); before.abort(); await expect(mixGeneratedVideoAudio([], 1, before.signal)).rejects.toMatchObject({ name: "AbortError" });
    const controller = new AbortController(); const values = new Float32Array(96000).fill(0.1);
    const input = track([], { channels: [values], durationSec: 2, sourceEndSec: 2 });
    const pending = mixGeneratedVideoAudio([input], 2, controller.signal); const check = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    setTimeout(() => controller.abort(), 0); await check; expect(values[0]).toBeCloseTo(0.1);
  });
  it("내보내기와 같은 PCM으로 표준 WAV를 만들고 잘못된 길이는 거부한다", async () => {
    const mix = await mixGeneratedVideoAudio([track([0.5, -1])], 2 / 48000); const blob = generatedVideoAudioWave(mix); const bytes = new Uint8Array(await blob.arrayBuffer()); const view = new DataView(bytes.buffer);
    expect(blob.type).toBe("audio/wav"); expect(bytes.length).toBe(52); expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe("RIFF"); expect(new TextDecoder().decode(bytes.subarray(8, 12))).toBe("WAVE");
    expect(view.getUint16(20, true)).toBe(1); expect(view.getUint16(22, true)).toBe(2); expect(view.getUint32(24, true)).toBe(48000); expect(view.getUint16(34, true)).toBe(16); expect(view.getUint32(40, true)).toBe(8); expect(bytes.subarray(44)).toEqual(mix.pcmS16Le);
    expect(() => generatedVideoAudioWave({ ...mix, sampleFrames: 3 })).toThrow(); expect(samples(await mixGeneratedVideoAudio([], 1 / 48000))).toEqual([[0, 0]]);
  });
  it("기존 실제 해독기를 호출해 원본과 채널을 보존하고 기본 편집값을 설정한다", async () => {
    const file = new File(["original"], "효과음.wav", { type: "audio/wav" }); const decoded = track([0.1, 0.2], { name: file.name, blob: file }); mocks.read.mockResolvedValue(decoded); const controller = new AbortController();
    const result = await readGeneratedVideoAudio(file, controller.signal);
    expect(mocks.read).toHaveBeenCalledWith(file, controller.signal); expect(result.blob).toBe(file); expect(result.channels).toBe(decoded.channels); expect(result.name).toBe(file.name);
    expect(result.id).not.toBe(decoded.id); expect(result.sourceEndSec).toBe(decoded.durationSec); expect(result.timelineStartSec).toBe(0); expect(result.volume).toBe(1);
    mocks.read.mockResolvedValueOnce(track([Number.NaN], { blob: file })); await expect(readGeneratedVideoAudio(file)).rejects.toThrow("손상");
  });
});
