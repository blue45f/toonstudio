import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeGeneratedVideoOpus, prepareGeneratedVideoOpusPackets } from "./generated-video-opus";

function header(skip = 312): Uint8Array {
  const data = new Uint8Array(19); data.set(new TextEncoder().encode("OpusHead")); data[8] = 1; data[9] = 2;
  const view = new DataView(data.buffer); view.setUint16(10, skip, true); view.setUint32(12, 48000, true); return data;
}
function packets(count: number, first = -6500) {
  return Array.from({ length: count }, (_, i) => ({ data: new Uint8Array([0xf8, i & 255]), timestampUs: first + i * 20000 }));
}
afterEach(() => vi.unstubAllGlobals());

describe("실제 Opus 타임라인 정규화", () => {
  it("음수 첫 시각에서 공통 offset을 제거하고 시작 지연과 끝 패딩을 독립 기록한다", () => {
    const output = prepareGeneratedVideoOpusPackets(header(), packets(52), 48000);
    expect(output.track).toMatchObject({ codecId: "A_OPUS", codecDelayNs: 6500000, seekPreRollNs: 80000000, sampleRate: 48000, channels: 2 });
    expect(output.frames).toHaveLength(51);
    expect(output.frames.slice(0, 3).map((packet) => packet.timestampUs)).toEqual([0, 20000, 40000]);
    expect(output.frames.at(-1)).toMatchObject({ timestampUs: 1000000, discardPaddingNs: 13500000 });
    expect(output.preSkipSamples).toBe(312); expect(output.discardedEndSamples).toBe(648);
    expect(output.frames[0]?.data).toEqual(new Uint8Array([0xf8, 0]));
  });
  it("첫 시각이 0인 인코더와 비정수 20ms 길이의 원본도 표본 수를 보존한다", () => {
    const output = prepareGeneratedVideoOpusPackets(header(), packets(52, 0), 47999);
    expect(output.frames.at(-1)?.discardPaddingNs).toBe(13520833);
    expect(output.frames.length * 960 - output.preSkipSamples - output.discardedEndSamples).toBe(47999);
  });
  it("첫 음수만 clamp하거나 패킷 간격을 변경한 결과는 거부한다", () => {
    const broken = packets(52); const first = broken[0];
    if (!first) throw new Error("fixture packet missing");
    broken[0] = { ...first, timestampUs: 0 };
    expect(() => prepareGeneratedVideoOpusPackets(header(), broken, 48000)).toThrow(/시간/);
    expect(() => prepareGeneratedVideoOpusPackets(header(), packets(52, -7000), 48000)).toThrow(/시각/);
  });
  it("원본 끝 표본을 충족하지 않는 패킷과 잘못된 OpusHead를 성공시키지 않는다", () => {
    expect(() => prepareGeneratedVideoOpusPackets(header(), packets(50), 48000)).toThrow(/끝 표본/);
    const badHeader = header(); badHeader[9] = 1;
    expect(() => prepareGeneratedVideoOpusPackets(badHeader, packets(52), 48000)).toThrow(/초기화/);
    expect(() => prepareGeneratedVideoOpusPackets(header(1000), packets(52), 48000)).toThrow(/지연/);
  });
  it("실제 TOC에서 20ms가 아닌 패킷 또는 시간 역행을 거부한다", () => {
    const bad = packets(52); bad[10] = { data: new Uint8Array([0xf0, 0]), timestampUs: 193500 };
    expect(() => prepareGeneratedVideoOpusPackets(header(), bad, 48000)).toThrow(/20ms/);
    expect(() => prepareGeneratedVideoOpusPackets(header(), [...packets(10), ...packets(42)], 48000)).toThrow(/시간/);
  });
  it("명시적 취소와 지원하지 않는 브라우저에서는 오디오를 생략한 성공 결과가 없다", async () => {
    const mix = { sampleRate: 48000 as const, channels: 2 as const, sampleFrames: 1, durationSec: 1 / 48000, clippedSampleCount: 0, pcmS16Le: new Uint8Array(4) };
    const aborted = new AbortController(); aborted.abort();
    await expect(encodeGeneratedVideoOpus(mix, aborted.signal)).rejects.toMatchObject({ name: "AbortError" });
    vi.stubGlobal("AudioEncoder", undefined);
    await expect(encodeGeneratedVideoOpus(mix, new AbortController().signal)).rejects.toThrow(/지원하지/);
  });

  it("raw Opus 요청에서도 실제 인코더의 OpusHead를 받아야만 파일 트랙을 만든다", async () => {
    const state: { config?: AudioEncoderConfig; firstData?: AudioDataInit; withMetadata: boolean } = { withMetadata: true };
    class AudioFrame {
      readonly timestamp: number;
      constructor(init: AudioDataInit) { this.timestamp = init.timestamp; state.firstData ??= init; }
      close() { /* 테스트 프레임이 보유한 메모리 해제를 표현한다. */ }
    }
    class Encoder {
      static async isConfigSupported(config: AudioEncoderConfig) { return { supported: true, config }; }
      state = "configured"; readonly encodeQueueSize = 0;
      constructor(private readonly handlers: AudioEncoderInit) {}
      configure(config: AudioEncoderConfig) { state.config = config; }
      encode(frame: AudioFrame) {
        this.handlers.output({ type: "key", timestamp: frame.timestamp - 6500, duration: 20000, byteLength: 2,
          copyTo: (destination) => { const bytes = ArrayBuffer.isView(destination) ? new Uint8Array(destination.buffer, destination.byteOffset, destination.byteLength) : new Uint8Array(destination); bytes.set([0xf8, 0]); },
        }, state.withMetadata ? { decoderConfig: { codec: "opus", sampleRate: 48000, numberOfChannels: 2, description: header() } } : undefined);
      }
      async flush() { return; }
      close() { this.state = "closed"; }
    }
    vi.stubGlobal("AudioEncoder", Encoder); vi.stubGlobal("AudioData", AudioFrame);
    const pcm = new Uint8Array(960 * 4); const view = new DataView(pcm.buffer); view.setInt16(0, 8192, true); view.setInt16(2, -16384, true);
    const mix = { sampleRate: 48000 as const, channels: 2 as const, sampleFrames: 960, durationSec: .02, clippedSampleCount: 0, pcmS16Le: pcm };
    const output = await encodeGeneratedVideoOpus(mix, new AbortController().signal);
    expect(state.config?.opus?.format).toBe("opus");
    expect(output.preSkipSamples).toBe(312); expect(output.frames).toHaveLength(2);
    expect(state.firstData).toMatchObject({ format: "f32-planar", numberOfFrames: 960, numberOfChannels: 2 });
    const data = state.firstData?.data;
    if (!(data instanceof Float32Array)) throw new Error("float PCM이 없어요.");
    expect(data[0]).toBe(.25); expect(data[960]).toBe(-.5);
    state.withMetadata = false;
    await expect(encodeGeneratedVideoOpus(mix, new AbortController().signal)).rejects.toThrow(/pre-skip/);
  });
});
