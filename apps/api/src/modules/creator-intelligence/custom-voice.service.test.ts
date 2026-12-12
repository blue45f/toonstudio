import { CUSTOM_VOICE_CONSENT_POLICY } from "@toonstudio/contracts/custom-voice";
import { describe, expect, it, vi } from "vitest";
import { CustomVoiceController } from "./custom-voice.controller";
import { CustomVoiceError, type CustomVoiceRecord, type CustomVoiceRepository } from "./custom-voice.repository";
import { CustomVoiceService } from "./custom-voice.service";
import type { CustomVoiceProvider } from "./custom-voice-provider";
import { CreatorIntelligencePaidAdmission } from "./creator-intelligence-paid-admission";

function sample(rate = 8000, seconds = 5): Buffer {
  const bytes = Buffer.alloc(44 + rate * seconds * 2); bytes.write("RIFF", 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(bytes.length - 44, 40); return bytes;
}
function input() { return { expectedOwnerId: "owner", requestId: crypto.randomUUID(), name: "내 목소리", sampleBase64: sample().toString("base64"), consent: { policy: CUSTOM_VOICE_CONSENT_POLICY, ownVoice: true, allowSynthesis: true, allowProviderProcessing: true } }; }
function memoryRepository() {
  const records = new Map<string, CustomVoiceRecord>(); const keys = new Map<string, string>();
  const owned = (owner: string, id: string) => { const row = records.get(id); return row?.ownerId === owner ? row : null; };
  const repository: CustomVoiceRepository = {
    list: async (owner) => [...records.values()].filter((row) => row.ownerId === owner),
    get: async (owner, id) => owned(owner, id),
    byKey: async (owner, key) => owned(owner, keys.get(`${owner}:${key}`) ?? ""),
    claim: async (data) => {
      const existing = [...records.values()].find((row) => row.ownerId === data.ownerId && row.sampleHash === data.sampleHash && row.state !== "deleted");
      if (existing) return { created: false, record: existing };
      const now = new Date().toISOString();
      const record: CustomVoiceRecord = { ...data, id: crypto.randomUUID(), provider: "elevenlabs", providerVoiceId: null, state: "creating", consentPolicy: CUSTOM_VOICE_CONSENT_POLICY, consentAtIso: now, revokedAtIso: null, createdAtIso: now, updatedAtIso: now };
      records.set(record.id, record); keys.set(`${data.ownerId}:${data.keyHash}`, record.id); return { created: true, record };
    },
    attach: async (owner, id, providerVoiceId, verification) => {
      const record = owned(owner, id); if (!record) throw new Error("missing");
      const next = { ...record, providerVoiceId, state: record.revokedAtIso ? "delete-pending" : verification ? "verification-required" : "ready" } as const;
      records.set(id, next); return next;
    },
    ambiguous: async (owner, id) => { const record = owned(owner, id); if (record?.state === "creating") records.set(id, { ...record, state: "ambiguous" }); },
    revoke: async (owner, id) => {
      const record = owned(owner, id); if (!record) return null;
      const next = { ...record, revokedAtIso: record.revokedAtIso ?? new Date().toISOString(), state: record.state === "deleted" ? "deleted" : "delete-pending" } as const;
      records.set(id, next); return next;
    },
    deleted: async (owner, id) => {
      const record = owned(owner, id); if (!record) throw new Error("missing");
      const next = { ...record, state: "deleted", revokedAtIso: record.revokedAtIso ?? new Date().toISOString() } as const;
      records.set(id, next); return next;
    },
  };
  return { records, repository };
}
function harness() {
  const memory = memoryRepository();
  const provider = { configured: vi.fn(() => true), create: vi.fn<CustomVoiceProvider["create"]>(async () => ({ id: "provider-owned-voice", requiresVerification: false })),
    find: vi.fn<CustomVoiceProvider["find"]>(async () => null), remove: vi.fn<CustomVoiceProvider["remove"]>(async () => undefined), synthesize: vi.fn<CustomVoiceProvider["synthesize"]>(async () => sample()), convert: vi.fn<NonNullable<CustomVoiceProvider["convert"]>>(async () => sample(24000, 2)) };
  const admission: Pick<CreatorIntelligencePaidAdmission, "execute"> = { execute: async (request) => request.run() };
  const service = new CustomVoiceService(memory.repository, provider, admission);
  return { ...memory, provider, service, admission };
}
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }

