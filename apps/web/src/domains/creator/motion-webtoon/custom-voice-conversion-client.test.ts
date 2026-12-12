import { beforeEach, describe, expect, it, vi } from "vitest";
import { customVoiceClient } from "./custom-voice-client";
import { customVoiceConvertSchema, inspectCustomVoiceWave, type CustomVoiceConvert } from "@toonstudio/contracts/custom-voice";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/platform/api", () => ({ api: { post: mocks.post } }));
const voice = "bf5800ad-d15b-4dc1-b17a-cccd74931321";
function wave(rate = 24000): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44 + rate * 2); const view = new DataView(bytes.buffer);
  const ascii = (offset: number, value: string) => { for (let i = 0; i < value.length; i += 1) bytes[offset + i] = value.charCodeAt(i); };
  ascii(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); ascii(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); ascii(36, "data"); view.setUint32(40, bytes.length - 44, true);
  view.setInt16(44, 12345, true); return bytes;
}
function encoded(bytes: Uint8Array): string { let value = ""; for (const byte of bytes) value += String.fromCharCode(byte); return btoa(value); }
function request(): CustomVoiceConvert { return { expectedOwnerId: "owner", audioBase64: encoded(wave()), consent: { ownOrAuthorizedSource: true, allowVoiceConversion: true, allowProviderProcessing: true } }; }
function response(audioBase64 = encoded(wave())) { return { status: "ready", provider: "elevenlabs", model: "eleven_multilingual_sts_v2", voice,
  mimeType: "audio/wav", audioBase64, sampleRate: 24000, channels: 1, durationSec: 1, generatedAt: "2026-12-10T00:00:00.000Z" }; }
beforeEach(() => { mocks.post.mockReset(); });

describe("변환 요청과 WAV의 브라우저 계약", () => {
  it("같은 명시 요청 키를 전달하고 응답의 실제 WAV 표본을 Blob으로 보존한다", async () => {
    mocks.post.mockResolvedValue(response()); const signal = new AbortController().signal; const input = request();
    const output = await customVoiceClient.convert(voice, input, "conversion-key", signal);
    expect(mocks.post).toHaveBeenCalledWith(`/creator-intelligence/custom-voices/${voice}/convert`, input,
      expect.objectContaining({ retry: 0, signal, headers: { "Idempotency-Key": "conversion-key" } }));
    expect(new Uint8Array(await output.blob.arrayBuffer())).toEqual(wave());
    expect(inspectCustomVoiceWave(wave(), { minSeconds: 1, maxSeconds: 60 })).toMatchObject({ sampleRate: 24000, channels: 1, durationSec: 1 });
  });
  it("다른 음성·압축 바이트·sample rate·길이 위조를 거절한다", async () => {
    const invalid = [response(encoded(new Uint8Array(100))), response(encoded(wave(8000))), { ...response(), durationSec: 3 }, { ...response(), voice: crypto.randomUUID() }];
    for (const value of invalid) { mocks.post.mockResolvedValueOnce(value); await expect(customVoiceClient.convert(voice, request(), "conversion-key")).rejects.toThrow(); }
    expect(mocks.post).toHaveBeenCalledTimes(4);
  });
  it("잘린 청크·중복 청크·표본 정렬·동의·취소 경계를 실패로 남긴다", async () => {
    const bytes = wave(); const broken = bytes.slice(); new DataView(broken.buffer).setUint32(40, bytes.length, true);
    expect(() => inspectCustomVoiceWave(broken, { minSeconds: 1, maxSeconds: 60 })).toThrow();
    const tail = new Uint8Array(bytes.length + 1); tail.set(bytes); new DataView(tail.buffer).setUint32(4, tail.length - 8, true);
    expect(() => inspectCustomVoiceWave(tail, { minSeconds: 1, maxSeconds: 60 })).toThrow();
    const duplicate = new Uint8Array(bytes.length + 8); duplicate.set(bytes); duplicate.set(new TextEncoder().encode("data"), bytes.length);
    new DataView(duplicate.buffer).setUint32(4, duplicate.length - 8, true);
    expect(() => inspectCustomVoiceWave(duplicate, { minSeconds: 1, maxSeconds: 60 })).toThrow();
    const misaligned = bytes.slice(0, bytes.length - 1); const misalignedView = new DataView(misaligned.buffer);
    misalignedView.setUint32(4, misaligned.length - 8, true); misalignedView.setUint32(40, misaligned.length - 44, true);
    expect(() => inspectCustomVoiceWave(misaligned, { minSeconds: 0.1, maxSeconds: 60 })).toThrow();
    expect(customVoiceConvertSchema.safeParse({ ...request(), consent: { ...request().consent, allowVoiceConversion: false } }).success).toBe(false);
    const controller = new AbortController(); controller.abort();
    await expect(customVoiceClient.convert(voice, request(), "conversion-key", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.post).not.toHaveBeenCalled();
  });
});
