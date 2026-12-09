import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGeneratedVideoComposition } from "./generated-video-composition";
import { defaultGeneratedVideoEdit, type EditableGeneratedClip } from "./generated-video-edit";
import type { GeneratedVideoAudioTrack } from "./generated-video-audio";
import { generatedVideoSourceAudioPcmBytes, inspectGeneratedVideoSourceAudio, mixGeneratedVideoSourceAudio, readGeneratedVideoSourceAudio, type GeneratedVideoSourceAudio } from "./generated-video-source-audio";

const mocks = vi.hoisted(() => ({ probe: vi.fn() }));
vi.mock("./generated-video-media", async (importOriginal) => ({ ...await importOriginal<typeof import("./generated-video-media")>(), probeGeneratedVideo: mocks.probe }));
beforeEach(() => { mocks.probe.mockResolvedValue({ durationSec: 1, width: 16, height: 16, mimeType: "video/mp4" }); });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

function concat(...values: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(values.reduce((sum, item) => sum + item.length, 0)); let at = 0;
  for (const value of values) { result.set(value, at); at += value.length; } return result;
}
function u32(value: number): Uint8Array<ArrayBuffer> { const bytes = new Uint8Array(4); new DataView(bytes.buffer).setUint32(0, value); return bytes; }
function box(name: string, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> { const body = concat(...parts); return concat(u32(body.length + 8), new TextEncoder().encode(name), body); }
function mp4Fixture(offset = 0, duration = 1, channels = 2, edits = 1): Uint8Array<ArrayBuffer> {
  const clock = (scale: number, seconds: number) => concat(new Uint8Array(12), u32(scale), u32(Math.round(seconds * scale)), new Uint8Array(4));
  const entry = new Uint8Array(28); const view = new DataView(entry.buffer); view.setUint16(6, 1); view.setUint16(16, channels); view.setUint16(18, 16); view.setUint32(24, 48000 * 65536);
  const descriptor = (tag: number, body: Uint8Array) => concat(new Uint8Array([tag, body.length]), body);
  const decoder = descriptor(4, concat(new Uint8Array([0x40, 0x15]), new Uint8Array(11), descriptor(5, new Uint8Array([0x11, 0x90]))));
  const esds = box("esds", u32(0), descriptor(3, concat(new Uint8Array([0, 2, 0]), decoder, descriptor(6, new Uint8Array([2])))));
  const table = box("stbl", box("stsd", u32(0), u32(1), box("mp4a", entry, esds)));
  const mdia = box("mdia", box("mdhd", clock(48000, duration)), box("hdlr", new Uint8Array(8), new TextEncoder().encode("soun")), box("minf", table));
  const rate = new Uint8Array([0, 1, 0, 0]);
  const empty = offset ? concat(u32(Math.round(offset * 1000)), u32(0xffffffff), rate) : new Uint8Array();
  const entryBytes = concat(u32(Math.round(duration * 1000)), u32(0), rate);
  const elst = box("edts", box("elst", u32(0), u32((offset ? 1 : 0) + edits), empty, ...Array.from({ length: edits }, () => entryBytes)));
  return concat(box("ftyp", new TextEncoder().encode("isom"), u32(0)), box("moov", box("mvhd", clock(1000, duration + offset)), box("trak", mdia, elst)));
}
function ebml(id: number, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const hex = id.toString(16).padStart(Math.ceil(id.toString(16).length / 2) * 2, "0");
  const tag = Uint8Array.from(hex.match(/../gu) ?? [], (byte) => parseInt(byte, 16));
  const size = body.length < 127 ? new Uint8Array([128 + body.length]) : new Uint8Array([64 + (body.length >> 8), body.length & 255]);
  return concat(tag, size, body);
}
function webmFixture(gap = false): Uint8Array<ArrayBuffer> {
  const track = ebml(0xae, concat(ebml(0xd7, new Uint8Array([1])), ebml(0x83, new Uint8Array([2])), ebml(0x86, new TextEncoder().encode("A_OPUS")), ebml(0xe1, ebml(0x9f, new Uint8Array([2])))));
  const block = (time: number) => ebml(0xa3, new Uint8Array([0x81, time >> 8, time & 255, 0, 0xf8, 0]));
  const cluster = ebml(0x1f43b675, concat(ebml(0xe7, new Uint8Array([0])), block(0), block(gap ? 30 : 20)));
  return concat(ebml(0x1a45dfa3, new Uint8Array()), ebml(0x18538067, concat(ebml(0x1654ae6b, track), cluster)));
}
function clip(id = "first", blob = new Blob([new Uint8Array([1])])): EditableGeneratedClip {
  return { id, name: id, caption: "", blob, edit: defaultGeneratedVideoEdit(1), source: { durationSec: 1, width: 16, height: 16, mimeType: "video/mp4" } };
}
function audio(blob: Blob, value = .25, length = 48000, offset = 0): GeneratedVideoSourceAudio {
  return { blob, sampleRate: 48000, channels: [new Float32Array(length).fill(value)], durationSec: length / 48000, timelineStartSec: offset };
}
function sample(bytes: Uint8Array, frame: number, channel = 0): number { return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getInt16(frame * 4 + channel * 2, true) / 32768; }

describe("원본 오디오 시간 검증과 실제 디코더 경계", () => {
  it("MP4의 leading empty edit를 원본 시간 오프셋으로 보존한다", () => {
    expect(inspectGeneratedVideoSourceAudio(mp4Fixture(.25, .75), "video/mp4")).toMatchObject({ timelineStartSec: .25, durationSec: .75, channels: 2, sampleRate: 48000, codec: "aac" });
    expect(() => inspectGeneratedVideoSourceAudio(mp4Fixture(0, 1, 6), "video/mp4")).toThrow();
    expect(() => inspectGeneratedVideoSourceAudio(mp4Fixture(0, 1, 2, 2), "video/mp4")).toThrow();
  });
  it("최종 AAC 검사에만 명시적 4분 한도를 허용하고 기본 원본 한도는 유지한다", () => {
    const bytes = mp4Fixture(0, 60);
    expect(() => inspectGeneratedVideoSourceAudio(bytes, "video/mp4")).toThrow();
    expect(inspectGeneratedVideoSourceAudio(bytes, "video/mp4", { maxBytes: 256 * 1024 * 1024, maxDurationSec: 240 }).durationSec).toBe(60);
    expect(() => inspectGeneratedVideoSourceAudio(bytes, "video/mp4", { maxDurationSec: 1000 })).toThrow();
  });
  it("Opus 실제 packet 길이를 읽고 불연속 시각과 잘린 컨테이너를 거부한다", () => {
    expect(inspectGeneratedVideoSourceAudio(webmFixture(), "video/webm")).toMatchObject({ durationSec: .04, timelineStartSec: 0, channels: 2 });
    expect(() => inspectGeneratedVideoSourceAudio(webmFixture(true), "video/webm")).toThrow();
    expect(() => inspectGeneratedVideoSourceAudio(mp4Fixture().subarray(0, 25), "video/mp4")).toThrow();
  });
  it("실제 decodeAudioData 결과만 반환하고 원본 Blob을 유지한다", async () => {
    let closed = false; let requestedRate = 0; let decodedBytes = 0;
    class Context {
      state = "running";
      constructor(options: AudioContextOptions) { requestedRate = options.sampleRate ?? 0; }
      async decodeAudioData(bytes: ArrayBuffer) { decodedBytes = bytes.byteLength; return { sampleRate: 48000, length: 36000, duration: .75, numberOfChannels: 2, getChannelData: (channel: number) => new Float32Array(36000).fill(channel ? -.25 : .5) }; }
      async close() { closed = true; this.state = "closed"; }
    }
    vi.stubGlobal("AudioContext", Context);
    const bytes = mp4Fixture(.25, .75); const blob = new Blob([bytes], { type: "video/mp4" });
    const result = await readGeneratedVideoSourceAudio(blob);
    expect(result.blob).toBe(blob); expect(result.timelineStartSec).toBe(.25); expect(result.channels[0]?.[0]).toBe(.5); expect(result.channels[1]?.[0]).toBe(-.25);
    expect(decodedBytes).toBe(bytes.length); expect(requestedRate).toBe(48000); expect(closed).toBe(true); expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  });
  it("부분 해독과 선행 취소를 성공이나 무음으로 바꾸지 않는다", async () => {
    class Context { state = "running"; async decodeAudioData() { return { sampleRate: 48000, length: 24000, duration: .5, numberOfChannels: 2 }; } async close() { this.state = "closed"; } }
    vi.stubGlobal("AudioContext", Context); const blob = new Blob([mp4Fixture()]);
    await expect(readGeneratedVideoSourceAudio(blob)).rejects.toThrow(/오디오 시간/);
    const controller = new AbortController(); controller.abort(); mocks.probe.mockClear();
    await expect(readGeneratedVideoSourceAudio(blob, controller.signal)).rejects.toMatchObject({ name: "AbortError" }); expect(mocks.probe).not.toHaveBeenCalled();
  });
});

describe("편집 시간과 원본 PCM 합성", () => {
  it("trim·2배속·역재생을 source의 실제 표본에 적용한다", async () => {
    const original = clip(); const samples = Float32Array.from({ length: 48000 }, (_, index) => index / 96000);
    const source = { ...audio(original.blob), channels: [samples, Float32Array.from(samples, (value) => -value)] };
    const edited = { ...original, edit: { ...original.edit, startSec: .2, endSec: .6, speed: 2 } };
    const forward = await mixGeneratedVideoSourceAudio(createGeneratedVideoComposition([edited]), new Map([[original.blob, source]]));
    expect(sample(forward.pcmS16Le, 0)).toBeCloseTo(.1, 4); expect(sample(forward.pcmS16Le, 4800)).toBeCloseTo(.2, 4); expect(sample(forward.pcmS16Le, 4800, 1)).toBeCloseTo(-.2, 4);
    const reverse = await mixGeneratedVideoSourceAudio(createGeneratedVideoComposition([{ ...edited, edit: { ...edited.edit, reverse: true } }]), new Map([[original.blob, source]]));
    expect(sample(reverse.pcmS16Le, 0)).toBeCloseTo(samples[28799] ?? 0, 4); expect(sample(reverse.pcmS16Le, 4800)).toBeCloseTo(.2, 4);
    expect(sample(reverse.pcmS16Le, reverse.sampleFrames - 1)).toBe(0); expect(samples[0]).toBe(0); expect(samples[47999]).toBeCloseTo(.4999896);
  });
  it("양수 원본 오프셋은 정재생·역재생에서도 무음 위치를 보존한다", async () => {
    const original = clip(); const cache = new Map([[original.blob, audio(original.blob, .5, 24000, .5)]]);
    const forward = await mixGeneratedVideoSourceAudio(createGeneratedVideoComposition([original]), cache);
    expect(sample(forward.pcmS16Le, 0)).toBe(0); expect(sample(forward.pcmS16Le, 23999)).toBe(0); expect(sample(forward.pcmS16Le, 24000)).toBeCloseTo(.5, 4);
    const reverse = await mixGeneratedVideoSourceAudio(createGeneratedVideoComposition([{ ...original, edit: { ...original.edit, reverse: true } }]), cache);
    expect(sample(reverse.pcmS16Le, 0)).toBeCloseTo(.5, 4); expect(sample(reverse.pcmS16Le, 24000)).toBe(0);
  });
  it("서로 다른 원본의 crossfade와 개별 fade를 공통 gain으로 적용한다", async () => {
    const first = clip(); const second = { ...clip("second"), edit: { ...defaultGeneratedVideoEdit(1), transitionIn: "crossfade" as const, transitionSec: .5 } };
    const mix = await mixGeneratedVideoSourceAudio(createGeneratedVideoComposition([first, second]), new Map([[first.blob, audio(first.blob, .25)], [second.blob, audio(second.blob, .75)]]));
    expect(mix.sampleFrames).toBe(72000); expect(sample(mix.pcmS16Le, 24000)).toBeCloseTo(.25, 4); expect(sample(mix.pcmS16Le, 36000)).toBeCloseTo(.5, 4); expect(sample(mix.pcmS16Le, 60000)).toBeCloseTo(.75, 4);
    const faded = { ...first, edit: { ...first.edit, fadeInSec: .25, fadeOutSec: .25 } };
    const fades = await mixGeneratedVideoSourceAudio(createGeneratedVideoComposition([faded]), new Map([[first.blob, audio(first.blob, .5)]]));
    expect(sample(fades.pcmS16Le, 0)).toBe(0); expect(sample(fades.pcmS16Le, 6000)).toBeCloseTo(.25, 4); expect(sample(fades.pcmS16Le, 47999)).toBeLessThan(.0001);
  });
  it("별도 오디오를 먼저 포화하지 않고 원본과 합산한 뒤 한 번만 제한한다", async () => {
    const original = clip(); const attached: GeneratedVideoAudioTrack = { id: "dialogue", name: "dialogue.wav", blob: new Blob([new Uint8Array([1])], { type: "audio/wav" }), sampleRate: 48000, channels: [new Float32Array(48000).fill(.75)], durationSec: 1, timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: 1, volume: 2 };
    const mix = await mixGeneratedVideoSourceAudio(createGeneratedVideoComposition([original]), new Map([[original.blob, audio(original.blob, -.75)]]), { audioTracks: [attached] });
    expect(sample(mix.pcmS16Le, 0)).toBeCloseTo(.75, 4); expect(mix.clippedSampleCount).toBe(0);
  });
  it("음량0 구간만 명시적으로 제외하며 Blob identity와 누락 캐시를 검증한다", async () => {
    const original = clip(); const plan = createGeneratedVideoComposition([original]);
    await expect(mixGeneratedVideoSourceAudio(plan, new Map())).rejects.toThrow(/먼저 읽어/);
    const muted = await mixGeneratedVideoSourceAudio(plan, new Map(), { volumes: { first: 0 } }); expect(muted.pcmS16Le.every((value) => value === 0)).toBe(true);
    await expect(mixGeneratedVideoSourceAudio(plan, new Map([[original.blob, audio(new Blob([new Uint8Array([1])]))]]))).rejects.toThrow();
    await expect(mixGeneratedVideoSourceAudio(plan, new Map(), { volumes: { first: NaN } })).rejects.toThrow();
  });
  it("분할에서 공유한 PCM은 한 번만 계산하고 취소 중 원본을 바꾸지 않는다", async () => {
    const original = clip(); const source = audio(original.blob); const cache = new Map([[original.blob, source]]);
    expect(generatedVideoSourceAudioPcmBytes(cache)).toBe(48000 * 4);
    const controller = new AbortController(); const pending = mixGeneratedVideoSourceAudio(createGeneratedVideoComposition([original]), cache, { signal: controller.signal }); controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" }); expect(source.channels[0]?.[0]).toBe(.25); expect(cache.get(original.blob)).toBe(source);
  });
});
