import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import {
  BadGatewayException, BadRequestException, ConflictException, HttpException,
  Inject, Injectable, NotFoundException, ServiceUnavailableException,
} from "@nestjs/common";
import {
  CHARACTER_TURNAROUND_VIEWS, layeredStageCharacterSheetRequestSchema, layeredStageGeneratedAssetSchema,
  regionGenerationRequestSchema, resolveEffectiveGenerationQuality,
  type LayeredStageCharacterSheetRequest, type LayeredStageCommercialRights,
  type LayeredStageGeneratedAsset, type LayeredStageGenerationFailure,
  type LayeredStageGenerationResponse, type LayeredStageGenerationTarget,
  type LayeredStageImageReference, type LayeredStageStatus, type RegionGenerationRequest,
} from "@toonstudio/contracts/layered-stage-pipeline";
import { decode, encodePng, Image } from "image-js";
import { decode as decodeJpegPixels } from "jpeg-js";

import { PNG_SIGNATURE, guardPng } from "../../platform/images/guard-png";
import { inspectStudioRemoteReferenceImage } from "../creator/studio-remote-reference-image-format";
import { MembershipWalletService } from "../membership-wallet/membership-wallet.service";
import { parseStudioAiIdempotencyKey } from "./studio-ai-idempotency";
import { maintainLayeredStageClaim } from "./studio-layered-stage-claim";
import { StudioAiImageNotSentError } from "./studio-ai-image-not-sent-error";
import { StudioAiImageSchema, type StudioAiImageRequest } from "./studio-ai-image.dto";
import { StudioAiImageService, type StudioAiImageGenerationResponse } from "./studio-ai-image.service";
import {
  LayeredStageJobConflict, STUDIO_LAYERED_STAGE_JOBS,
  type LayeredStageJob, type LayeredStageJobPayload, type LayeredStageJobRepository,
  type LayeredStageJobStep,
} from "./studio-layered-stage-job.repository";

interface LayeredStageWallet {
  getOverview(userId: string): Promise<{
    membership: { planId: string };
    wallet: { studioCredits: { available: number; reserved: number } };
  }>;
}
interface LayeredStageImageGenerator {
  status(): ReturnType<StudioAiImageService["status"]>;
  generate(userId: string, input: StudioAiImageRequest, key: string, signal?: AbortSignal): Promise<StudioAiImageGenerationResponse>;
}

const REGION_STAGE_INSTRUCTIONS: Readonly<Record<LayeredStageGenerationTarget, string>> = {
  sketch: "Draw a rough Korean webtoon composition sketch draft in light blue pencil lines on a clean white background. Focus on rough staging, gesture, camera framing, and silhouette blocking without final ink or color fills.",
  lineart: "Draw only clean black line art on a white background, without colors.",
  coloring: "Draw the completed colored illustration with clear character colors.",
  background: "Draw only the scene background without characters.",
  crowd: "Draw subtle Korean webtoon background crowd extras matching the scene perspective and muted background contrast. Keep the hero focal area and speech balloon safe margins open and unobstructed.",
};

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function unknownRights(planId: string): LayeredStageCommercialRights {
  return {
    status: "unknown", planAtGeneration: planId, commercialUseAllowed: null,
    retroactiveUpgradeAllowed: false,
    rightsNoticeKo: "현재 이미지 제공자의 상업 이용 조건을 확인하지 못했어요. 구독 등급이나 생성 성공만으로 상업 이용 허용을 확정하지 않아요.",
  };
}

function failureFor(step: LayeredStageJobStep, code: string, message: string, retryable: boolean): LayeredStageGenerationFailure {
  return {
    stage: step.stage, ...(step.view ? { view: step.view } : {}),
    ...(step.modality ? { modality: step.modality } : {}), code, message, retryable,
  };
}

