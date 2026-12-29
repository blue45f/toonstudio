import { BadGatewayException, BadRequestException, ConflictException, HttpException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { layeredStageGenerationResponseSchema, layeredStageStatusSchema } from "@toonstudio/contracts/layered-stage-pipeline";
import { Image, decode, encodePng } from "image-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioAiImageRequest } from "./studio-ai-image.dto";
import type { StudioAiImageGenerationResponse } from "./studio-ai-image.service";
import {
  hasRetryableLayeredStageSteps, LayeredStageJobConflict,
  type LayeredStageJob, type LayeredStageJobClaim, type LayeredStageJobRepository,
} from "./studio-layered-stage-job.repository";
import { StudioLayeredStageController } from "./studio-layered-stage.controller";
import { StudioLayeredStageLedgerService } from "./studio-layered-stage-ledger.service";

const imageBase64 = Buffer.from(encodePng(new Image(16, 16, { colorModel: "RGBA", data: new Uint8Array(16 * 16 * 4).fill(255) }))).toString("base64");
const imageResponse: StudioAiImageGenerationResponse = {
  image: { base64: imageBase64, contentType: "image/png", width: 16, height: 16 },
  provider: "cloudflare", model: "test-image-model", quota: { userDailyLimit: 20, userRemaining: 19 },
  aiDisclosure: { aiGenerated: true, generator: "test", compliance: "KR-AI-Basic-Act-Art31", embeddedPngText: false },
};
const region = {
  requestId: "region-request", projectId: "local-project", targetStages: ["lineart", "coloring", "background"],
  regionMask: { kind: "rect", x: 0, y: 0, width: 200, height: 300 },
  characterId: null, sceneInstruction: "창가에 선 인물", backgroundReferenceRef: null,
};
const character = { requestId: "character-request", characterName: "예시 인물", conversationBrief: "단발머리, 초록색 재킷", mode: "initial" };
const key = "layered-stage-test-request";

/** 서비스 단위 테스트의 포트 대역. SQL 경계는 실제 Postgres 통합 테스트가 별도로 검증한다. */
class TestJobs implements LayeredStageJobRepository {
  readonly rows = new Map<string, { job: LayeredStageJob; active: boolean }>();
  ready = vi.fn(async () => {});
  claim = vi.fn(async (input: Parameters<LayeredStageJobRepository["claim"]>[0]): Promise<LayeredStageJobClaim> => {
    const prior = this.rows.get(input.id);
    if (prior) {
      if (prior.job.requestHash !== input.requestHash) throw new LayeredStageJobConflict("key-reused");
      if (prior.active) return { kind: "busy", job: structuredClone(prior.job) };
      if (!hasRetryableLayeredStageSteps(prior.job.payload)) return { kind: "replay", job: structuredClone(prior.job) };
      prior.active = true;
      return { kind: "acquired", job: structuredClone(prior.job), token: "test-claim" };
    }
    const job: LayeredStageJob = { id: input.id, userId: input.userId, requestHash: input.requestHash, payload: structuredClone(input.payload) };
    this.rows.set(input.id, { job: structuredClone(job), active: true });
    return { kind: "acquired", job, token: "test-claim" };
  });
  renew = vi.fn(async (_job: Pick<LayeredStageJob, "id" | "userId">, _token: string) => {});
  checkpoint = vi.fn(async (job: LayeredStageJob) => { this.rows.set(job.id, { job: structuredClone(job), active: true }); });
  release = vi.fn(async (job: LayeredStageJob) => { this.rows.set(job.id, { job: structuredClone(job), active: false }); });
  get = vi.fn(async (userId: string, id: string) => {
    const row = this.rows.get(id);
    return row?.job.userId === userId ? structuredClone(row.job) : null;
  });
}

function setup() {
  const images = {
    status: vi.fn(() => ({
      configured: true, provider: "cloudflare" as const, model: "test-image-model", width: 1024, height: 1024,
      userDailyLimit: 20, requiresAuth: true,
      references: { configured: true, model: "test-reference-model", maxReferences: 4, maxEdge: 512 },
    })),
    generate: vi.fn<(userId: string, input: StudioAiImageRequest, key: string, signal?: AbortSignal) => Promise<StudioAiImageGenerationResponse>>(async () => structuredClone(imageResponse)),
  };
  const wallet = {
    getOverview: vi.fn(async () => ({ membership: { planId: "pro" }, wallet: { studioCredits: { available: 120, reserved: 7 } } })),
    reserveStudioCredits: vi.fn(), captureCreditReservation: vi.fn(), releaseCreditReservation: vi.fn(),
  };
  const jobs = new TestJobs();
  const service = new StudioLayeredStageLedgerService(images, wallet, jobs);
  return { service, images, wallet, jobs };
}

describe("Layered stage 실제 생성 오케스트레이션", () => {
  it("서버 계정·실제 잔액을 조회하고 상업 권한 미확인/무료 정산을 표시한다", async () => {
    const { service, wallet } = setup();
    const status = await service.status("owner");
    expect(layeredStageStatusSchema.safeParse(status).success).toBe(true);
    expect(status.account).toEqual({ planId: "pro", credits: { available: 120, reserved: 7 } });
    expect(status.commercialRights).toMatchObject({ status: "unknown", commercialUseAllowed: null, planAtGeneration: "pro" });
    expect(status.billing).toEqual({ mode: "free-pool", creditsPerImage: 0, externalPaidFallback: false });
    expect(wallet.getOverview).toHaveBeenCalledWith("owner");
  });

  it("세션이 없는 상태/생성 요청은 서비스 실행 전에 거절한다", () => {
    const { service, wallet } = setup();
    const controller = new StudioLayeredStageController(service);
    expect(() => controller.status(undefined)).toThrow(UnauthorizedException);
    expect(() => controller.job(" ", `ls_${"a".repeat(64)}`)).toThrow(UnauthorizedException);
    expect(wallet.getOverview).not.toHaveBeenCalled();
  });

  it("호출자가 보낸 플랜·정산 flag와 중복 단계는 거절한다", async () => {
    const { service, images, wallet } = setup();
    for (const extra of [{ planAtGeneration: "pro" }, { committedCredits: 0 }, { userId: "other" }, { targetStages: ["lineart", "lineart"] }]) {
      await expect(service.generateRegion("owner", { ...region, ...extra }, key)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(images.generate).not.toHaveBeenCalled();
    expect(wallet.getOverview).not.toHaveBeenCalled();
  });

  it("잘못된 멱등키·외부 참조 URL·빈 설명은 제공자 호출 전에 거절한다", async () => {
    const { service, images } = setup();
    await expect(service.generateRegion("owner", region, "short")).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.generateRegion("owner", { ...region, backgroundReferenceRef: "https://example.test/private.png" }, key)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.generateRegion("owner", { ...region, sceneInstruction: " " }, key)).rejects.toBeInstanceOf(BadRequestException);
    expect(images.generate).not.toHaveBeenCalled();
  });

  it("실제 이미지 결과 3장을 반환하고 무료 pool에는 예약·차감·환불을 호출하지 않는다", async () => {
    const { service, images, wallet } = setup();
    const result = await service.generateRegion("owner", region, key);
    expect(layeredStageGenerationResponseSchema.safeParse(result).success).toBe(true);
    expect(result.status).toBe("complete");
    expect(result.assets.map((asset) => asset.stage)).toEqual(["lineart", "coloring", "background"]);
    expect(result.assets.every((asset) => asset.base64 === imageBase64)).toBe(true);
    expect(result.settlement).toMatchObject({ deliveredSheets: 3, committedCredits: 0, reservedCredits: 0 });
    expect(images.generate).toHaveBeenCalledTimes(3);
    expect(new Set(images.generate.mock.calls.map((call) => call[2])).size).toBe(3);
    expect(wallet.reserveStudioCredits).not.toHaveBeenCalled();
    expect(wallet.captureCreditReservation).not.toHaveBeenCalled();
    expect(wallet.releaseCreditReservation).not.toHaveBeenCalled();
  });

  it("제공자 결과의 실제 이미지 서명과 크기를 검사한다", async () => {
    const { service, images } = setup();
    images.generate.mockResolvedValueOnce({ ...imageResponse, image: { ...imageResponse.image, width: 1024, height: 1024 } });
    const valid = await service.generateRegion("owner", { ...region, targetStages: ["lineart"] }, key);
    expect(valid.assets[0]).toMatchObject({ width: 16, height: 16 });
    images.generate.mockResolvedValueOnce({ ...imageResponse, image: { ...imageResponse.image, base64: "AQID" } });
    const invalid = await service.generateRegion("owner", { ...region, targetStages: ["lineart"] }, "invalid-image-reply-key");
    expect(invalid).toMatchObject({ status: "failed", assets: [], failures: [{ retryable: false }] });
  });

  it("완료한 요청은 재시작한 서비스에서도 같은 에셋으로 재사용한다", async () => {
    const { service, images, wallet, jobs } = setup();
    const first = await service.generateRegion("owner", region, key);
    const restarted = new StudioLayeredStageLedgerService(images, wallet, jobs);
    wallet.getOverview.mockResolvedValueOnce({ membership: { planId: "free" }, wallet: { studioCredits: { available: 0, reserved: 0 } } });
    const replay = await restarted.generateRegion("owner", region, key);
    expect(replay).toEqual(first);
    expect(images.generate).toHaveBeenCalledTimes(3);
    expect(replay.commercialRights.planAtGeneration).toBe("pro");
  });

  it("같은 키의 입력을 바꾸면 거절하며 다른 사용자와 결과를 공유하지 않는다", async () => {
    const { service, images } = setup();
    const first = await service.generateRegion("owner", region, key);
    await expect(service.generateRegion("owner", { ...region, sceneInstruction: "다른 장면" }, key)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.getJob("other", first.jobId)).rejects.toMatchObject({ status: 404 });
    const other = await service.generateRegion("other", region, key);
    expect(other.jobId).not.toBe(first.jobId);
    expect(images.generate).toHaveBeenCalledTimes(6);
  });

  it("부분 성공의 안전한 재시도에서 완료된 단계는 다시 생성하지 않는다", async () => {
    const { service, images } = setup();
    images.generate.mockResolvedValueOnce(structuredClone(imageResponse)).mockRejectedValueOnce(new HttpException({ code: "FREE_AI_IMAGE_POOL_EXHAUSTED" }, 429));
    const first = await service.generateRegion("owner", region, key);
    expect(first.status).toBe("partial");
    expect(first.assets).toHaveLength(1);
    expect(first.failures[0]?.retryable).toBe(true);
    const resumed = await service.generateRegion("owner", region, key);
    expect(resumed.status).toBe("complete");
    expect(resumed.assets[0]).toEqual(first.assets[0]);
    expect(images.generate).toHaveBeenCalledTimes(4);
  });

  it("모호한 제공자 실패는 같은 키로 재전송하지 않는다", async () => {
    const { service, images } = setup();
    const one = { ...region, targetStages: ["lineart"] };
    images.generate.mockRejectedValueOnce(new BadGatewayException("provider response lost"));
    const first = await service.generateRegion("owner", one, key);
    expect(first).toMatchObject({ status: "failed", failures: [{ retryable: false }] });
    expect(await service.generateRegion("owner", one, key)).toEqual(first);
    expect(images.generate).toHaveBeenCalledTimes(1);
  });

  it("동시에 같은 요청이 들어와도 진행 상태만 조회하고 제공자를 중복 호출하지 않는다", async () => {
    const { service, images } = setup();
    let finish: ((value: StudioAiImageGenerationResponse) => void) | undefined;
    images.generate.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const pending = service.generateRegion("owner", { ...region, targetStages: ["lineart"] }, key);
    await vi.waitFor(() => expect(images.generate).toHaveBeenCalledTimes(1));
    const duplicate = await service.generateRegion("owner", { ...region, targetStages: ["lineart"] }, key);
    expect(duplicate.status).toBe("processing");
    if (!finish) throw new Error("test provider did not start");
    finish(structuredClone(imageResponse));
    await pending;
    expect(images.generate).toHaveBeenCalledTimes(1);
  });

  it("원장·계정 조회 오류에서는 생성하지 않는다", async () => {
    const { service, images, jobs, wallet } = setup();
    jobs.ready.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(service.generateRegion("owner", region, key)).rejects.toBeInstanceOf(ServiceUnavailableException);
    wallet.getOverview.mockRejectedValueOnce(new Error("wallet unavailable"));
    await expect(service.status("owner")).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(images.generate).not.toHaveBeenCalled();
  });

  it("실행 전 checkpoint 오류에서는 제공자를 호출하지 않는다", async () => {
    const { service, images, jobs } = setup();
    jobs.checkpoint.mockRejectedValueOnce(new Error("write failed"));
    const result = await service.generateRegion("owner", region, key);
    expect(result).toMatchObject({ status: "failed", assets: [], failures: [{ code: "LAYERED_STAGE_LEDGER_UNAVAILABLE", retryable: true }], settlement: { deliveredSheets: 0 } });
    expect(images.generate).not.toHaveBeenCalled();
    expect((await service.generateRegion("owner", region, key)).status).toBe("complete");
  });

  it("생성 후 저장 오류에서도 받은 이미지를 보존하고 재시도 대신 로컬 저장을 안내한다", async () => {
    const { service, images, jobs } = setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const checkpoint = jobs.checkpoint.getMockImplementation();
    if (!checkpoint) throw new Error("test checkpoint expected");
    jobs.checkpoint.mockImplementationOnce(checkpoint).mockRejectedValueOnce(new Error("result write failed"));
    try {
      const result = await service.generateRegion("owner", { ...region, targetStages: ["lineart"] }, key);
      expect(result.status).toBe("partial");
      expect(result.assets).toHaveLength(1);
      expect(result.failures[0]).toMatchObject({ code: "LAYERED_STAGE_RESULT_NOT_STORED", retryable: false });
      expect(layeredStageGenerationResponseSchema.safeParse(result).success).toBe(true);
      expect(images.generate).toHaveBeenCalledTimes(1);
      const stored = await jobs.get("owner", result.jobId);
      expect(stored?.payload.steps[0]).toMatchObject({ state: "running" });
      expect(stored?.payload.steps[0]?.asset).toBeUndefined();
      expect(jobs.release).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });

  it("전송 전 취소는 비용 없이 같은 키로 이어서 생성할 수 있다", async () => {
    const { service, images } = setup();
    const controller = new AbortController(); controller.abort();
    const cancelled = await service.generateRegion("owner", { ...region, targetStages: ["lineart"] }, key, controller.signal);
    expect(cancelled.failures[0]).toMatchObject({ code: "REQUEST_CANCELLED_BEFORE_SEND", retryable: true });
    expect(images.generate).not.toHaveBeenCalled();
    expect((await service.generateRegion("owner", { ...region, targetStages: ["lineart"] }, key)).status).toBe("complete");
  });

  it("전송 전 checkpoint를 기다리는 동안 취소되면 제공자를 호출하지 않고 같은 키로 복구한다", async () => {
    const { service, images, jobs } = setup();
    const controller = new AbortController();
    const checkpoint = jobs.checkpoint.getMockImplementation();
    if (!checkpoint) throw new Error("test checkpoint expected");
    jobs.checkpoint.mockImplementationOnce(async (job) => {
      await checkpoint(job);
      controller.abort();
    });
    const one = { ...region, targetStages: ["lineart"] };
    const cancelled = await service.generateRegion("owner", one, key, controller.signal);
    expect(cancelled).toMatchObject({ status: "failed", assets: [], failures: [{ code: "REQUEST_CANCELLED_BEFORE_SEND", retryable: true }] });
    expect(images.generate).not.toHaveBeenCalled();
    expect((await jobs.get("owner", cancelled.jobId))?.payload.steps[0]).toMatchObject({ state: "failed", failure: { retryable: true } });
    expect((await service.generateRegion("owner", one, key)).status).toBe("complete");
    expect(images.generate).toHaveBeenCalledTimes(1);
  });

  it.each(["write-rejected", "ack-lost"] as const)("채색 전 checkpoint %s는 저장된 선화를 보존하고 보내지 않은 단계만 재시도한다", async (mode) => {
    const { service, images, jobs } = setup();
    const checkpoint = jobs.checkpoint.getMockImplementation();
    if (!checkpoint) throw new Error("test checkpoint expected");
    let writes = 0;
    jobs.checkpoint.mockImplementation(async (job) => {
      writes += 1;
      if (writes !== 3 || mode === "ack-lost") await checkpoint(job);
      if (writes === 3) throw new Error("color checkpoint unavailable");
    });
    const result = await service.generateRegion("owner", region, key);
    expect(result).toMatchObject({ status: "partial", assets: [{ stage: "lineart" }], failures: [{ stage: "coloring", code: "LAYERED_STAGE_LEDGER_UNAVAILABLE", retryable: true }] });
    const stored = await jobs.get("owner", result.jobId);
    expect(stored?.payload.steps[0]).toMatchObject({ state: "succeeded", asset: { stage: "lineart" } });
    expect(stored?.payload.steps[0]?.failure).toBeUndefined();
    expect(stored?.payload.steps[1]).toMatchObject({ state: "failed", failure: { retryable: true } });
    expect(images.generate).toHaveBeenCalledTimes(1);
    const resumed = await service.generateRegion("owner", region, key);
    expect(resumed.status).toBe("complete");
    expect(resumed.assets[0]).toEqual(result.assets[0]);
    expect(images.generate).toHaveBeenCalledTimes(3);
    expect(await service.generateRegion("owner", region, key)).toEqual(resumed);
    expect(images.generate).toHaveBeenCalledTimes(3);
  });

  it("복구 release의 ACK가 유실되어도 저장 상태를 읽어 확인한 뒤 재시도를 허용한다", async () => {
    const { service, images, jobs } = setup();
    const checkpoint = jobs.checkpoint.getMockImplementation();
    const release = jobs.release.getMockImplementation();
    if (!checkpoint || !release) throw new Error("test persistence expected");
    jobs.checkpoint.mockImplementationOnce(checkpoint).mockImplementationOnce(checkpoint).mockRejectedValueOnce(new Error("pre-send checkpoint failed"));
    jobs.release.mockImplementationOnce(async (job) => { await release(job); throw new Error("release acknowledgement lost"); });
    const result = await service.generateRegion("owner", region, key);
    expect(result.failures).toEqual([expect.objectContaining({ stage: "coloring", retryable: true })]);
    expect((await service.generateRegion("owner", region, key)).status).toBe("complete");
    expect(images.generate).toHaveBeenCalledTimes(3);
  });

  it("복구 저장까지 계속 실패하면 재시도를 허용하지 않되 이미 저장된 선화를 미저장으로 표시하지 않는다", async () => {
    const { service, images, jobs } = setup();
    const checkpoint = jobs.checkpoint.getMockImplementation();
    if (!checkpoint) throw new Error("test checkpoint expected");
    jobs.checkpoint.mockImplementationOnce(checkpoint).mockImplementationOnce(checkpoint).mockImplementationOnce(async (job) => {
      await checkpoint(job);
      throw new Error("checkpoint acknowledgement lost");
    });
    jobs.release.mockRejectedValueOnce(new Error("database still unavailable"));
    const result = await service.generateRegion("owner", region, key);
    expect(result).toMatchObject({ status: "partial", assets: [{ stage: "lineart" }], failures: [{ stage: "coloring", retryable: false }] });
    expect(result.failures).toHaveLength(1);
    expect(result.failures.some((failure) => failure.code === "LAYERED_STAGE_RESULT_NOT_STORED")).toBe(false);
    expect(images.generate).toHaveBeenCalledTimes(1);
  });

  it("사용자가 올린 참고 이미지 4장은 생성된 anchor 때문에 누락하지 않는다", async () => {
    const { service, images } = setup();
    const references = [1, 2, 3, 4].map((size) => ({
      contentType: "image/png" as const,
      base64: Buffer.from(encodePng(new Image(size, size, { colorModel: "RGBA", data: new Uint8Array(size * size * 4).fill(255) }))).toString("base64"),
    }));
    const result = await service.generateCharacterSheet("owner", { ...character, references }, key);
    expect(result.status).toBe("complete");
    expect(images.generate).toHaveBeenCalledTimes(6);
    for (const call of images.generate.mock.calls) expect(call[1].references).toEqual(references);
  });

  it("캐릭터 3구도 선화·채색 6장을 생성하고 생성된 정면을 후속 구도의 참조로 사용한다", async () => {
    const { service, images } = setup();
    const result = await service.generateCharacterSheet("owner", character, key);
    expect(layeredStageGenerationResponseSchema.safeParse(result).success).toBe(true);
    expect(result.status).toBe("complete");
    expect(result.assets.map((asset) => [asset.view, asset.modality])).toEqual([
      ["front", "lineart"], ["front", "color"], ["side", "lineart"], ["side", "color"], ["back", "lineart"], ["back", "color"],
    ]);
    expect(images.generate).toHaveBeenCalledTimes(6);
    const subsequent = images.generate.mock.calls[1]?.[1];
    expect(subsequent?.references).toHaveLength(1);
    const reference = subsequent?.references?.[0];
    if (!reference) throw new Error("missing generated reference");
    expect(decode(Buffer.from(reference.base64, "base64")).width).toBeLessThanOrEqual(512);
  });

  it("피드백은 선택한 구도의 두 결과만 생성하고 중복 구도를 거절한다", async () => {
    const { service, images } = setup();
    const result = await service.generateCharacterSheet("owner", { ...character, mode: "feedback", selectedFeedbackViews: ["side"], references: [{ contentType: "image/png", base64: imageBase64 }] }, key);
    expect(result.assets.map((asset) => asset.view)).toEqual(["side", "side"]);
    expect(images.generate).toHaveBeenCalledTimes(2);
    await expect(service.generateCharacterSheet("owner", { ...character, mode: "feedback", selectedFeedbackViews: ["side", "side"] }, "another-valid-request-key")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("캐릭터 참조 제공자가 미설정이면 가짜 시트를 만들지 않는다", async () => {
    const { service, images } = setup();
    images.status.mockReturnValue({ ...images.status(), references: { configured: false, model: "", maxReferences: 4, maxEdge: 512 } });
    const result = await service.generateCharacterSheet("owner", character, key);
    expect(result).toMatchObject({ status: "failed", assets: [], failures: [{ code: "LAYERED_STAGE_REFERENCE_UNAVAILABLE", retryable: true }] });
    expect(images.generate).not.toHaveBeenCalled();
  });

  it("스케치 초안과 영역 군중 요청은 각 전용 프롬프트로 전달되고 최대 4단계까지 허용한다", async () => {
    const { service, images } = setup();
    const sketchResult = await service.generateRegion("owner", { ...region, targetStages: ["sketch"] }, "layered-stage-sketch-key");
    expect(sketchResult.status).toBe("complete");
    expect(sketchResult.assets.map((asset) => asset.stage)).toEqual(["sketch"]);
    expect(images.generate.mock.calls[0]?.[1].prompt).toContain("rough Korean webtoon composition sketch draft");
    expect(images.generate.mock.calls[0]?.[1].prompt).toContain("blue pencil");

    const crowdResult = await service.generateRegion("owner", { ...region, targetStages: ["crowd"] }, "layered-stage-crowd-key");
    expect(crowdResult.status).toBe("complete");
    expect(crowdResult.assets.map((asset) => asset.stage)).toEqual(["crowd"]);
    expect(images.generate.mock.calls[1]?.[1].prompt).toContain("background crowd extras");
    expect(images.generate.mock.calls[1]?.[1].prompt).toContain("hero focal area");
    expect(images.generate.mock.calls[1]?.[1].prompt).toContain("speech balloon safe margins");

    const fourStages = await service.generateRegion(
      "owner",
      { ...region, targetStages: ["sketch", "lineart", "coloring", "background"] },
      "layered-stage-four-key",
    );
    expect(fourStages.assets.map((asset) => asset.stage)).toEqual(["sketch", "lineart", "coloring", "background"]);
    await expect(service.generateRegion(
      "owner",
      { ...region, targetStages: ["sketch", "lineart", "coloring", "background", "crowd"] },
      "layered-stage-five-key",
    )).rejects.toBeInstanceOf(BadRequestException);
  });
});


describe("Layered stage 실행권 갱신과 종료", () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("90초를 넘는 정상 DB·이미지 호출을 저장하고 같은 요청을 다시 생성하지 않는다", async () => {
    vi.useFakeTimers();
    const { service, images, jobs } = setup();
    let expires = Date.now() + 90_000;
    const checkpoint = jobs.checkpoint.getMockImplementation();
    if (!checkpoint) throw new Error("test checkpoint expected");
    jobs.checkpoint.mockImplementation(async (job) => {
      if (Date.now() >= expires) throw new LayeredStageJobConflict("lease-lost");
      await checkpoint(job);
      expires = Date.now() + 90_000;
    });
    jobs.renew.mockImplementation(async () => {
      if (Date.now() >= expires) throw new LayeredStageJobConflict("lease-lost");
      expires = Date.now() + 90_000;
    });
    images.generate.mockImplementationOnce(() => new Promise((resolve) => {
      setTimeout(() => resolve(structuredClone(imageResponse)), 125_000);
    }));
    const one = { ...region, targetStages: ["lineart"] };
    const pending = service.generateRegion("owner", one, key);
    await vi.advanceTimersByTimeAsync(125_000);
    const completed = await pending;
    expect(completed).toMatchObject({ status: "complete", assets: [{ base64: imageBase64 }] });
    expect(jobs.renew).toHaveBeenCalledTimes(4);
    expect(jobs.release).toHaveBeenCalledTimes(1);
    expect(await service.generateRegion("owner", one, key)).toEqual(completed);
    expect(images.generate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(jobs.renew).toHaveBeenCalledTimes(4);
  });

  it("느린 갱신을 겹치지 않고 진행 중 갱신이 끝나기 전에는 release하지 않는다", async () => {
    vi.useFakeTimers();
    const { service, images, jobs } = setup();
    let finishImage: ((value: StudioAiImageGenerationResponse) => void) | undefined;
    let finishRenewal: (() => void) | undefined;
    images.generate.mockImplementationOnce(() => new Promise((resolve) => { finishImage = resolve; }));
    jobs.renew.mockImplementationOnce(() => new Promise((resolve) => { finishRenewal = resolve; }));
    const pending = service.generateRegion("owner", { ...region, targetStages: ["lineart"] }, key);
    await vi.advanceTimersByTimeAsync(91_000);
    expect(jobs.renew).toHaveBeenCalledTimes(1);
    if (!finishImage || !finishRenewal) throw new Error("pending image and renewal expected");
    finishImage(structuredClone(imageResponse));
    await vi.advanceTimersByTimeAsync(0);
    expect(jobs.release).not.toHaveBeenCalled();
    finishRenewal();
    expect((await pending).status).toBe("complete");
    expect(jobs.release).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(jobs.renew).toHaveBeenCalledTimes(1);
  });

  it("갱신 실패는 외부 요청을 중단하고 다음 단계와 늦은 갱신을 보내지 않는다", async () => {
    vi.useFakeTimers();
    const { service, images, jobs } = setup();
    let providerSignal: AbortSignal | undefined;
    images.generate.mockImplementationOnce((_userId, _input, _key, signal) => new Promise((_resolve, reject) => {
      providerSignal = signal;
      signal?.addEventListener("abort", () => reject(new Error("provider aborted")), { once: true });
    }));
    jobs.renew.mockRejectedValueOnce(new LayeredStageJobConflict("lease-lost"));
    const pending = expect(service.generateRegion("owner", region, key)).rejects.toBeInstanceOf(ServiceUnavailableException);
    await vi.advanceTimersByTimeAsync(30_000);
    await pending;
    expect(providerSignal?.aborted).toBe(true);
    expect(images.generate).toHaveBeenCalledTimes(1);
    expect(jobs.checkpoint).toHaveBeenCalledTimes(1);
    expect(jobs.release).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(jobs.renew).toHaveBeenCalledTimes(1);
  });

  it("실행권 상실 뒤 도착한 실제 이미지는 로컬 보존으로 반환하고 서버 저장 성공으로 표시하지 않는다", async () => {
    vi.useFakeTimers();
    const { service, images, jobs } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    images.generate.mockImplementationOnce((_userId, _input, _key, signal) => new Promise((resolve) => {
      signal?.addEventListener("abort", () => resolve(structuredClone(imageResponse)), { once: true });
    }));
    jobs.renew.mockRejectedValueOnce(new Error("database unavailable"));
    const pending = service.generateRegion("owner", region, key);
    await vi.advanceTimersByTimeAsync(30_000);
    const result = await pending;
    expect(result).toMatchObject({
      status: "partial", assets: [{ base64: imageBase64 }],
      failures: [{ code: "LAYERED_STAGE_RESULT_NOT_STORED", retryable: false }],
    });
    expect(layeredStageGenerationResponseSchema.safeParse(result).success).toBe(true);
    expect(images.generate).toHaveBeenCalledTimes(1);
    expect(jobs.checkpoint).toHaveBeenCalledTimes(1);
    expect(jobs.release).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("클라이언트 취소는 즉시 제공자를 중단하고 진행 중 갱신 정리 뒤에만 release한다", async () => {
    vi.useFakeTimers();
    const { service, images, jobs } = setup();
    const controller = new AbortController();
    let providerSignal: AbortSignal | undefined;
    let finishRenewal: (() => void) | undefined;
    images.generate.mockImplementationOnce((_userId, _input, _key, signal) => new Promise((_resolve, reject) => {
      providerSignal = signal;
      signal?.addEventListener("abort", () => reject(new Error("provider aborted")), { once: true });
    }));
    jobs.renew.mockImplementationOnce(() => new Promise((resolve) => { finishRenewal = resolve; }));
    const pending = service.generateRegion("owner", region, key, controller.signal);
    await vi.advanceTimersByTimeAsync(30_000);
    controller.abort();
    expect(providerSignal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(jobs.renew).toHaveBeenCalledTimes(1);
    expect(jobs.release).not.toHaveBeenCalled();
    if (!finishRenewal) throw new Error("pending renewal expected");
    finishRenewal();
    const result = await pending;
    expect(result).toMatchObject({ status: "failed", failures: [{ retryable: false }] });
    expect(images.generate).toHaveBeenCalledTimes(1);
    expect(jobs.release).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(jobs.renew).toHaveBeenCalledTimes(1);
  });
});
