// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { mixGeneratedVideoAudio } from "../generative/generated-video-audio";
import { NEURAL_LIP_SYNC_MODEL, prepareNeuralLipSyncInput } from "./neural-lip-sync-input";
import { cancelNeuralLipSync, downloadNeuralLipSync, neuralLipSyncQueueUrl, pollNeuralLipSync, submitNeuralLipSync } from "./neural-lip-sync-provider";
import { createNeuralLipSyncRepository } from "./neural-lip-sync-repository";
import { neuralTestInput, neuralTestVideo, prepareNeuralTestInput } from "./neural-lip-sync-test-fixtures";

afterEach(() => vi.restoreAllMocks());
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const signal = () => new AbortController().signal;

describe("AI 립싱크 입력의 실제 원본·PCM 경계", () => {
  it("원본을 그대로 보관하며 48kHz 스테레오 WAV·내용 해시를 만든다", async () => {
    const input = neuralTestInput(); const prepared = await prepareNeuralTestInput(input);
    expect(prepared.originalAudio).toBe(input.audio.blob);
    expect(prepared.imageDataUrl).toBe(input.image.dataUrl);
    expect(prepared.durationSec).toBe(0.1); expect(prepared.submittedAudio.type).toBe("audio/wav");
    const bytes = new Uint8Array(await prepared.submittedAudio.arrayBuffer()); const view = new DataView(bytes.buffer);
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe("RIFF"); expect(view.getUint32(24, true)).toBe(48000); expect(view.getUint16(22, true)).toBe(2);
    expect(bytes.length).toBe(44 + 4800 * 4); expect(bytes.slice(44).some((value) => value > 0)).toBe(true);
    expect(prepared.submittedAudioHash).toBe("sha256:" + sha256HexPortable(bytes));
    const alternate = await prepareNeuralTestInput({ ...input, prompt: "다른 동작" }); expect(alternate.fingerprint).not.toBe(prepared.fingerprint);
  });
  it("과금 미동의·20초 초과·실제 크기 불일치는 공급자 입력을 만들지 않는다", async () => {
    const input = neuralTestInput();
    const readAudio = vi.fn(async () => input.audio); const decodeImage = vi.fn(async () => ({ width: 2, height: 1 }));
    const deps = { readAudio, decodeImage, mixAudio: mixGeneratedVideoAudio };
    await expect(prepareNeuralLipSyncInput({ ...input, costConfirmed: false }, undefined, deps)).rejects.toThrow("확인");
    await expect(prepareNeuralLipSyncInput({ ...input, audio: { ...input.audio, durationSec: 21 } }, undefined, deps)).rejects.toThrow("20초");
    expect(decodeImage).not.toHaveBeenCalled();
    await expect(prepareNeuralLipSyncInput(input, undefined, deps)).rejects.toThrow("크기"); expect(readAudio).not.toHaveBeenCalled();
  });
  it("원본을 다시 해독해 기록과 다른 음성 길이·취소를 거부한다", async () => {
    const input = neuralTestInput(); const mixAudio = vi.fn(mixGeneratedVideoAudio);
    await expect(prepareNeuralLipSyncInput(input, undefined, { decodeImage: async () => ({ width: 1, height: 1 }), readAudio: async () => ({ ...input.audio, durationSec: 1 }), mixAudio })).rejects.toThrow("길이");
    expect(mixAudio).not.toHaveBeenCalled();
    const controller = new AbortController(); controller.abort();
    await expect(prepareNeuralLipSyncInput(input, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("Kling Avatar 공식 image_url·audio_url 계약", () => {
  it("고정 모델에 이미지와 실제 WAV를 한 번 POST하고 임의 큐 주소는 거절한다", async () => {
    const prepared = await prepareNeuralTestInput(); const request = vi.fn<typeof fetch>().mockResolvedValue(response({ request_id: "request-one" }));
    expect(await submitNeuralLipSync(prepared, "not-a-real-key", { fetch: request, signal: signal() })).toBe("request-one");
    const [url, init] = request.mock.calls[0] ?? []; expect(url).toBe("https://queue.fal.run/" + NEURAL_LIP_SYNC_MODEL);
    expect(init?.method).toBe("POST"); expect(init?.credentials).toBe("omit"); expect(init?.redirect).toBe("error");
    if (typeof init?.body !== "string") throw new Error("실제 JSON body가 필요해요.");
    expect(JSON.parse(init.body)).toEqual({ image_url: prepared.imageDataUrl, audio_url: prepared.audioDataUrl, prompt: prepared.prompt, enable_safety_checker: true });
    request.mockResolvedValueOnce(response({ request_id: "request-one", status_url: "https://attacker.example/status" }));
    await expect(submitNeuralLipSync(prepared, "not-a-real-key", { fetch: request, signal: signal() })).rejects.toThrow("주소");
  });
  it("다른 요청 응답·경로 주입을 거부하고 취소 ACK·확정 실패를 구별한다", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(response({ request_id: "someone-else", status: "COMPLETED" }));
    await expect(pollNeuralLipSync("request-one", "not-a-real-key", { fetch: request, signal: signal() })).rejects.toThrow("다른 작업");
    expect(() => neuralLipSyncQueueUrl("../keys", "status")).toThrow();
    request.mockResolvedValueOnce(response({ request_id: "request-one", status: "COMPLETED", error_type: "client_cancelled" }));
    expect(await pollNeuralLipSync("request-one", "not-a-real-key", { fetch: request, signal: signal() })).toBe("cancelled");
    request.mockResolvedValueOnce(response({ request_id: "request-one", status: "COMPLETED", error: "failed" }));
    expect(await pollNeuralLipSync("request-one", "not-a-real-key", { fetch: request, signal: signal() })).toBe("failed");
    request.mockResolvedValueOnce(response({ status: "CANCELLATION_REQUESTED" }, 202));
    expect(await cancelNeuralLipSync("request-one", "not-a-real-key", { fetch: request, signal: signal() })).toBe("cancel-requested");
    request.mockResolvedValueOnce(response({ status: "OK" }));
    expect(await cancelNeuralLipSync("request-one", "not-a-real-key", { fetch: request, signal: signal() })).toBe("cancelled");
  });
  it("서명 산출물에는 인증을 보내지 않고 실제 컨테이너·크기를 확인한다", async () => {
    const video = neuralTestVideo();
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ video: { url: "https://v3.fal.media/files/video.webm", content_type: "application/octet-stream", file_size: video.size } })).mockResolvedValueOnce(new Response(await video.arrayBuffer()));
    const blob = await downloadNeuralLipSync("request-one", "not-a-real-key", { fetch: request, signal: signal() });
    expect(blob.type).toBe("video/webm"); expect(blob.size).toBe(video.size);
    expect(request.mock.calls[1]?.[1]?.headers).toBeUndefined(); expect(request.mock.calls[1]?.[1]?.credentials).toBe("omit"); expect(request.mock.calls[1]?.[1]?.redirect).toBe("error");
    request.mockResolvedValueOnce(response({ video: { url: "https://fal.media.attacker.example/video.mp4" } }));
    await expect(downloadNeuralLipSync("request-one", "not-a-real-key", { fetch: request, signal: signal() })).rejects.toThrow(); expect(request).toHaveBeenCalledTimes(3);
  });
  it("큰 응답과 잘린 원본을 완료 파일로 반환하지 않는다", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("{}", { headers: { "Content-Length": String(300 * 1024) } }));
    await expect(pollNeuralLipSync("request-one", "not-a-real-key", { fetch: request, signal: signal() })).rejects.toThrow("용량");
    request.mockResolvedValueOnce(response({ video: { url: "https://fal.media/video.webm", file_size: 500 } })).mockResolvedValueOnce(new Response(await neuralTestVideo().arrayBuffer()));
    await expect(downloadNeuralLipSync("request-one", "not-a-real-key", { fetch: request, signal: signal() })).rejects.toThrow("끝까지");
  });
});