describe("복제 음성의 동의·계정·등록 결과 보존", () => {
  it("동의 누락·손상 녹음·인증 누락은 공급자 호출 전에 거절한다", async () => {
    const h = harness(); const value = input();
    await expect(h.service.create("owner", "request-key", { ...value, consent: { ...value.consent, ownVoice: false } })).rejects.toThrow();
    await expect(h.service.create("changed-account", "request-key", value)).rejects.toMatchObject({ status: 403 });
    await expect(h.service.create("owner", "request-key", { ...value, sampleBase64: Buffer.alloc(60).toString("base64") })).rejects.toMatchObject({ status: 400 });
    await expect(new CustomVoiceController(h.service).list(undefined)).rejects.toMatchObject({ status: 401 });
    expect(h.provider.create).not.toHaveBeenCalled();
  });
  it("서버를 다시 열어도 같은 등록을 다시 과금하지 않고 내부 공급자 ID를 노출하지 않는다", async () => {
    const h = harness(); const value = input();
    const first = await h.service.create("owner", "request-key", value);
    expect(first.state).toBe("ready"); expect(first).not.toHaveProperty("providerVoiceId"); expect(first).not.toHaveProperty("ownerId");
    const restarted = new CustomVoiceService(h.repository, h.provider, h.admission);
    expect(await restarted.create("owner", "request-key", value)).toEqual(first);
    expect((await restarted.create("owner", "another-request-key", { ...value, requestId: crypto.randomUUID() })).id).toBe(first.id);
    expect(h.provider.create).toHaveBeenCalledTimes(1);
    await expect(restarted.create("owner", "request-key", { ...value, name: "다른 요청" })).rejects.toMatchObject({ status: 409 });
  });
  it("다른 계정은 조회·삭제·합성을 할 수 없고 공급자 검증을 건너뛰지 못한다", async () => {
    const h = harness(); h.provider.create.mockResolvedValue({ id: "provider-owned-voice", requiresVerification: true });
    const voice = await h.service.create("owner", "request-key", input());
    expect((await h.service.list("other")).voices).toEqual([]);
    await expect(h.service.remove("other", voice.id)).rejects.toMatchObject({ status: 404 });
    await expect(h.service.synthesize("other", voice.id, "speech-key", { text: "대사" })).rejects.toMatchObject({ status: 404 });
    await expect(h.service.synthesize("owner", voice.id, "speech-key", { text: "대사" })).rejects.toMatchObject({ status: 403 });
    expect(h.provider.synthesize).not.toHaveBeenCalled(); expect(h.provider.remove).not.toHaveBeenCalled();
  });
  it("응답이 모호한 등록은 재전송하지 않고 서명된 공급자 조회 결과로 복구한다", async () => {
    const h = harness(); h.provider.create.mockRejectedValue(new Error("response lost")); const value = input();
    const voice = await h.service.create("owner", "request-key", value); expect(voice.state).toBe("ambiguous");
    await h.service.create("owner", "retry-key", { ...value, requestId: crypto.randomUUID() }); expect(h.provider.create).toHaveBeenCalledTimes(1);
    h.provider.find.mockResolvedValue({ id: "provider-owned-voice", requiresVerification: false });
    expect((await h.service.refresh("owner", voice.id)).state).toBe("ready"); expect(h.provider.create).toHaveBeenCalledTimes(1);
  });
  it("공급자 삭제 실패는 철회 상태로 유지하고 명시적 재시도에서만 삭제 완료가 된다", async () => {
    const h = harness(); const voice = await h.service.create("owner", "request-key", input());
    h.provider.remove.mockRejectedValueOnce(new Error("unavailable"));
    const pending = await h.service.remove("owner", voice.id); expect(pending.state).toBe("delete-pending"); expect(pending.revokedAtIso).toBeTruthy();
    await expect(h.service.synthesize("owner", voice.id, "speech-key", { text: "대사" })).rejects.toBeInstanceOf(CustomVoiceError);
    expect((await h.service.remove("owner", voice.id)).state).toBe("deleted"); expect(h.provider.remove).toHaveBeenCalledTimes(2);
  });
  it("공급자 설정을 꺼도 기존 목록과 동의 철회를 유지하고 삭제 완료를 꾸미지 않는다", async () => {
    const h = harness(); const voice = await h.service.create("owner", "request-key", input());
    h.provider.configured.mockReturnValue(false);
    h.provider.remove.mockRejectedValue(new Error("provider disabled"));
    expect(await h.service.list("owner")).toMatchObject({ configured: false, voices: [{ id: voice.id }] });
    await expect(h.service.synthesize("owner", voice.id, "speech-key", { text: "대사" })).rejects.toMatchObject({ status: 503 });
    expect((await h.service.remove("owner", voice.id)).state).toBe("delete-pending");
    expect((await h.service.list("owner")).voices[0]?.revokedAtIso).toBeTruthy();
    await expect(h.service.synthesize("owner", voice.id, "speech-key", { text: "대사" })).rejects.toMatchObject({ status: 403 });
    expect(h.provider.synthesize).not.toHaveBeenCalled();
  });
  it("합성 도중 철회되면 늦게 도착한 결과를 반환하지 않는다", async () => {
    const h = harness(); const voice = await h.service.create("owner", "request-key", input()); const gate = deferred<Uint8Array>();
    h.provider.synthesize.mockReturnValue(gate.promise);
    const generating = h.service.synthesize("owner", voice.id, "speech-key", { text: "대사" });
    await vi.waitFor(() => expect(h.provider.synthesize).toHaveBeenCalledTimes(1));
    await h.service.remove("owner", voice.id); gate.resolve(sample());
    await expect(generating).rejects.toMatchObject({ status: 403 });
  });
  it("합성이 끝났어도 분산 영수증 완료 대기 중 철회되면 응답을 반환하지 않는다", async () => {
    const h = harness(); const voice = await h.service.create("owner", "request-key", input());
    const completed = deferred<void>(); const receipt = deferred<void>();
    const admission: Pick<CreatorIntelligencePaidAdmission, "execute"> = { execute: async (request) => {
      const result = await request.run(); completed.resolve(undefined); await receipt.promise; return result;
    } };
    const service = new CustomVoiceService(h.repository, h.provider, admission);
    const response = service.synthesize("owner", voice.id, "speech-key", { text: "대사" });
    await completed.promise; await h.service.remove("owner", voice.id); receipt.resolve(undefined);
    await expect(response).rejects.toMatchObject({ status: 403 });
    expect(h.provider.synthesize).toHaveBeenCalledTimes(1);
  });
  it("등록 도중 삭제해도 완료 결과가 음성을 다시 활성화하지 않는다", async () => {
    const h = harness(); const gate = deferred<{ id: string; requiresVerification: boolean }>(); h.provider.create.mockReturnValue(gate.promise);
    const creating = h.service.create("owner", "request-key", input());
    await vi.waitFor(() => expect(h.records.size).toBe(1));
    const id = [...h.records.keys()][0]; if (!id) throw new Error("fixture 누락");
    expect((await h.service.remove("owner", id)).state).toBe("delete-pending");
    gate.resolve({ id: "provider-owned-voice", requiresVerification: false });
    expect((await creating).state).toBe("deleted"); expect(h.provider.remove).toHaveBeenCalledWith("provider-owned-voice");
  });
});

