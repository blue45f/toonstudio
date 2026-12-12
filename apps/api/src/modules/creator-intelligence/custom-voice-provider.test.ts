import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createElevenLabsCustomVoiceProvider, validateCustomVoiceSample } from "./custom-voice-provider";

const identity = { id: "bf5800ad-d15b-4dc1-b17a-cccd74931321", ownerId: "test-owner", sampleHash: "a".repeat(64) };
const secret = "fixture-only-voice-metadata-secret";
const env = () => ({ CREATOR_INTELLIGENCE_CUSTOM_VOICE_ENABLED: "true", ELEVENLABS_API_KEY: "fixture-only-key", CREATOR_CUSTOM_VOICE_METADATA_SECRET: secret });
function wave() {
  const bytes = Buffer.alloc(44 + 80_000); bytes.write("RIFF", 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(16000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(80_000, 40); return bytes;
}
describe("실제 ElevenLabs IVC 계약 어댑터", () => {
  it("검증한 WAV를 multipart로 등록하고 서명된 메타데이터를 전달한다", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ voice_id: "created-voice", requires_verification: true })));
    const provider = createElevenLabsCustomVoiceProvider({ env, fetch: fetcher });
    expect(await provider.create(identity, wave())).toEqual({ id: "created-voice", requiresVerification: true });
    const call = fetcher.mock.calls[0]; if (!call) throw new Error("fixture 누락");
    expect(call[0]).toBe("https://api.elevenlabs.io/v1/voices/add");
    const form = call[1]?.body; expect(form).toBeInstanceOf(FormData);
    if (!(form instanceof FormData)) throw new Error("FormData 누락");
    expect(form.getAll("files")).toHaveLength(1);
    expect(JSON.parse(String(form.get("labels")))).toEqual({ toonstudio_voice_id: identity.id, toonstudio_binding: createHmac("sha256", secret).update(JSON.stringify([identity.ownerId, identity.id, identity.sampleHash])).digest("hex") });
  });
  it("이름만 같은 공급자 음성은 복구하지 않고 서명과 계정을 대조한다", async () => {
    const labels = { toonstudio_voice_id: identity.id, toonstudio_binding: createHmac("sha256", secret).update(JSON.stringify([identity.ownerId, identity.id, identity.sampleHash])).digest("hex") };
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ voices: [{ voice_id: "matching-voice", name: `toonstudio-${identity.id}`, labels, voice_verification: { requires_verification: false, is_verified: true } }] })));
    const provider = createElevenLabsCustomVoiceProvider({ env, fetch: fetcher });
    expect(await provider.find(identity)).toEqual({ id: "matching-voice", requiresVerification: false });
    expect(await provider.find({ ...identity, ownerId: "another-account" })).toBeNull();
  });
  it("24kHz PCM 응답을 실제 WAV로 포장하며 DELETE 404는 삭제 확인으로 처리한다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(Uint8Array.of(0, 0, 255, 127))).mockResolvedValueOnce(new Response(null, { status: 404 }));
    const provider = createElevenLabsCustomVoiceProvider({ env, fetch: fetcher });
    const output = await provider.synthesize("owned-voice", "hello");
    expect(Buffer.from(output).toString("ascii", 0, 4)).toBe("RIFF"); expect(Buffer.from(output).readUInt32LE(24)).toBe(24000); expect([...output.subarray(44)]).toEqual([0, 0, 255, 127]);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.elevenlabs.io/v1/text-to-speech/owned-voice?output_format=pcm_24000");
    await expect(provider.remove("owned-voice")).resolves.toBeUndefined();
  });
  it("시간·채널·헤더가 손상된 녹음을 공급자 호출 없이 거절한다", () => {
    const bytes = wave(); expect(() => validateCustomVoiceSample(bytes)).not.toThrow();
    bytes.writeUInt16LE(3, 20); expect(() => validateCustomVoiceSample(bytes)).toThrow("PCM");
    expect(() => validateCustomVoiceSample(Buffer.alloc(44))).toThrow();
  });
});

describe("ElevenLabs 오디오→오디오 계약", () => {
  it("기존 50초 시간 제한과 사용자의 취소 신호를 같은 외부 요청에 전달한다", async () => {
    const timeout = new AbortController(); const user = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    try {
      const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
        const signal = init?.signal; if (!signal) throw Error("signal missing");
        return new Promise<Response>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
      });
      const provider = createElevenLabsCustomVoiceProvider({ env, fetch: fetcher }); if (!provider.convert) throw Error("conversion unavailable");
      const pending = provider.convert("owned-voice", wave(), user.signal); const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(timeoutSpy).toHaveBeenCalledWith(50_000); expect(fetcher).toHaveBeenCalledTimes(1);
      user.abort(); await rejected;
      expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    } finally { timeoutSpy.mockRestore(); }
  });

  it("실제 WAV 파일을 multipart audio로 보내고 WAV24k 응답 바이트를 보존한다", async () => {
    const converted = wave(); converted.writeUInt32LE(24000, 24); converted.writeUInt32LE(48000, 28);
    const fetcher = vi.fn<typeof fetch>(async () => new Response(converted, { headers: { "Content-Type": "audio/wav" } }));
    const provider = createElevenLabsCustomVoiceProvider({ env, fetch: fetcher }); if (!provider.convert) throw Error("conversion unavailable");
    const input = wave(); const output = await provider.convert("owned-voice", input);
    expect(output).toEqual(converted); expect(output).not.toEqual(input);
    const call = fetcher.mock.calls[0]; if (!call) throw Error("request missing");
    expect(call[0]).toBe("https://api.elevenlabs.io/v1/voice-changer/owned-voice?output_format=wav_24000");
    const body = call[1]?.body; if (!(body instanceof FormData)) throw Error("multipart missing");
    expect(body.get("model_id")).toBe("eleven_multilingual_sts_v2"); const audio = body.get("audio");
    if (!(audio instanceof Blob)) throw Error("audio missing"); expect(new Uint8Array(await audio.arrayBuffer())).toEqual(new Uint8Array(input));
    expect(new Headers(call[1]?.headers).has("Content-Type")).toBe(false);
  });
  it("압축 파일·다른 sample rate를 WAV24k로 이름만 바꾸지 않고 거절한다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(Buffer.alloc(120))).mockResolvedValueOnce(new Response(wave()));
    const provider = createElevenLabsCustomVoiceProvider({ env, fetch: fetcher }); if (!provider.convert) throw Error("conversion unavailable");
    await expect(provider.convert("owned-voice", wave())).rejects.toThrow("PCM");
    await expect(provider.convert("owned-voice", wave())).rejects.toThrow("PCM"); expect(fetcher).toHaveBeenCalledTimes(2);
    const controller = new AbortController(); controller.abort();
    await expect(provider.convert("owned-voice", wave(), controller.signal)).rejects.toMatchObject({ name: "AbortError" }); expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
