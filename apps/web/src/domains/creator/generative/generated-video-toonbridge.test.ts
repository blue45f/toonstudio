// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioProductionJob, StudioProductionJobInput } from "../toolchain/studio-production-jobs";
import { GENERATED_VIDEO_LIMITS } from "./generated-video-edit";
import { assertGeneratedVideoActive, type generatedVideoDelay } from "./generated-video-media";
import { inspectGeneratedVideoSourceAudio } from "./generated-video-source-audio";
import { transcodeGeneratedVideoToonBridge, type GeneratedVideoToonBridgeDependencies } from "./generated-video-toonbridge";

// 이 파일은 실행기 프로토콜 경계만 검증한다. 바이트는 MP4가 아니며 실제 AAC/FFmpeg 검증을 대신하지 않는다.
vi.mock("./generated-video-source-audio", () => ({ inspectGeneratedVideoSourceAudio: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));

type Client = NonNullable<GeneratedVideoToonBridgeDependencies["client"]>;
type Timing = ReturnType<typeof inspectGeneratedVideoSourceAudio>;
const PROJECT = "video-fixture-project";
const ZERO_HASH = `sha256:${"0".repeat(64)}`;
const TIMING: Timing = { codec: "pcm", sampleRate: 48000, channels: 2, durationSec: 1, timelineStartSec: 0, toleranceSec: .002 };
let inputTiming: Timing;
let outputTiming: Timing;

function deferred<Value>() {
  let resolve: (value: Value) => void = () => { throw new Error("아직 준비되지 않은 Promise"); };
  const promise = new Promise<Value>((accept) => { resolve = accept; });
  return { promise, resolve };
}
async function sha256(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
  return `sha256:${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
async function fixture() {
  const input = new Blob([new Uint8Array([0x49, 1, 2, 3, 4])], { type: "video/mp4" });
  const outputBlob = new Blob([new Uint8Array([0x4f, 5, 6, 7])], { type: "video/mp4" });
  const inputHash = await sha256(input); const outputHash = await sha256(outputBlob);
  const remoteId = `job_server_${crypto.randomUUID().replaceAll("-", "")}`;
  const output: StudioProductionJob["outputs"][number] = {
    id: "result", name: "output.mp4", mime: "video/mp4", bytes: outputBlob.size, sha256: outputHash,
    // 이 href를 fetch하지 않고 검증한 작업 ID와 출력 ID로만 내려받아야 한다.
    href: "https://must-not-follow.invalid/unrelated-output.mp4",
  };
  let requested: StudioProductionJob | undefined;
  function request(): StudioProductionJob { if (!requested) throw new Error("요청 fixture가 아직 없어요."); return requested; }
  function snapshot(status: StudioProductionJob["status"] = "completed", uploaded = true): StudioProductionJob {
    const current = request();
    return {
      ...current, id: remoteId, remoteId, status,
      progress: { value: status === "completed" ? 1 : .5, phase: "프로토콜 대역" },
      inputs: current.inputs.map((input) => ({ ...input, uploaded })),
      outputs: status === "completed" ? [output] : [],
      receipt: status === "completed" ? {
        toolId: "ffmpeg", toolVersion: "test-double-only", operationId: "encode-mp4", license: "LGPL-2.1-or-later", source: "https://ffmpeg.org/",
        commandDigest: ZERO_HASH, inputDigests: [inputHash], outputDigests: [outputHash],
        startedAt: "2026-12-09T00:00:00.000Z", finishedAt: "2026-12-09T00:00:01.000Z",
      } : null,
    };
  }
  const client = {
    tools: vi.fn<Client["tools"]>(async () => [{ toolId: "ffmpeg", state: "available", version: "test-double-only", executable: true, reason: "프로토콜 단위 테스트" }]),
    createJob: vi.fn<Client["createJob"]>(async (job) => { requested = job; return snapshot("preparing", false); }),
    uploadInput: vi.fn<Client["uploadInput"]>(async () => snapshot("preparing")),
    startJob: vi.fn<Client["startJob"]>(async () => snapshot("running")),
    getJob: vi.fn<Client["getJob"]>(async () => snapshot()),
    cancelJob: vi.fn<Client["cancelJob"]>(async () => snapshot("cancelled")),
    downloadOutput: vi.fn<Client["downloadOutput"]>(async () => outputBlob),
  };
  const decode = vi.fn<NonNullable<GeneratedVideoToonBridgeDependencies["decode"]>>(async () => 1);
  const delay = vi.fn<typeof generatedVideoDelay>(async (_milliseconds, signal) => { assertGeneratedVideoActive(signal); });
  const onProgress = vi.fn<(ratio: number) => void>();
  function run(signal = new AbortController().signal, extra: GeneratedVideoToonBridgeDependencies = {}) {
    return transcodeGeneratedVideoToonBridge(input, PROJECT, signal, onProgress, { client, decode, delay, now: () => 0, ...extra });
  }
  return { input, outputBlob, inputHash, outputHash, output, client, request, snapshot, decode, delay, onProgress, run, remoteId };
}

beforeEach(() => {
  inputTiming = { ...TIMING }; outputTiming = { ...TIMING, codec: "aac" };
  vi.mocked(inspectGeneratedVideoSourceAudio).mockReset().mockImplementation((bytes) => bytes[0] === 0x49 ? inputTiming : outputTiming);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("편집 영상 ToonBridge 계약과 실제 반환 경계", () => {
  it("한 입력 해시와 출력 해시를 검증한 뒤 제한된 출력 ID만 다운로드한다", async () => {
    const state = await fixture(); const controller = new AbortController(); const result = await state.run(controller.signal);
    expect(await result.arrayBuffer()).toEqual(await state.outputBlob.arrayBuffer()); expect(result.type).toBe("video/mp4");
    expect(state.client.createJob).toHaveBeenCalledOnce(); expect(state.client.startJob).toHaveBeenCalledOnce();
    const expectedInput: StudioProductionJobInput = { id: state.request().inputs[0]?.id ?? "", name: "edited-video-pcm.mp4", mime: "video/mp4", bytes: state.input.size, sha256: state.inputHash, uploaded: false };
    expect(state.request().id).not.toBe(state.remoteId); expect(expectedInput.id).toMatch(/^edited-[a-f0-9-]{36}$/u);
    expect(state.request()).toMatchObject({ projectId: PROJECT, profile: "open", toolId: "ffmpeg", operationId: "encode-mp4", inputs: [expectedInput] });
    const requestSignal = state.client.createJob.mock.calls[0]?.[1]; expect(requestSignal).toBeInstanceOf(AbortSignal); expect(requestSignal?.aborted).toBe(false);
    expect(state.client.uploadInput).toHaveBeenCalledWith(state.remoteId, expectedInput, state.input, requestSignal);
    expect(state.client.downloadOutput).toHaveBeenCalledWith(state.remoteId, "result", requestSignal, GENERATED_VIDEO_LIMITS.maxOutputBytes);
    expect(state.client.cancelJob).not.toHaveBeenCalled(); expect(state.onProgress).toHaveBeenLastCalledWith(1);
    expect(inspectGeneratedVideoSourceAudio).toHaveBeenCalledTimes(2);
  });

  it("잘못된 입력과 용량 초과는 실행기에 요청하기 전에 거부한다", async () => {
    const state = await fixture();
    const oversized = new Blob(["small synthetic boundary"], { type: "video/mp4" });
    Object.defineProperty(oversized, "size", { value: GENERATED_VIDEO_LIMITS.maxOutputBytes + 1 });
    for (const input of [new Blob([], { type: "video/mp4" }), new Blob(["x"], { type: "video/webm" }), oversized]) {
      await expect(transcodeGeneratedVideoToonBridge(input, PROJECT, new AbortController().signal, state.onProgress, { client: state.client })).rejects.toThrow();
    }
    expect(state.client.tools).not.toHaveBeenCalled(); expect(state.client.createJob).not.toHaveBeenCalled();
  });

  it("PCM 아닌 중간 오디오 또는 사용할 수 없는 FFmpeg는 실행하지 않는다", async () => {
    const state = await fixture(); inputTiming = { ...inputTiming, codec: "aac" };
    await expect(state.run()).rejects.toThrow(); expect(state.client.tools).not.toHaveBeenCalled();
    inputTiming = { ...TIMING }; state.client.tools.mockResolvedValue([{ toolId: "ffmpeg", state: "missing", version: null, executable: false, reason: "설치되지 않음" }]);
    await expect(state.run()).rejects.toThrow(); expect(state.client.createJob).not.toHaveBeenCalled();
  });

  it("다른 생성 요청의 응답에는 업로드·시작·취소를 보내지 않는다", async () => {
    const state = await fixture(); const create = state.client.createJob.getMockImplementation(); if (!create) throw new Error("create 대역이 필요해요.");
    state.client.createJob.mockImplementation(async (job, signal) => ({ ...await create(job, signal), id: "job_unrelated_result", remoteId: "job_mismatched_result" }));
    await expect(state.run()).rejects.toThrow(); expect(state.client.uploadInput).not.toHaveBeenCalled();
    expect(state.client.startJob).not.toHaveBeenCalled(); expect(state.client.cancelJob).not.toHaveBeenCalled();
  });

  it.each(["project", "tool", "operation", "profile", "input", "inputId"])("create 응답의 %s 계약 변화는 입력 업로드 전에 거부한다", async (field) => {
    const state = await fixture(); const create = state.client.createJob.getMockImplementation(); if (!create) throw new Error("create 대역이 필요해요.");
    state.client.createJob.mockImplementation(async (job, signal) => {
      const value = await create(job, signal);
      if (field === "project") return { ...value, projectId: "another-project" };
      if (field === "tool") return { ...value, toolId: "another-tool" };
      if (field === "operation") return { ...value, operationId: "another-operation" };
      if (field === "profile") return { ...value, profile: "research-nc" };
      if (field === "inputId") return { ...value, inputs: value.inputs.map((input) => ({ ...input, id: "edited-another-request" })) };
      return { ...value, inputs: value.inputs.map((input) => ({ ...input, sha256: ZERO_HASH })) };
    });
    await expect(state.run()).rejects.toThrow(); expect(state.client.uploadInput).not.toHaveBeenCalled(); expect(state.client.startJob).not.toHaveBeenCalled();
  });

  it.each(["hash", "uploaded"])("업로드 확인의 %s가 틀리면 시작하지 않는다", async (field) => {
    const state = await fixture();
    state.client.uploadInput.mockImplementation(async () => {
      const job = state.snapshot("preparing");
      return { ...job, inputs: job.inputs.map((input) => ({ ...input, uploaded: field !== "uploaded", sha256: field === "hash" ? ZERO_HASH : input.sha256 })) };
    });
    await expect(state.run()).rejects.toThrow(); expect(state.client.startJob).not.toHaveBeenCalled(); expect(state.client.cancelJob).toHaveBeenCalledOnce();
  });

  it("poll의 다른 작업 결과는 채택하지 않고 이미 확인한 작업만 취소한다", async () => {
    const state = await fixture();
    state.client.getJob.mockImplementation(async () => ({ ...state.snapshot(), id: "job_another_response", remoteId: "job_another_response" }));
    await expect(state.run()).rejects.toThrow(); expect(state.client.downloadOutput).not.toHaveBeenCalled();
    expect(state.client.cancelJob.mock.calls[0]?.[0]).toBe(state.remoteId);
  });

  it.each(["failed", "cancelled"] satisfies readonly StudioProductionJob["status"][])("종료 상태 %s는 성공 파일로 반환하지 않는다", async (status) => {
    const state = await fixture(); state.client.startJob.mockImplementation(async () => state.snapshot(status));
    await expect(state.run()).rejects.toThrow(); expect(state.client.getJob).not.toHaveBeenCalled(); expect(state.client.downloadOutput).not.toHaveBeenCalled();
  });

  it("poll 마감 시간이 지나면 내려받기 없이 작업을 취소한다", async () => {
    const state = await fixture(); let clockCalls = 0;
    await expect(state.run(new AbortController().signal, { now: () => clockCalls++ ? 300000 : 0 })).rejects.toThrow();
    expect(state.client.getJob).not.toHaveBeenCalled(); expect(state.client.downloadOutput).not.toHaveBeenCalled(); expect(state.client.cancelJob).toHaveBeenCalledOnce();
  });

  it("응답이 멈춘 GET도 전체 작업 timeout signal로 중단한다", async () => {
    const state = await fixture(); const started = deferred<void>(); const deadline = new AbortController(); const cleanup = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => milliseconds === 300000 ? deadline.signal : cleanup.signal);
    state.client.getJob.mockImplementation(async (_id, signal) => new Promise<StudioProductionJob>((_resolve, reject) => {
      const abort = () => reject(new DOMException("전체 작업 기한 만료", "AbortError"));
      if (signal?.aborted) { abort(); return; }
      signal?.addEventListener("abort", abort, { once: true }); started.resolve(undefined);
    }));
    const pending = state.run(); const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await started.promise; deadline.abort(); await rejected;
    expect(timeout).toHaveBeenCalledWith(300000); expect(timeout).toHaveBeenCalledWith(5000);
    expect(state.client.downloadOutput).not.toHaveBeenCalled(); expect(state.client.cancelJob).toHaveBeenCalledWith(state.remoteId, cleanup.signal);
  });

  it.each(["input", "output", "tool", "operation"])("영수증의 %s 정합성이 없으면 다운로드하지 않는다", async (field) => {
    const state = await fixture(); state.client.getJob.mockImplementation(async () => {
      const job = state.snapshot(); if (!job.receipt) throw new Error("영수증 fixture가 필요해요.");
      return { ...job, receipt: {
        ...job.receipt,
        inputDigests: field === "input" ? [ZERO_HASH] : job.receipt.inputDigests,
        outputDigests: field === "output" ? [ZERO_HASH] : job.receipt.outputDigests,
        toolId: field === "tool" ? "another-tool" : job.receipt.toolId,
        operationId: field === "operation" ? "another-operation" : job.receipt.operationId,
      } };
    });
    await expect(state.run()).rejects.toThrow(); expect(state.client.downloadOutput).not.toHaveBeenCalled();
  });

  it.each([0, 2])("MP4 결과가 %s개이면 임의의 첫 결과를 고르지 않는다", async (count) => {
    const state = await fixture(); state.client.getJob.mockImplementation(async () => ({ ...state.snapshot(), outputs: Array.from({ length: count }, (_, index) => ({ ...state.output, id: `result-${index}` })) }));
    await expect(state.run()).rejects.toThrow(); expect(state.client.downloadOutput).not.toHaveBeenCalled();
  });

  it.each(["size", "hash"])("실제 다운로드의 %s가 영수증과 다르면 해독하거나 반환하지 않는다", async (kind) => {
    const state = await fixture(); state.client.downloadOutput.mockResolvedValue(new Blob([kind === "size" ? new Uint8Array([0x4f, 5]) : new Uint8Array([0x4f, 5, 6, 8])], { type: "video/mp4" }));
    await expect(state.run()).rejects.toThrow(); expect(state.decode).not.toHaveBeenCalled(); expect(state.client.cancelJob).toHaveBeenCalledOnce();
  });

  it.each(["offset", "duration", "codec", "channels", "rate"])("AAC의 %s 변화는 원래 편집 시간·형식으로 승인하지 않는다", async (field) => {
    const state = await fixture();
    if (field === "offset") outputTiming = { ...outputTiming, timelineStartSec: .25 };
    if (field === "duration") outputTiming = { ...outputTiming, durationSec: 1.01 };
    if (field === "codec") outputTiming = { ...outputTiming, codec: "pcm" };
    if (field === "channels") outputTiming = { ...outputTiming, channels: 1 };
    if (field === "rate") outputTiming = { ...outputTiming, sampleRate: 44100 };
    await expect(state.run()).rejects.toThrow(); expect(state.decode).not.toHaveBeenCalled();
  });

  it("컨테이너 반올림 허용량은 parser가 보고한 시간 정밀도를 사용한다", async () => {
    const state = await fixture(); outputTiming = { ...outputTiming, durationSec: 1.001 };
    await expect(state.run()).resolves.toBeInstanceOf(Blob);
  });

  it.each([1 - 2 / 48000, 1 + 1026 / 48000 + .002, Number.NaN])("실제 해독 길이 %s는 끝 표본 누락·과한 padding·미정 값을 거부한다", async (duration) => {
    const state = await fixture(); state.decode.mockResolvedValue(duration);
    await expect(state.run()).rejects.toThrow(); expect(state.onProgress).not.toHaveBeenCalledWith(1);
  });

  it("실제 디코더가 노출한 한 AAC 패킷 이내 끝 padding은 구분해 허용한다", async () => {
    const state = await fixture(); state.decode.mockResolvedValue(1 + 128 / 48000);
    await expect(state.run()).resolves.toBeInstanceOf(Blob);
  });

  it("시작 전 취소는 원격 요청을 전혀 하지 않는다", async () => {
    const state = await fixture(); const controller = new AbortController(); controller.abort();
    await expect(state.run(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(state.client.tools).not.toHaveBeenCalled(); expect(state.client.createJob).not.toHaveBeenCalled();
  });

  it("취소 뒤 늦은 create 응답은 업로드하지 않고 확인된 작업만 새 signal로 취소한다", async () => {
    const state = await fixture(); const started = deferred<void>(); const release = deferred<void>(); const controller = new AbortController();
    const create = state.client.createJob.getMockImplementation(); if (!create) throw new Error("create 대역이 필요해요.");
    state.client.createJob.mockImplementation(async (job, signal) => { const value = await create(job, signal); started.resolve(undefined); await release.promise; return value; });
    const pending = state.run(controller.signal); const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await started.promise; controller.abort(); release.resolve(undefined); await rejected;
    expect(state.client.uploadInput).not.toHaveBeenCalled(); expect(state.client.startJob).not.toHaveBeenCalled();
    expect(state.client.cancelJob).toHaveBeenCalledOnce(); const cancellationSignal = state.client.cancelJob.mock.calls[0]?.[1];
    expect(cancellationSignal).toBeInstanceOf(AbortSignal); expect(cancellationSignal).not.toBe(controller.signal); expect(cancellationSignal?.aborted).toBe(false);
  });

  it("poll 대기 중 취소하면 다음 GET이나 다운로드를 보내지 않는다", async () => {
    const state = await fixture(); const controller = new AbortController();
    state.delay.mockImplementation(async (_milliseconds, signal) => { controller.abort(); assertGeneratedVideoActive(signal); });
    await expect(state.run(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(state.client.getJob).not.toHaveBeenCalled(); expect(state.client.downloadOutput).not.toHaveBeenCalled();
  });

  it.each(["download", "decode"])("취소 후 늦은 %s 완료는 성공 Blob으로 반환하지 않는다", async (stage) => {
    const state = await fixture(); const started = deferred<void>(); const release = deferred<void>(); const controller = new AbortController();
    if (stage === "download") state.client.downloadOutput.mockImplementation(async () => { started.resolve(undefined); await release.promise; return state.outputBlob; });
    else state.decode.mockImplementation(async () => { started.resolve(undefined); await release.promise; return 1; });
    const pending = state.run(controller.signal); const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await started.promise; controller.abort(); release.resolve(undefined); await rejected;
    expect(state.onProgress).not.toHaveBeenCalledWith(1); expect(state.client.cancelJob).toHaveBeenCalledOnce();
    if (stage === "download") expect(state.decode).not.toHaveBeenCalled();
  });

  it("cleanup 취소 요청 실패가 원래 출력 검증 오류를 덮어쓰지 않는다", async () => {
    const state = await fixture(); state.client.downloadOutput.mockResolvedValue(new Blob([new Uint8Array([0x4f, 5, 6, 8])], { type: "video/mp4" }));
    state.client.cancelJob.mockRejectedValue(new Error("cleanup 연결 실패"));
    await expect(state.run()).rejects.toThrow(/해시/); expect(state.client.cancelJob).toHaveBeenCalledOnce();
  });

  it("모호한 create 전송 실패를 재제출하거나 start로 진행하지 않는다", async () => {
    const state = await fixture(); state.client.createJob.mockRejectedValue(new TypeError("전송 뒤 연결 유실"));
    await expect(state.run()).rejects.toThrow(/연결 유실/); expect(state.client.createJob).toHaveBeenCalledOnce();
    expect(state.client.uploadInput).not.toHaveBeenCalled(); expect(state.client.startJob).not.toHaveBeenCalled();
  });
});