/** 원래 서비스가 추론 전 거절임을 증명한 오류만 같은 키로 재시도한다. 5xx/연결 단절은 보수적으로 닫는다. */
function classifyFailure(step: LayeredStageJobStep, error: unknown): { state: "failed" | "ambiguous"; failure: LayeredStageGenerationFailure } {
  const status = error instanceof HttpException ? error.getStatus() : 500;
  const body = error instanceof HttpException ? error.getResponse() : null;
  const code = body && typeof body === "object" && "code" in body && typeof body.code === "string" ? body.code : "GENERATION_FAILED";
  const safeRetry = error instanceof StudioAiImageNotSentError || status === 429 || [
    "FREE_AI_IMAGE_UNAVAILABLE", "LAYERED_STAGE_REFERENCE_UNAVAILABLE",
    "FREE_AI_ADMISSION_UNAVAILABLE", "FREE_AI_USAGE_LEDGER_UNAVAILABLE",
  ].includes(code);
  const invalidInput = [400, 401, 403, 413, 422].includes(status);
  return {
    state: safeRetry || invalidInput ? "failed" : "ambiguous",
    failure: failureFor(step, code, safeRetry
      ? "이미지 요청을 실행할 수 없었어요. 잠시 뒤 같은 요청으로 이어서 시도할 수 있어요."
      : invalidInput
        ? "이미지 제공자가 이 입력을 처리할 수 없어요. 설명이나 참고 이미지를 확인해 주세요."
        : "제공자의 처리 결과를 확인할 수 없어 이 단계를 자동으로 다시 생성하지 않았어요.", safeRetry),
  };
}

export function layeredStagePublicJob(job: LayeredStageJob, processing = false): LayeredStageGenerationResponse {
  const assets = job.payload.steps.flatMap((step) => step.asset ? [step.asset] : []);
  const failures = job.payload.steps.flatMap((step) => step.failure ? [step.failure] : []);
  const complete = job.payload.steps.every((step) => step.state === "succeeded") && failures.length === 0;
  const running = processing || job.payload.steps.some((step) => step.state === "running");
  return {
    jobId: job.id, requestId: job.payload.requestId,
    status: complete ? "complete" : running ? "processing" : assets.length ? "partial" : "failed",
    assets, failures, commercialRights: job.payload.commercialRights,
    settlement: {
      billingMode: "free-pool", quotedCredits: 0, reservedCredits: 0,
      committedCredits: 0, releasedCredits: 0, deliveredSheets: assets.length,
    },
    quality: job.payload.quality,
  };
}

/** 무료 이미지 경로의 실제 원장·세션·지갑을 재사용한다. 임의의 메모리 계정/예약/정산은 만들지 않는다. */
@Injectable()
export class StudioLayeredStageLedgerService {
  constructor(
    @Inject(StudioAiImageService) private readonly images: LayeredStageImageGenerator,
    @Inject(MembershipWalletService) private readonly wallet: LayeredStageWallet,
    @Inject(STUDIO_LAYERED_STAGE_JOBS) private readonly jobs: LayeredStageJobRepository,
  ) {}

  private async account(userId: string) {
    try {
      const [overview] = await Promise.all([this.wallet.getOverview(userId), this.jobs.ready()]);
      return {
        planId: overview.membership.planId,
        credits: {
          available: overview.wallet.studioCredits.available,
          reserved: overview.wallet.studioCredits.reserved,
        },
      };
    } catch {
      throw new ServiceUnavailableException({ code: "LAYERED_STAGE_LEDGER_UNAVAILABLE", message: "사용량·작업 원장을 확인할 수 없어 생성 요청을 보내지 않았어요." });
    }
  }

  async status(userId: string): Promise<LayeredStageStatus> {
    const account = await this.account(userId);
    const image = this.images.status();
    return {
      configured: image.configured, provider: image.provider, model: image.model,
      width: image.width, height: image.height, userDailyLimit: image.userDailyLimit,
      references: image.references, account, commercialRights: unknownRights(account.planId),
      billing: { mode: "free-pool", creditsPerImage: 0, externalPaidFallback: false },
      quality: { applied: "provider-default", selectable: false },
    };
  }

  async getJob(userId: string, id: string): Promise<LayeredStageGenerationResponse> {
    if (!/^ls_[0-9a-f]{64}$/u.test(id)) throw new BadRequestException("작업 식별자를 확인해 주세요.");
    let job: LayeredStageJob | null;
    try { job = await this.jobs.get(userId, id); }
    catch { throw new ServiceUnavailableException({ code: "LAYERED_STAGE_LEDGER_UNAVAILABLE", message: "저장된 작업 결과를 확인할 수 없어요." }); }
    if (!job) throw new NotFoundException("내 생성 작업을 찾을 수 없어요.");
    return layeredStagePublicJob(job);
  }

