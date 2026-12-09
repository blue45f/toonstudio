import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeGeneratedVideoAac, GeneratedVideoAacUnavailableError, prepareGeneratedVideoAacPackets } from "./generated-video-aac";
import type { GeneratedVideoAudioMix } from "./generated-video-audio";

const ASC = new Uint8Array([0x11, 0x90]);
function packets(count: number, delay = 1024) {
  return Array.from({ length: count }, (_, index) => ({ data: new Uint8Array([0x21, index & 255]), timestampUs: Math.round((index * 1024 - delay) * 1_000_000 / 48000) }));
}
function mix(frames = 1024): GeneratedVideoAudioMix {
  const pcmS16Le = new Uint8Array(frames * 4); const view = new DataView(pcmS16Le.buffer); view.setInt16(0, 8192, true); view.setInt16(2, -16384, true);
  return { pcmS16Le, sampleFrames: frames, durationSec: frames / 48000, sampleRate: 48000, channels: 2, clippedSampleCount: 0 };
}
afterEach(() => vi.unstubAllGlobals());

describe("AAC 실제 초기화·priming·끝 표본 계약", () => {
  it("음수 첫 시각에서 실제 지연을 구하고 1024의 배수가 아닌 끝 길이를 보존한다", () => {
    const source = packets(51); const result = prepareGeneratedVideoAacPackets(ASC, source, 47999);
    expect(result).toMatchObject({ codec: "aac", sampleRate: 48000, channels: 2, encoderDelayFrames: 1024, sampleFrames: 47999 });
    expect(result.samples).toHaveLength(48); expect(result.codecPrivate).toEqual(ASC); expect(source).toHaveLength(51);
    expect(result.samples[0]?.data).not.toBe(source[0]?.data);
  });
  it("0 시작 timestamp를 무지연으로 추정하지 않는다", () => {
    expect(() => prepareGeneratedVideoAacPackets(ASC, packets(3, 0), 1024)).toThrow(GeneratedVideoAacUnavailableError);
    try { prepareGeneratedVideoAacPackets(ASC, packets(3, 0), 1024); } catch (error) { expect(error).toMatchObject({ code: "unreported-delay" }); }
  });
  it("시각 누락·끝 표본 누락·AAC 아닌 설정·ADTS를 거부한다", () => {
    const broken = packets(51); const item = broken[10]; if (!item) throw new Error("fixture missing"); broken[10] = { ...item, timestampUs: item.timestampUs + 100 };
    expect(() => prepareGeneratedVideoAacPackets(ASC, broken, 47999)).toThrow(/시간/);
    expect(() => prepareGeneratedVideoAacPackets(ASC, packets(47), 47999)).toThrow(/끝 표본/);
    expect(() => prepareGeneratedVideoAacPackets(new Uint8Array([0x2b, 0x90]), packets(3), 1024)).toThrow(/AAC-LC/);
    const adts = packets(3); const first = adts[0]; if (!first) throw new Error("fixture missing"); adts[0] = { ...first, data: new Uint8Array([0xff, 0xf1, 0x4c]) };
    expect(() => prepareGeneratedVideoAacPackets(ASC, adts, 1024)).toThrow(/ADTS/);
  });
  it("관측 가능한 2112 표본 지연도 고정값 없이 처리한다", () => {
    const result = prepareGeneratedVideoAacPackets(ASC, packets(6, 2112), 2501);
    expect(result.encoderDelayFrames).toBe(2112); expect(result.samples).toHaveLength(5); expect(result.sampleFrames).toBe(2501);
  });
  it("취소 또는 실제 capability 미지원은 원본 PCM을 유지하는 오류다", async () => {
    const input = mix(); const original = input.pcmS16Le.slice(); const controller = new AbortController(); controller.abort();
    await expect(encodeGeneratedVideoAac(input, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    vi.stubGlobal("AudioEncoder", undefined);
    await expect(encodeGeneratedVideoAac(input, new AbortController().signal)).rejects.toMatchObject({ code: "unsupported" }); expect(input.pcmS16Le).toEqual(original);
  });

  it("native API에는 raw AAC를 요청하고 실제 metadata와 음수 timestamp만 사용한다", async () => {
    const state: { config?: AudioEncoderConfig; firstData?: AudioDataInit; withMetadata: boolean; zeroStart: boolean; closed: number } = { withMetadata: true, zeroStart: false, closed: 0 };
    class Frame {
      readonly timestamp: number;
      constructor(init: AudioDataInit) { this.timestamp = init.timestamp; state.firstData ??= init; }
      close() { /* 프레임 수명 종료를 관측하는 API 대역이다. */ }
    }
    class Encoder {
      static async isConfigSupported(config: AudioEncoderConfig) { return { supported: true, config }; }
      state = "configured"; readonly encodeQueueSize = 0; private index = 0;
      constructor(private readonly handlers: AudioEncoderInit) {}
      configure(config: AudioEncoderConfig) { state.config = config; }
      encode(_frame: Frame) {
        const timestamp = Math.round((this.index++ * 1024 - (state.zeroStart ? 0 : 1024)) * 1_000_000 / 48000);
        this.handlers.output({ type: "key", timestamp, duration: 21333, byteLength: 2, copyTo: (destination) => { const bytes = ArrayBuffer.isView(destination) ? new Uint8Array(destination.buffer, destination.byteOffset, destination.byteLength) : new Uint8Array(destination); bytes.set([0x21, 0]); } }, state.withMetadata ? { decoderConfig: { codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, description: ASC } } : undefined);
      }
      async flush() { return; }
      close() { this.state = "closed"; state.closed++; }
    }
    vi.stubGlobal("AudioEncoder", Encoder); vi.stubGlobal("AudioData", Frame);
    const input = mix(); const result = await encodeGeneratedVideoAac(input, new AbortController().signal);
    expect(state.config?.aac?.format).toBe("aac"); expect(result.encoderDelayFrames).toBe(1024); expect(result.sampleFrames).toBe(1024);
    const data = state.firstData?.data; if (!(data instanceof Float32Array)) throw new Error("fixture PCM missing");
    expect(data[0]).toBe(.25); expect(data[1024]).toBe(-.5); expect(state.closed).toBe(1);
    state.withMetadata = false; await expect(encodeGeneratedVideoAac(input, new AbortController().signal)).rejects.toThrow(/AudioSpecificConfig/);
    state.withMetadata = true; state.zeroStart = true; await expect(encodeGeneratedVideoAac(input, new AbortController().signal)).rejects.toMatchObject({ code: "unreported-delay" });
  });
});