function conversionInput() { return { expectedOwnerId: "owner", audioBase64: sample().toString("base64"),
  consent: { ownOrAuthorizedSource: true, allowVoiceConversion: true, allowProviderProcessing: true } }; }

describe("등록·동의 음성의 실제 오디오 변환 경계", () => {
  it("실제 paid admission이 같은 키 재전송·다른 녹음의 키 재사용·운영 비활성 요청을 막는다", async () => {
    const h = harness(); const voice = await h.service.create("owner", "register-key", input());
    const gate = new CreatorIntelligencePaidAdmission(null); const key = `conversion-${crypto.randomUUID()}`;
    const admission: Pick<CreatorIntelligencePaidAdmission, "execute"> = { execute: (request) => gate.execute({ ...request, environment: { NODE_ENV: "test", CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED: "true" } }) };
    const service = new CustomVoiceService(h.repository, h.provider, admission);
    await service.convert("owner", voice.id, key, conversionInput());
    await expect(service.convert("owner", voice.id, key, conversionInput())).rejects.toMatchObject({ code: "creator_intelligence_duplicate_request" });
    const different = sample(); different.writeInt16LE(1234, 44);
    await expect(service.convert("owner", voice.id, key, { ...conversionInput(), audioBase64: different.toString("base64") })).rejects.toMatchObject({ code: "creator_intelligence_idempotency_conflict" });
    const disabled: Pick<CreatorIntelligencePaidAdmission, "execute"> = { execute: (request) => gate.execute({ ...request, environment: { NODE_ENV: "production", CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED: "false" } }) };
    await expect(new CustomVoiceService(h.repository, h.provider, disabled).convert("owner", voice.id, `conversion-${crypto.randomUUID()}`, conversionInput())).rejects.toMatchObject({ code: "creator_intelligence_paid_execution_disabled" });
    expect(h.provider.convert).toHaveBeenCalledTimes(1);
  });

  it("오디오 바이트를 공급자에 전달하고 검증한 24kHz WAV만 공개 음성 ID로 돌려준다", async () => {
    const h = harness(); const voice = await h.service.create("owner", "register-key", input()); const value = conversionInput();
    const admission = vi.spyOn(h.admission, "execute"); const output = await h.service.convert("owner", voice.id, "convert-key", value);
    expect(output).toMatchObject({ voice: voice.id, model: "eleven_multilingual_sts_v2", mimeType: "audio/wav", sampleRate: 24000, channels: 1, durationSec: 2 });
    const bytes = Buffer.from(output.audioBase64, "base64"); expect(bytes.toString("ascii", 0, 4)).toBe("RIFF"); expect(bytes.readUInt32LE(24)).toBe(24000);
    expect(h.provider.convert).toHaveBeenCalledWith("provider-owned-voice", Buffer.from(value.audioBase64, "base64"), undefined);
    expect(h.provider.synthesize).not.toHaveBeenCalled(); expect(output).not.toHaveProperty("providerVoiceId");
    const request = admission.mock.calls[0]?.[0]; expect(request).toMatchObject({ operation: "voice", idempotencyKey: "convert-key", request: { kind: "voice-conversion", voiceId: voice.id } });
    expect(JSON.stringify(request?.request)).not.toContain(value.audioBase64); expect(value.audioBase64).toBe(sample().toString("base64"));
  });
  it("다른 계정·동의 누락·손상 오디오는 변환 요청을 보내지 않는다", async () => {
    const h = harness(); const voice = await h.service.create("owner", "register-key", input()); const value = conversionInput();
    await expect(h.service.convert("other", voice.id, "convert-key", value)).rejects.toMatchObject({ status: 403 });
    await expect(h.service.convert("other", voice.id, "convert-key", { ...value, expectedOwnerId: "other" })).rejects.toMatchObject({ status: 404 });
    await expect(h.service.convert("owner", voice.id, "convert-key", { ...value, consent: { ...value.consent, allowVoiceConversion: false } })).rejects.toThrow();
    await expect(h.service.convert("owner", voice.id, "convert-key", { ...value, audioBase64: Buffer.alloc(100).toString("base64") })).rejects.toMatchObject({ status: 400 });
    expect(h.provider.convert).not.toHaveBeenCalled(); expect(h.provider.synthesize).not.toHaveBeenCalled();
  });
  it("변환 도중 또는 영수증 기록 중 철회된 음성 결과를 반환하지 않는다", async () => {
    const h = harness(); const voice = await h.service.create("owner", "register-key", input()); const pending = deferred<Uint8Array>();
    h.provider.convert.mockReturnValue(pending.promise);
    const request = h.service.convert("owner", voice.id, "convert-key", conversionInput());
    const rejected = expect(request).rejects.toMatchObject({ status: 403 });
    await vi.waitFor(() => expect(h.provider.convert).toHaveBeenCalledTimes(1)); await h.repository.revoke("owner", voice.id);
    pending.resolve(sample(24000, 2)); await rejected;
    const fresh = harness(); const second = await fresh.service.create("owner", "register-key", input());
    fresh.admission.execute = async (input) => { const output = await input.run(); await fresh.repository.revoke("owner", second.id); return output; };
    await expect(fresh.service.convert("owner", second.id, "convert-key", conversionInput())).rejects.toMatchObject({ status: 403 });
  });
  it("준비되지 않은 음성·공급자·잘못된 WAV 결과·취소를 합성 대체나 자동 재시도로 바꾸지 않는다", async () => {
    const h = harness(); const voice = await h.service.create("owner", "register-key", input());
    h.provider.configured.mockReturnValue(false);
    await expect(h.service.convert("owner", voice.id, "convert-key", conversionInput())).rejects.toMatchObject({ status: 503 }); expect(h.provider.convert).not.toHaveBeenCalled();
    h.provider.configured.mockReturnValue(true); h.provider.convert.mockResolvedValue(sample(8000, 2));
    await expect(h.service.convert("owner", voice.id, "convert-key", conversionInput())).rejects.toThrow("PCM"); expect(h.provider.convert).toHaveBeenCalledTimes(1);
    const controller = new AbortController(); controller.abort();
    await expect(h.service.convert("owner", voice.id, "convert-key", conversionInput(), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(h.provider.convert).toHaveBeenCalledTimes(1); expect(h.provider.synthesize).not.toHaveBeenCalled();
    await h.repository.revoke("owner", voice.id);
    await expect(h.service.convert("owner", voice.id, "convert-key", conversionInput())).rejects.toMatchObject({ status: 403 }); expect(h.provider.convert).toHaveBeenCalledTimes(1);
  });
});