  async generateRegion(userId: string, raw: unknown, key: string | undefined, signal?: AbortSignal): Promise<LayeredStageGenerationResponse> {
    const parsed = regionGenerationRequestSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? "영역 생성 입력을 확인해 주세요.");
    const input = parsed.data;
    const references = this.regionReferences(input);
    const steps: LayeredStageJobStep[] = input.targetStages.map((stage) => ({ id: stage, stage, state: "pending" }));
    return this.generate(userId, key, input, {
      requestId: input.requestId, operation: "region", steps,
      quality: { requested: resolveEffectiveGenerationQuality(input), applied: "provider-default", selectable: false },
    }, (step) => this.regionImageRequest(input, step, references), signal);
  }

  async generateCharacterSheet(userId: string, raw: unknown, key: string | undefined, signal?: AbortSignal): Promise<LayeredStageGenerationResponse> {
    const parsed = layeredStageCharacterSheetRequestSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? "캐릭터 시트 입력을 확인해 주세요.");
    const input = parsed.data;
    const views = input.mode === "initial" ? CHARACTER_TURNAROUND_VIEWS : input.selectedFeedbackViews ?? CHARACTER_TURNAROUND_VIEWS;
    const steps: LayeredStageJobStep[] = views.flatMap((view) => ["lineart", "color"].map((modality) => ({
      id: `${view}_${modality}`, view, modality: modality as "lineart" | "color",
      stage: modality === "lineart" ? "lineart" as const : "coloring" as const, state: "pending" as const,
    })));
    return this.generate(userId, key, input, {
      requestId: input.requestId, operation: "character-sheet", steps,
      quality: { requested: "high", applied: "provider-default", selectable: false },
    }, (step, job) => this.characterImageRequest(input, step, job), signal);
  }

  private regionReferences(input: RegionGenerationRequest): LayeredStageImageReference[] {
    const references = [...(input.references ?? [])];
    if (input.backgroundReferenceRef) {
      const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/u.exec(input.backgroundReferenceRef);
      if (!match) throw new BadRequestException("배경 참고는 축소 PNG/JPEG 이미지로 보내 주세요. 외부 URL은 조회하지 않아요.");
      references.push({ contentType: match[1] as "image/png" | "image/jpeg", base64: match[2]! });
    }
    if (references.length > 4) throw new BadRequestException("참고 이미지는 배경을 포함해 최대 4장까지 보낼 수 있어요.");
    return references;
  }

  private regionImageRequest(input: RegionGenerationRequest, step: LayeredStageJobStep, references: LayeredStageImageReference[]): StudioAiImageRequest {
    const instruction = REGION_STAGE_INSTRUCTIONS[step.stage];
    return this.imageRequest(`${instruction}\nCreate a single webtoon region for compositing. Do not add text or labels.\nScene: ${input.sceneInstruction}`, references);
  }

  private characterImageRequest(input: LayeredStageCharacterSheetRequest, step: LayeredStageJobStep, job: LayeredStageJob): StudioAiImageRequest {
    if (!this.images.status().references.configured) {
      throw new ServiceUnavailableException({ code: "LAYERED_STAGE_REFERENCE_UNAVAILABLE", message: "캐릭터 정체성 참조를 지원하는 이미지 제공자가 아직 준비되지 않았어요." });
    }
    const supplied = [...(input.references ?? [])];
    const compatible = job.payload.steps.filter((item) => item.asset && item.asset.contentType !== "image/webp");
    const anchor = compatible.find((item) => item.view === "front" && item.modality === "color")?.asset
      ?? compatible[0]?.asset;
    if (!anchor && supplied.length === 0 && job.payload.steps.some((item) => item.asset)) {
      throw new BadRequestException("후속 구도에 사용할 PNG/JPEG 참고 이미지가 필요해요.");
    }
    const references = anchor && supplied.length < 4 ? [this.referenceFromAsset(anchor), ...supplied] : supplied;
    const instruction = step.modality === "lineart" ? "clean black line art on white, no color" : "completed full color illustration";
    return this.imageRequest(`Character turnaround: ${step.view} view, ${instruction}. Single full-body character, neutral pose. Keep the same identity, clothing and proportions as the reference. No text or labels.\nCharacter: ${input.characterName}\nDirection: ${input.conversationBrief}`, references);
  }

  private referenceFromAsset(asset: LayeredStageGeneratedAsset): LayeredStageImageReference {
    try {
      const raw = Buffer.from(asset.base64, "base64");
      let decodeSource: Buffer = raw;
      if (raw.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
        const guarded = guardPng(raw, 16_777_216, 67_108_864);
        if (!guarded) throw new Error("reference-png-invalid");
        decodeSource = guarded.sanitized;
      }
      const decoded = decodeSource === raw && raw[0] === 0xff && raw[1] === 0xd8
        ? (() => {
            const pixels = decodeJpegPixels(raw, {
              useTArray: true,
              maxResolutionInMP: 16,
              maxMemoryUsageInMB: 512,
              tolerantDecoding: false,
            });
            return new Image(pixels.width, pixels.height, {
              data: pixels.data,
              colorModel: "RGBA",
            });
          })()
        : decode(decodeSource);
      const scale = Math.min(1, 504 / Math.max(decoded.width, decoded.height));
      const resized = scale < 1 ? decoded.resize({ width: Math.max(1, Math.round(decoded.width * scale)), height: Math.max(1, Math.round(decoded.height * scale)), interpolationType: "bilinear" }) : decoded;
      const bytes = encodePng(resized);
      if (bytes.byteLength > 768 * 1024) throw new Error("reference-too-large");
      return { contentType: "image/png", base64: Buffer.from(bytes).toString("base64") };
    } catch { throw new BadGatewayException({ code: "LAYERED_STAGE_REFERENCE_ENCODING_FAILED", message: "생성된 캐릭터 참고 이미지를 읽을 수 없어요." }); }
  }

  private imageRequest(prompt: string, references: LayeredStageImageReference[]): StudioAiImageRequest {
    const parsed = StudioAiImageSchema.safeParse({ promptVersion: 1, prompt, ...(references.length ? { references } : {}) });
    if (!parsed.success) throw new BadRequestException("이미지 설명이나 참고 크기를 확인해 주세요.");
    return parsed.data;
  }

  /** 전송하지 않은 단계만 기존 claim token으로 확정한다. 교체된 실행권에는 쓸 수 없다. */
  private async recoverUnsentStep(job: LayeredStageJob, token: string, step: LayeredStageJobStep): Promise<boolean> {
    if (step.state !== "failed") {
      step.state = "failed";
      step.failure = failureFor(step, "LAYERED_STAGE_LEDGER_UNAVAILABLE", "생성 전에 작업 기록을 확인하지 못했어요. 같은 요청으로 이어서 시도할 수 있어요.", true);
    }
    try {
      await this.jobs.release(job, token);
      return true;
    } catch {
      // release 자체의 ACK 유실은 저장된 전체 payload를 읽어 증명한다.
      try {
        const stored = await this.jobs.get(job.userId, job.id);
        return stored?.requestHash === job.requestHash && isDeepStrictEqual(stored.payload, job.payload);
      } catch { return false; }
    }
  }

  private async generate(
    userId: string, rawKey: string | undefined, input: RegionGenerationRequest | LayeredStageCharacterSheetRequest,
    draft: Omit<LayeredStageJobPayload, "commercialRights">,
    requestFor: (step: LayeredStageJobStep, job: LayeredStageJob) => StudioAiImageRequest,
    signal?: AbortSignal,
  ): Promise<LayeredStageGenerationResponse> {
    let key: string;
    try { key = parseStudioAiIdempotencyKey(rawKey); }
    catch { throw new BadRequestException({ code: "INVALID_IDEMPOTENCY_KEY", message: "유효한 Idempotency-Key가 필요해요." }); }
    const account = await this.account(userId);
    const keyHash = digest(["layered-stage", userId, key]);
    let claim;
    try {
      claim = await this.jobs.claim({
        id: `ls_${keyHash}`, userId, keyHash, requestHash: digest([draft.operation, input]),
        payload: { ...draft, commercialRights: unknownRights(account.planId) },
      });
    } catch (error) {
      if (error instanceof LayeredStageJobConflict) throw new ConflictException({ code: "LAYERED_STAGE_CONFLICT", message: error.code === "key-reused" ? "같은 요청 식별자의 입력을 바꿀 수 없어요." : "진행 중인 이미지 작업을 완료한 뒤 다시 시도해 주세요." });
      throw new ServiceUnavailableException({ code: "LAYERED_STAGE_LEDGER_UNAVAILABLE", message: "생성 작업을 기록할 수 없어 요청을 보내지 않았어요." });
    }
    if (claim.kind !== "acquired") return layeredStagePublicJob(claim.job, claim.kind === "busy");
    const { job, token } = claim;
    const lease = maintainLayeredStageClaim(this.jobs, job, token, signal);
    const storedAssetIds = new Set(job.payload.steps.flatMap((step) => step.asset ? [step.asset.id] : []));
    const checkpoint = async () => {
      await this.jobs.checkpoint(job, token);
      for (const step of job.payload.steps) if (step.asset) storedAssetIds.add(step.asset.id);
    };
    let activeStep: LayeredStageJobStep | undefined;
    let providerMayHaveRun = false;
    try {
      for (const step of job.payload.steps) {
        if (step.state !== "pending" && !(step.state === "failed" && step.failure?.retryable)) continue;
        activeStep = step;
        providerMayHaveRun = false;
        lease.assertActive();
        if (signal?.aborted) {
          step.state = "failed";
          step.failure = failureFor(step, "REQUEST_CANCELLED_BEFORE_SEND", "아직 보내지 않은 생성 요청을 취소했어요.", true);
          break;
        }
        delete step.failure;
        // 제공자 전송 직전의 실행 상태를 먼저 내구성 있게 기록한다.
        step.state = "running";
        await checkpoint();
        lease.assertActive();
        try {
          if (signal?.aborted) throw new StudioAiImageNotSentError(new HttpException("아직 보내지 않은 생성 요청을 취소했어요.", 499), "REQUEST_CANCELLED_BEFORE_SEND");
          const request = requestFor(step, job);
          providerMayHaveRun = true;
          const result = await this.images.generate(userId, request, `layered:${digest([keyHash, step.id])}`, lease.signal);
          if (!result.image.base64 || result.image.base64.length > 8 * 1024 * 1024 || !Number.isInteger(result.image.width) || !Number.isInteger(result.image.height) || result.image.width <= 0 || result.image.height <= 0) {
            throw new BadGatewayException("이미지 제공자의 결과 형식을 확인할 수 없어요.");
          }
          const metadata = inspectStudioRemoteReferenceImage(result.image.contentType, Buffer.from(result.image.base64, "base64"));
          step.asset = layeredStageGeneratedAssetSchema.parse({
            id: `asset_${digest([job.id, step.id])}`, stage: step.stage,
            ...(step.view ? { view: step.view } : {}), ...(step.modality ? { modality: step.modality } : {}),
            ...result.image, width: metadata.width, height: metadata.height, provider: result.provider, model: result.model,
          });
          step.state = "succeeded";
        } catch (error) {
          if (error instanceof StudioAiImageNotSentError) providerMayHaveRun = false;
          const failure = classifyFailure(step, error);
          step.state = failure.state;
          step.failure = failure.failure;
        }
        lease.assertActive();
        await checkpoint();
        if (step.state !== "succeeded") break;
      }
      await lease.stop();
      lease.assertActive();
      await this.jobs.release(job, token);
      return layeredStagePublicJob(job);
    } catch (error) {
      await lease.stop();
      if (activeStep && !providerMayHaveRun && await this.recoverUnsentStep(job, token, activeStep)) {
        return layeredStagePublicJob(job);
      }
      // 실제 전송 후 불명 결과, 또는 복구 저장조차 확인하지 못한 상태는 재생성하지 않는다.
      if (activeStep && !activeStep.asset) {
        activeStep.state = "ambiguous";
        activeStep.failure = failureFor(activeStep, "LAYERED_STAGE_LEDGER_UNAVAILABLE", "작업 기록을 확정하지 못해 자동 재생성을 막았어요.", false);
      }
      const delivered = job.payload.steps.filter((step) => step.asset);
      if (delivered.length > 0) {
        for (const step of delivered) {
          if (step.asset && !storedAssetIds.has(step.asset.id)) {
            step.failure = failureFor(step, "LAYERED_STAGE_RESULT_NOT_STORED", "이미지는 받았지만 재시도용 서버 기록을 확정하지 못했어요. 현재 결과를 로컬에 저장해 주세요.", false);
          }
        }
        console.error("[layered-stage] result checkpoint unavailable", { code: error instanceof LayeredStageJobConflict ? error.code : "storage-error" });
        return layeredStagePublicJob(job);
      }
      throw new ServiceUnavailableException({ code: "LAYERED_STAGE_LEDGER_UNAVAILABLE", message: "작업 기록을 확정하지 못했어요. 같은 요청을 자동으로 다시 보내지 않았어요." });
    }
  }
}