describe("립싱크 원본의 SQLite·CAS 보관", () => {
  function repository() {
    const values = new Map<string, string>();
    const kv = { get: async (key: string) => values.get(key) ?? null, set: vi.fn(async (key: string, value: string) => { values.set(key, value); }), delete: async (key: string) => { values.delete(key); } };
    const cas = createStudioOpfsAssetStore({ fs: createStudioOpfsMemoryFileSystem() });
    return { values, kv, cas, repo: createNeuralLipSyncRepository({ acquireMetadata: async () => kv, acquireAssets: async () => cas }) };
  }
  it("세 입력 원본을 읽기 검증하고 다른 범위·immutable 입력 변경·중복 작업을 거부한다", async () => {
    const h = repository(); const prepared = await prepareNeuralTestInput(); const job = await h.repo.prepare("owner:project", prepared);
    expect(job.state).toBe("prepared"); expect((await h.cas.list()).length).toBe(3);
    for (const ref of Object.values(job.inputs)) expect((await h.cas.get(ref.hash, { verify: true }))?.length).toBe(ref.bytes);
    expect(await h.repo.list("other-owner:project")).toEqual([]);
    await expect(h.repo.prepare("owner:project", prepared)).rejects.toThrow("미확정");
    await expect(h.repo.upsert({ ...job, prompt: "입력 변조" })).rejects.toThrow("원래 접수 정보");
    expect([...h.values.values()].join("")).not.toContain("Authorization");
  });
  it("지속 저장 실패는 준비 완료로 반환하지 않고 해시 불일치도 거부한다", async () => {
    const h = repository(); h.kv.set.mockRejectedValueOnce(new Error("disk full")); const prepared = await prepareNeuralTestInput();
    await expect(h.repo.prepare("owner:project", prepared)).rejects.toThrow("disk full"); expect(await h.repo.list("owner:project")).toEqual([]);
    await expect(h.repo.prepare("owner:project", { ...prepared, imageHash: "sha256:" + "0".repeat(64) })).rejects.toThrow("검증");
  });
  it("완료는 검증 원본 저장 뒤에만 공개하고 취소 intent와 terminal 상태를 되돌리지 않는다", async () => {
    const h = repository(); const job = await h.repo.prepare("owner:project", await prepareNeuralTestInput());
    const queued = await h.repo.upsert({ ...job, providerRequestId: "request-one", state: "queued" });
    await expect(h.repo.upsert({ ...queued, state: "completed", artifact: { hash: "sha256:" + "0".repeat(64), bytes: 8, mime: "video/webm" } })).rejects.toThrow("파일 저장·검증");
    expect((await h.repo.list(job.scope))[0]?.state).toBe("queued");
    const cancel = await h.repo.upsert({ ...queued, state: "cancel-requested", cancelIntent: true });
    expect((await h.repo.upsert({ ...queued, state: "running" })).state).toBe("cancel-requested");
    expect((await h.repo.list(job.scope))[0]?.cancelIntent).toBe(true);
    const completed = await h.repo.complete(cancel, neuralTestVideo()); expect(completed.state).toBe("completed");
    const original = await h.repo.original(job.scope, job.id); expect(original.blob.size).toBe(neuralTestVideo().size);
    expect((await h.repo.upsert({ ...queued, state: "cancelled" })).state).toBe("completed");
    await h.repo.remove(job.scope, job.id); expect(await h.repo.list(job.scope)).toEqual([]);
    expect(await h.cas.ownerRefs("studio-neural-lip-sync:" + job.scope + ":" + job.id)).toEqual([]);
  });
});
