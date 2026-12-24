import { afterEach, describe, expect, it, vi } from "vitest";
import { GenerativeAiOffError, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { captureDubbingAudio, dubbingWave } from "./creative-dubbing-audio";
import { attachDubbingId, clearDubbingReceipt, pollDubbingJob, readDubbingReceipt, submitDubbingJob, type DubbingReceipt, type DubbingSlot } from "./creative-dubbing";
import type { CreativeReference } from "./creative-provider-schema";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_namespace: string, ko: string) => ko }));

const audio: CreativeReference = { id: "audio", kind: "audio", role: "source", name: "a.wav", dataUrl: "data:audio/wav;base64,UklGRgQAAABXQVZF", durationSec: 2 };
const request = { kind: "synthesize", confirmed: true, text: "  번역 결과  ", language: "Korean", speed: 1.1, pitch: 2 } as const;
const receipt: DubbingReceipt = { nonce: crypto.randomUUID(), id: "voice-123", kind: "synthesize", startedAt: Date.now() };
const done = { request_id: receipt.id, status: "COMPLETED" };
function memory(): DubbingSlot {
  let raw: string | null = null;
  return {
    async read() { return raw; },
    async swap(expected, next) {
      if (raw !== expected) return false;
      raw = next;
      return true;
    },
  };
}
function mockQueue(...responses: unknown[]) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(responses.shift()));
  return { signal: new AbortController().signal, current: () => true, fetch };
}
afterEach(() => { vi.unstubAllGlobals(); setGenerativeAiOn(true); });

describe("더빙 전사·음성 합성", () => {
  it("무동의, 잘못된 음원, 잘못된 속도, 세션 변경은 전송 전에 중단한다", async () => {
    const slot = memory(); const deps = mockQueue();
    await expect(submitDubbingJob({ ...request, confirmed: false }, "key", slot, deps)).rejects.toThrow();
    await expect(submitDubbingJob({ ...request, speed: 3 }, "key", slot, deps)).rejects.toThrow();
    await expect(submitDubbingJob({ kind: "transcribe", confirmed: true, audio: { ...audio, kind: "video" } }, "key", slot, deps)).rejects.toThrow();
    await expect(submitDubbingJob(request, "key", slot, { ...deps, current: () => false })).rejects.toThrow();
    expect(await slot.read()).toBeNull(); expect(deps.fetch).not.toHaveBeenCalled();
  });

  it("같은 슬롯의 동시 유료 접수를 원자적으로 막고 대본·키는 저장하지 않는다", async () => {
    const slot = memory(); const deps = mockQueue({ request_id: receipt.id, response_url: "https://example.org" });
    const submit = () => submitDubbingJob(request, "personal-key", slot, deps);
    const results = await Promise.allSettled([submit(), submit()]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(deps.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = deps.fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://queue.fal.run/fal-ai/minimax/speech-2.8-turbo");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      prompt: "번역 결과", language_boost: "Korean", audio_setting: { format: "mp3" },
      voice_setting: { speed: 1.1, pitch: 2 }, output_format: "url", enable_safety_checker: true,
    });
    expect(await readDubbingReceipt(slot)).toMatchObject({ kind: "synthesize", id: receipt.id });
    expect(await slot.read()).not.toMatch(/번역 결과|personal-key/u);
  });

  it("불확실한 접수는 재전송하지 않고 수동 ID로 조회하며 오래된 창은 이를 지울 수 없다", async () => {
    const slot = memory(); const deps = mockQueue({ request_id: "../escape" }, done, { text: "  대사  " });
    const send = () => submitDubbingJob({ kind: "transcribe", confirmed: true, audio }, "key", slot, deps);
    await expect(send()).rejects.toThrow();
    await expect(send()).rejects.toThrow();
    expect(deps.fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(deps.fetch.mock.calls[0]?.[1]?.body))).toEqual({ audio_url: audio.dataUrl, task: "transcribe", language: null });
    const unresolved = await readDubbingReceipt(slot);
    if (!unresolved) throw new Error("missing receipt");
    expect(unresolved.id).toBeNull();
    await expect(attachDubbingId(slot, unresolved, "x/y")).rejects.toThrow();
    const resumed = await attachDubbingId(slot, unresolved, "voice-123");
    await expect(clearDubbingReceipt(slot, unresolved)).rejects.toThrow();
    expect(await pollDubbingJob(resumed, "key", deps)).toEqual({ state: "transcribed", text: "대사" });
    expect(deps.fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://queue.fal.run/fal-ai/wizper", "https://queue.fal.run/fal-ai/wizper/requests/voice-123/status", "https://queue.fal.run/fal-ai/wizper/requests/voice-123",
    ]);
    await clearDubbingReceipt(slot, resumed);
    expect(await slot.read()).toBeNull();
  });

  it("다른 접수 ID, 비허용 URL, 크기 초과, 세션 변경에 결과 요청을 막는다", async () => {
    const other = mockQueue({ ...done, request_id: "wrong-id" });
    await expect(pollDubbingJob(receipt, "key", other)).rejects.toThrow();
    expect(other.fetch).toHaveBeenCalledTimes(1);
    for (const file of [{ url: "https://evil.invalid/test.mp3" }, { url: "https://fal.media/audio.mp3", file_size: 15_000_001 }]) {
      const deps = mockQueue(done, { audio: file });
      await expect(pollDubbingJob(receipt, "key", deps)).rejects.toThrow();
      expect(deps.fetch).toHaveBeenCalledTimes(2);
    }
    const expired = mockQueue(done);
    await expect(pollDubbingJob(receipt, "key", { ...expired, current: () => expired.fetch.mock.calls.length === 0 })).rejects.toThrow();
    expect(expired.fetch).toHaveBeenCalledTimes(1);
  });

  it("결과 파일은 인증 헤더 없이 내려받고 MP3로 위장한 응답을 거부한다", async () => {
    const deps = mockQueue(done, { audio: { url: "https://fal.media/audio.mp3" } }, { not: "audio" });
    await expect(pollDubbingJob(receipt, "key", deps)).rejects.toThrow();
    expect(deps.fetch.mock.calls[0]?.[0]).toBe("https://queue.fal.run/fal-ai/minimax/requests/voice-123/status");
    expect(deps.fetch.mock.calls[2]?.[1]).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
    expect(deps.fetch.mock.calls[2]?.[1]?.headers).toBeUndefined();
  });
});

describe("기기 내 음성 처리", () => {
  it("스테레오를 24kHz 모노 PCM16 WAV로 만들고 120초 초과는 거부한다", () => {
    const buffer = { length: 3, sampleRate: 24_000, numberOfChannels: 2, getChannelData: (ch: number) => Float32Array.of(1, -1, ch === 0 ? 1 : -1) };
    const wave = dubbingWave(buffer);
    const view = new DataView(wave);
    expect(new TextDecoder().decode(wave.slice(0, 4))).toBe("RIFF");
    expect(view.getUint32(24, true)).toBe(24_000);
    expect(view.getUint16(22, true)).toBe(1);
    expect([44, 46, 48].map((index) => view.getInt16(index, true))).toEqual([32767, -32768, 0]);
    expect(() => dubbingWave({ ...buffer, length: 120 * 24_000 + 1 })).toThrow();
  });

  it("녹음 권한 대기 중 취소하면 뒤늦게 도착한 스트림도 즉시 해제한다", async () => {
    const stop = vi.fn(); const onStart = vi.fn(); const owner = new AbortController();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } });
    const promise = captureDubbingAudio(owner.signal, onStart);
    owner.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(stop).toHaveBeenCalledTimes(1); expect(onStart).not.toHaveBeenCalled();
  });
});

describe("생성형 AI를 꺼 두었을 때의 더빙", () => {
  it("음성 합성은 접수증을 남기지 않고 보내지 않으며, 다시 켜면 접수한다", async () => {
    const slot = memory(); const deps = mockQueue({ request_id: receipt.id }); setGenerativeAiOn(false);
    await expect(submitDubbingJob(request, "key", slot, deps)).rejects.toThrow(GenerativeAiOffError);
    expect(await slot.read()).toBeNull(); expect(deps.fetch).not.toHaveBeenCalled();
    setGenerativeAiOn(true); expect(await submitDubbingJob(request, "key", slot, deps)).toMatchObject({ id: receipt.id });
  });

  it("접수증을 적은 뒤 끄거나 보내는 길에서 막히면 접수증을 지워 다음 접수를 막지 않는다", async () => {
    const slot = memory(); const deps = mockQueue();
    const offAfterReceipt: DubbingSlot = { read: slot.read, async swap(expected, next) { const done = await slot.swap(expected, next); if (next) setGenerativeAiOn(false); return done; } };
    await expect(submitDubbingJob(request, "key", offAfterReceipt, deps)).rejects.toThrow(GenerativeAiOffError);
    expect(await slot.read()).toBeNull(); expect(deps.fetch).not.toHaveBeenCalled(); setGenerativeAiOn(true);
    deps.fetch.mockImplementationOnce(async () => { setGenerativeAiOn(false); throw new GenerativeAiOffError(); });
    await expect(submitDubbingJob(request, "key", slot, deps)).rejects.toThrow(GenerativeAiOffError);
    expect(await slot.read()).toBeNull();
  });

  it("받아쓰기와 이미 접수한 결과의 조회는 꺼도 된다", async () => {
    const slot = memory(); const deps = mockQueue({ request_id: "script-1" }, { ...done, request_id: "script-1" }, { text: "대사" }); setGenerativeAiOn(false);
    const accepted = await submitDubbingJob({ kind: "transcribe", confirmed: true, audio }, "key", slot, deps);
    expect(await pollDubbingJob(accepted, "key", deps)).toEqual({ state: "transcribed", text: "대사" });
  });
});
