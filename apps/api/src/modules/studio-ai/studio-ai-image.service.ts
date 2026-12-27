import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";

import { sharedFreeAiPoolEnabled } from "../../config/user-funded-ai-policy";
import {
  inspectStudioRemoteReferenceImage,
  StudioRemoteReferenceImageFormatError,
} from "../creator/studio-remote-reference-image-format";

import {
  STUDIO_AI_ADMISSION_GATE,
  STUDIO_AI_LEASE_GRACE_MS,
  STUDIO_AI_RATE_LIMIT_REQUESTS,
  STUDIO_AI_RATE_LIMIT_WINDOW_MS,
} from "./studio-ai-admission";
import {
  STUDIO_AI_CLOUDFLARE_REFERENCE_IMAGE_MODEL_IDS,
  resolveStudioAiCapabilityProviders,
  resolveStudioAiReferenceImageProvider,
  studioAiCapabilityStatuses,
} from "./studio-ai-capabilities";
import {
  generateImageWithFreePool,
  generateReferenceImageWithFreePool,
  type StudioAiGeneratedImageContentType,
  type StudioAiImageGenerationResult,
  type StudioAiReferenceImageBytes,
} from "./studio-ai-cloudflare-media";
import {
  parseStudioAiIdempotencyKey,
  studioAiCanonicalImageRequestHash,
  studioAiUserIdempotencyKeyHash,
} from "./studio-ai-idempotency";
import {
  resolveStudioAiImageLimits,
  STUDIO_AI_IMAGE_BUDGET_STORE,
  STUDIO_AI_REFERENCE_IMAGE_BUDGET_UNITS,
  type StudioAiImageBudgetDecision,
  type StudioAiImageBudgetReserveResult,
  type StudioAiImageBudgetStore,
  type StudioAiImageLimits,
} from "./studio-ai-image-budget";
import {
  StudioAiCapabilityInputError,
  StudioAiCapabilityProviderError,
  StudioAiCapabilityUnavailableError,
  type StudioAiCapabilityRun,
} from "./studio-ai-media";
import {
  admissionBusyException,
  admissionRateLimitException,
  admissionUnavailableException,
  clientClosedRequestException,
  idempotencyConflictException,
  invalidIdempotencyKeyException,
  timeoutException,
  usageLedgerUnavailableException,
} from "./studio-ai-service-exceptions";
import {
  STUDIO_AI_IMAGE_MAX_REFERENCES,
  STUDIO_AI_IMAGE_REFERENCE_MAX_BYTES,
  STUDIO_AI_IMAGE_REFERENCE_MAX_EDGE,
  type StudioAiImageReferenceInput,
  type StudioAiImageRequest,
} from "./studio-ai-image.dto";
import { StudioAiImageNotSentError } from "./studio-ai-image-not-sent-error";
import { injectAiBasicActPngMetadata } from "./studio-ai-png-metadata";

import type { StudioAiAdmissionGate, StudioAiAdmissionLease, StudioAiAdmissionReceipt } from "./studio-ai-admission";
import type { StudioAiUsageStatus } from "./studio-ai-usage";

/** FLUX.1-schnell 4스텝은 보통 수 초 안에 끝난다. 제공자가 멈추면 이 시간 뒤 끊고 재전송하지 않는다. */
export const STUDIO_AI_IMAGE_TIMEOUT_MS = 60_000;
/** 비용을 고정하려고 스텝 수는 서버가 정한다(공식 단가: 스텝당 9.6 Neurons). */
export const STUDIO_AI_IMAGE_STEPS = 4;
/** Workers AI FLUX.1-schnell은 크기 입력 없이 1024×1024 JPEG를 돌려준다. 참조 생성(FLUX.2 klein)도 같은 크기로 요청한다. */
export const STUDIO_AI_IMAGE_SIZE_PX = 1024;

const SETTINGS_HREF = "/settings/ai";

type ImageReceiptOutcome = "not_sent" | "safe_rejection" | "ambiguous" | "succeeded";

export interface StudioAiImageGenerationResponse {
  image: { base64: string; contentType: StudioAiGeneratedImageContentType; width: number; height: number };
  provider: StudioAiImageGenerationResult["provider"];
  model: string;
  failover?: { from: string; reason: string };
  quota: { userDailyLimit: number; userRemaining: number };
  aiDisclosure: {
    aiGenerated: true;
    generator: string;
    compliance: "KR-AI-Basic-Act-Art31";
    embeddedPngText: boolean;
  };
}

export function freeImageUnavailableException(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: "FREE_AI_IMAGE_UNAVAILABLE",
    message: "자동 무료 이미지 AI가 아직 준비되지 않았어요. 통합 AI 설정에서 내 이미지 API 키를 연결하면 바로 쓸 수 있어요.",
    settingsHref: SETTINGS_HREF,
  });
}

function freeImagePoolExhaustedException(): HttpException {
  return new HttpException(
    {
      code: "FREE_AI_IMAGE_POOL_EXHAUSTED",
      message: "무료 이미지 AI에 요청이 몰렸거나 오늘 서비스 전체 한도를 다 썼어요. 잠시 뒤 다시 시도해 보세요. 계속 막히면 UTC 자정 이후에 쓰거나 내 이미지 API 키를 연결하세요.",
      settingsHref: SETTINGS_HREF,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

function freeImageBudgetException(
  decision: Exclude<StudioAiImageBudgetDecision, "allowed">,
  limits: StudioAiImageLimits,
): HttpException {
  if (decision === "ledger_not_ready") return freeImageUnavailableException();
  if (decision === "global_limit") return freeImagePoolExhaustedException();
  return new HttpException(
    {
      code: "FREE_AI_IMAGE_DAILY_LIMIT",
      message: `오늘 무료 이미지 ${limits.userDailyImages}장을 모두 만들었어요. UTC 자정 이후 다시 시도하거나 내 이미지 API 키를 연결하세요.`,
      settingsHref: SETTINGS_HREF,
      dailyLimit: limits.userDailyImages,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

function freeImageRejectedException(): HttpException {
  return new HttpException(
    {
      code: "FREE_AI_IMAGE_REJECTED",
      message: "이미지 AI가 이 설명을 처리하지 않았어요. 표현을 바꿔 다시 시도해 주세요.",
    },
    HttpStatus.UNPROCESSABLE_ENTITY,
  );
}

function freeImageReferenceInvalidException(message: string): HttpException {
  return new HttpException({ code: "FREE_AI_IMAGE_REFERENCE_INVALID", message }, HttpStatus.UNPROCESSABLE_ENTITY);
}

const STRICT_BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u;

/**
 * 참조 이미지를 admission 전에 검사한다(결정적 입력 오류는 장수·영수증을 쓰지 않는다). 선언한 형식과 바이트 서명이
 * 같아야 하고, 공식 문서대로 각 변이 512를 넘으면 받지 않는다.
 */
function decodeImageReferences(references: readonly StudioAiImageReferenceInput[]): StudioAiReferenceImageBytes[] {
  if (references.length > STUDIO_AI_IMAGE_MAX_REFERENCES) {
    throw freeImageReferenceInvalidException(`참조 이미지는 ${STUDIO_AI_IMAGE_MAX_REFERENCES}장까지 보낼 수 있어요.`);
  }
  return references.map((reference) => {
    if (!STRICT_BASE64.test(reference.base64)) {
      throw freeImageReferenceInvalidException("참조 이미지를 읽을 수 없어요.");
    }
    const bytes = new Uint8Array(Buffer.from(reference.base64, "base64"));
    if (bytes.byteLength === 0 || bytes.byteLength > STUDIO_AI_IMAGE_REFERENCE_MAX_BYTES) {
      throw freeImageReferenceInvalidException("참조 이미지 한 장은 768KB 이하여야 해요.");
    }
    let width: number;
    let height: number;
    try {
      ({ width, height } = inspectStudioRemoteReferenceImage(reference.contentType, bytes));
    } catch (error) {
      if (error instanceof StudioRemoteReferenceImageFormatError) {
        throw freeImageReferenceInvalidException("참조 이미지를 읽을 수 없어요. PNG나 JPEG로 다시 보내 주세요.");
      }
      throw error;
    }
    if (width > STUDIO_AI_IMAGE_REFERENCE_MAX_EDGE || height > STUDIO_AI_IMAGE_REFERENCE_MAX_EDGE) {
      throw freeImageReferenceInvalidException(
        `참조 이미지는 가로·세로 ${STUDIO_AI_IMAGE_REFERENCE_MAX_EDGE}px 이하로 줄여서 보내야 해요.`,
      );
    }
    return { bytes, contentType: reference.contentType };
  });
}

function freeImageProviderFailureException(): BadGatewayException {
  return new BadGatewayException("이미지 AI가 응답을 마치지 못했어요. 같은 요청을 다시 보내지 않았으니 잠시 후 다시 시도해 주세요.");
}

const AUTH_WARN_INTERVAL_MS = 10 * 60_000;
let lastAuthWarnAt = 0;

/** 운영 이미지 키의 인증 거절은 사용자 탓이 아니라 운영 설정 문제다. 10분에 한 번만 상태 종류를 남긴다. */
function warnImageProviderAuthentication(httpStatus: number | undefined, now = Date.now()): void {
  if (now - lastAuthWarnAt < AUTH_WARN_INTERVAL_MS) return;
  lastAuthWarnAt = now;
  console.warn("[studio-ai] free image provider rejected the operator credentials", { status: httpStatus ?? null });
}

/**
 * 제공자 실패를 원장 상태·영수증 결과·HTTP 오류로 바꾼다. 추론 전 확정 거절(무료 할당 소진·인증·입력 거절)만
 * 영수증을 풀어 같은 키의 재시도를 허용하고, 처리 여부를 모르는 실패(네트워크·5xx·깨진 성공)는 재전송을 막는다.
 * 원장 상태가 null이면 행을 남기지 않는다. 확정 거절은 그림을 만들지 않았으므로 사용자의 하루 장수에서 세지 않는다
 * (할당 소진은 provider_rate_limited, 설명 거절은 content_filtered로 남기고 장수 계산에서 뺀다).
 */
function classifyImageProviderFailure(error: StudioAiCapabilityProviderError): {
  status: StudioAiUsageStatus | null;
  receipt: ImageReceiptOutcome;
  exception: HttpException;
} {
  const { classification, httpStatus } = error;
  if (classification.billingFailoverEligible || classification.kind === "rate_limited") {
    return { status: "provider_rate_limited", receipt: "safe_rejection", exception: freeImagePoolExhaustedException() };
  }
  if (classification.kind === "authentication") {
    warnImageProviderAuthentication(httpStatus);
    return { status: null, receipt: "safe_rejection", exception: freeImageUnavailableException() };
  }
  if (httpStatus === undefined) {
    // 연결 실패(수락 여부 모름) 또는 HTTP 200인데 이미지가 없는 깨진 성공.
    return {
      status: classification.kind === "provider_unavailable" ? "network_error" : "provider_error",
      receipt: "ambiguous",
      exception: freeImageProviderFailureException(),
    };
  }
  if (httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408) {
    return { status: "content_filtered", receipt: "safe_rejection", exception: freeImageRejectedException() };
  }
  return { status: "provider_error", receipt: "ambiguous", exception: freeImageProviderFailureException() };
}

/**
 * 키 없는 사용자용 무료 이미지 생성. 텍스트 경로와 같은 admission(분당 한도·사용자당 동시 1건·멱등 영수증)을 쓰고,
 * 일일 장수는 사용량 원장(task = 'image')으로 센다. 예산·원장을 확인하지 못하면 열지 않는다(fail-closed).
 * 결과 이미지·프롬프트는 서버에 저장하지 않는다.
 */
@Injectable()
export class StudioAiImageService {
  constructor(
    @Inject(STUDIO_AI_ADMISSION_GATE)
    private readonly admissionGate: StudioAiAdmissionGate,
    @Inject(STUDIO_AI_IMAGE_BUDGET_STORE)
    private readonly imageBudget: StudioAiImageBudgetStore,
  ) {}

  /** 상태 응답용. 키 없이 이미지를 만들 수 있는지, 사용자 일일 장수, 데이터 약관 배지만 싣고 비밀값은 싣지 않는다. */
  status() {
    const limits = resolveStudioAiImageLimits();
    const candidate = sharedFreeAiPoolEnabled()
      ? studioAiCapabilityStatuses().find((item) => item.capability === "image-generation" && item.configured)
      : undefined;
    const referenceProvider = candidate ? resolveStudioAiReferenceImageProvider() : null;
    return {
      configured: Boolean(candidate),
      provider: candidate?.provider ?? ("none" as const),
      model: candidate?.model ?? "",
      width: STUDIO_AI_IMAGE_SIZE_PX,
      height: STUDIO_AI_IMAGE_SIZE_PX,
      userDailyLimit: limits.userDailyImages,
      requiresAuth: true,
      ...(candidate ? { dataUsage: candidate.dataUsage, dataTermsLabel: candidate.dataTermsLabel } : {}),
      references: {
        configured: Boolean(candidate && referenceProvider),
        model: referenceProvider?.model ?? "",
        maxReferences: STUDIO_AI_IMAGE_MAX_REFERENCES,
        maxEdge: STUDIO_AI_IMAGE_REFERENCE_MAX_EDGE,
      },
    };
  }

  async generate(
    userId: string,
    input: StudioAiImageRequest,
    idempotencyKeyInput: string | undefined,
    clientSignal?: AbortSignal,
  ): Promise<StudioAiImageGenerationResponse> {
    if (!sharedFreeAiPoolEnabled() || resolveStudioAiCapabilityProviders("image-generation").length === 0) {
      throw freeImageUnavailableException();
    }
    if (input.references && !resolveStudioAiReferenceImageProvider()) throw freeImageUnavailableException();
    const references = input.references ? decodeImageReferences(input.references) : [];
    let idempotencyKey: string;
    try {
      idempotencyKey = parseStudioAiIdempotencyKey(idempotencyKeyInput);
    } catch {
      throw invalidIdempotencyKeyException();
    }
    const identity = {
      userKeyHash: studioAiUserIdempotencyKeyHash(userId, idempotencyKey),
      requestHash: studioAiCanonicalImageRequestHash(input, idempotencyKey),
    };
    let admission: Awaited<ReturnType<StudioAiAdmissionGate["acquire"]>>;
    try {
      admission = await this.admissionGate.acquire({
        userId,
        identity,
        requestLimit: STUDIO_AI_RATE_LIMIT_REQUESTS,
        windowMs: STUDIO_AI_RATE_LIMIT_WINDOW_MS,
        leaseMs: STUDIO_AI_IMAGE_TIMEOUT_MS + STUDIO_AI_LEASE_GRACE_MS,
      });
    } catch {
      throw new StudioAiImageNotSentError(admissionUnavailableException(), "FREE_AI_ADMISSION_UNAVAILABLE");
    }
    if (admission.status === "rate_limited") throw admissionRateLimitException();
    if (admission.status === "busy") throw admissionBusyException();
    if (admission.status === "idempotency_conflict") throw idempotencyConflictException(admission.reason);

    try {
      return await this.generateAdmitted(userId, input, references, admission.lease, admission.receipt, clientSignal);
    } finally {
      try {
        await this.admissionGate.release({ userId, token: admission.lease.token, fence: admission.lease.fence });
      } catch {
        // 이미 만든 이미지나 원래 오류를 가리지 않는다. lease는 DB에서 만료된다.
      }
    }
  }

  private async generateAdmitted(
    userId: string,
    input: StudioAiImageRequest,
    references: readonly StudioAiReferenceImageBytes[],
    admissionLease: StudioAiAdmissionLease,
    admissionReceipt: StudioAiAdmissionReceipt,
    clientSignal?: AbortSignal,
  ): Promise<StudioAiImageGenerationResponse> {
    const receiptMutation = { userId, ...admissionReceipt };
    const abandonBeforeSend = async (sentMayBeStored = false) => {
      try {
        await this.admissionGate.abandonBeforeSend(receiptMutation);
      } catch {
        // 짧은 admitted 만료가 보수적인 재실행 차단으로 남는다.
      }
      if (sentMayBeStored) {
        try {
          // markSent의 쓰기만 성공하고 ACK가 유실된 경우도 같은 fence로 해제한다.
          await this.admissionGate.abandonSafeRejection(receiptMutation);
        } catch { /* 저장소가 복구될 때까지 기존 영수증이 재실행을 막는다. */ }
      }
    };

    // 전역 일일 한도는 사용자별 lease와 별개로 경쟁하므로 advisory lock 안에서 조회·예약을 원자적으로 잡는다.
    const firstCandidate = references.length > 0
      ? resolveStudioAiReferenceImageProvider() ?? undefined
      : resolveStudioAiCapabilityProviders("image-generation")[0];
    const reservedModel = firstCandidate?.model
      ?? (references.length > 0 ? STUDIO_AI_CLOUDFLARE_REFERENCE_IMAGE_MODEL_IDS[0] : "unknown");
    const requestUnits = references.length > 0 ? STUDIO_AI_REFERENCE_IMAGE_BUDGET_UNITS : 1;
    const limits = resolveStudioAiImageLimits();
    const startedAt = new Date();
    let reservation: StudioAiImageBudgetReserveResult;
    try {
      reservation = await this.imageBudget.reserve({
        userId,
        provider: firstCandidate?.provider ?? "cloudflare",
        model: reservedModel,
        requestUnits,
        limits,
        startedAt,
      });
    } catch {
      await abandonBeforeSend();
      throw new StudioAiImageNotSentError(usageLedgerUnavailableException(), "FREE_AI_USAGE_LEDGER_UNAVAILABLE");
    }
    if (reservation.decision !== "allowed") {
      await abandonBeforeSend();
      throw freeImageBudgetException(reservation.decision, limits);
    }
    const reservationId = reservation.id;
    const usageBefore = reservation.usageBefore;
    const releaseReservation = async () => {
      try {
        await this.imageBudget.releaseReservation(reservationId);
      } catch {
        console.error("[studio-ai] image usage reservation release failed");
      }
    };

    // 텍스트 경로와 같이, 원장 확인 대기가 lease를 갉아먹지 않도록 보내기 직전에 같은 token/fence로 갱신한다.
    // 더 새 fence가 lease를 가졌으면(만료 뒤 다른 탭이 잡음) 제공자에 보내지 않고 닫는다. 사용자당 동시 1건이
    // 지켜져야 직전 요청의 원장 행이 다음 요청의 장수 계산에 들어간다.
    let renewedLease: StudioAiAdmissionLease | null = null;
    try {
      renewedLease = await this.admissionGate.renew({
        userId,
        token: admissionLease.token,
        fence: admissionLease.fence,
        leaseMs: STUDIO_AI_IMAGE_TIMEOUT_MS + STUDIO_AI_LEASE_GRACE_MS,
      });
    } catch {
      // 아래에서 닫힌 상태로 처리한다.
    }
    if (!renewedLease) {
      await releaseReservation();
      await abandonBeforeSend();
      throw new StudioAiImageNotSentError(admissionUnavailableException(), "FREE_AI_ADMISSION_UNAVAILABLE");
    }
    // 제공자에 닿기 전에 끊긴 요청은 그림을 만들지 않았으므로 영수증과 예약 행을 모두 푼다.
    if (clientSignal?.aborted) {
      await releaseReservation();
      await abandonBeforeSend();
      throw new StudioAiImageNotSentError(clientClosedRequestException(), "REQUEST_CANCELLED_BEFORE_SEND");
    }

    let sent = false;
    try {
      sent = await this.admissionGate.markSent(receiptMutation);
    } catch {
      // 제공자 호출 전에는 저장소 확인이 반드시 필요하다.
    }
    if (!sent) {
      await releaseReservation();
      await abandonBeforeSend(true);
      throw new StudioAiImageNotSentError(admissionUnavailableException(), "FREE_AI_ADMISSION_UNAVAILABLE");
    }

    const upstream = new AbortController();
    let abortSource: "client" | "timeout" | undefined;
    const abortFromClient = () => {
      if (upstream.signal.aborted) return;
      abortSource = "client";
      upstream.abort();
    };
    const timer = setTimeout(() => {
      if (upstream.signal.aborted) return;
      abortSource = "timeout";
      upstream.abort();
    }, STUDIO_AI_IMAGE_TIMEOUT_MS);
    clientSignal?.addEventListener("abort", abortFromClient, { once: true });
    if (clientSignal?.aborted) abortFromClient();
    if (upstream.signal.aborted) {
      // markSent와 호출 사이에 끊겼다. 제공자에 아무것도 보내지 않았으므로 확정된 사전 거절로 영수증과 예약을 푼다.
      clearTimeout(timer);
      clientSignal?.removeEventListener("abort", abortFromClient);
      await releaseReservation();
      try {
        await this.admissionGate.abandonSafeRejection(receiptMutation);
      } catch {
        // 짧은 sent 만료가 보수적인 재실행 차단으로 남는다.
      }
      throw new StudioAiImageNotSentError(clientClosedRequestException(), "REQUEST_CANCELLED_BEFORE_SEND");
    }

    let run: StudioAiCapabilityRun<StudioAiImageGenerationResult> | undefined;
    let receiptOutcome: ImageReceiptOutcome = "ambiguous";
    let status: StudioAiUsageStatus | null = "network_error";
    let failure: HttpException | undefined;
    try {
      run = references.length > 0
        ? await generateReferenceImageWithFreePool(
            {
              prompt: input.prompt,
              references,
              width: STUDIO_AI_IMAGE_SIZE_PX,
              height: STUDIO_AI_IMAGE_SIZE_PX,
              ...(input.seed !== undefined ? { seed: input.seed } : {}),
            },
            process.env,
            fetch,
            upstream.signal,
          )
        : await generateImageWithFreePool(
            {
              prompt: input.prompt,
              steps: STUDIO_AI_IMAGE_STEPS,
              ...(input.seed !== undefined ? { seed: input.seed } : {}),
            },
            process.env,
            fetch,
            upstream.signal,
          );
      receiptOutcome = "succeeded";
      status = "success";
    } catch (error) {
      if (abortSource === "timeout") {
        status = "timeout";
        failure = timeoutException();
      } else if (abortSource === "client" || clientSignal?.aborted) {
        status = "client_aborted";
        failure = clientClosedRequestException();
      } else if (error instanceof StudioAiCapabilityProviderError) {
        const classified = classifyImageProviderFailure(error);
        status = classified.status;
        receiptOutcome = classified.receipt;
        failure = classified.exception;
      } else if (error instanceof StudioAiCapabilityUnavailableError) {
        receiptOutcome = "not_sent";
        failure = freeImageUnavailableException();
      } else if (error instanceof StudioAiCapabilityInputError) {
        receiptOutcome = "not_sent";
        failure = new BadRequestException(error.message);
      } else {
        status = "provider_error";
        failure = freeImageProviderFailureException();
      }
    } finally {
      clearTimeout(timer);
      clientSignal?.removeEventListener("abort", abortFromClient);
    }

    try {
      if (receiptOutcome === "succeeded") await this.admissionGate.markSucceeded(receiptMutation);
      else if (receiptOutcome === "ambiguous") await this.admissionGate.markAmbiguous(receiptMutation);
      else if (receiptOutcome === "safe_rejection") await this.admissionGate.abandonSafeRejection(receiptMutation);
      else await this.admissionGate.abandonBeforeSend(receiptMutation);
    } catch {
      // 호출 전 sent 기록은 이미 남았다. 저장소 오류로 만든 이미지를 버리게 하지 않는다.
      console.error("[studio-ai] image receipt finalization failed", { outcome: receiptOutcome });
    }

    if (receiptOutcome !== "not_sent" && status !== null) {
      try {
        await this.imageBudget.finalizeReservation(reservationId, {
          userId,
          provider: run?.provider ?? firstCandidate?.provider ?? "cloudflare",
          model: run?.model ?? reservedModel,
          attemptCount: run?.failover ? 2 : 1,
          status,
          startedAt,
          finishedAt: new Date(Math.max(Date.now(), startedAt.getTime())),
        });
      } catch {
        // 이미 만든 이미지는 돌려준다(새 요청 유도 방지). 원장 정합화용 운영 메타데이터만 남긴다.
        if (run) console.error("[studio-ai] image usage finalize failed after success", { provider: run.provider });
        else if (!failure) failure = usageLedgerUnavailableException();
      }
    } else {
      await releaseReservation();
    }

    if (failure) throw failure;
    if (!run) throw freeImageProviderFailureException();
    const generatorTag = run.result.provider === "cloudflare"
      ? "ToonStudio/Cloudflare-FLUX"
      : `ToonStudio/${run.result.provider}`;
    const tagged = injectAiBasicActPngMetadata(run.result.imageBase64, generatorTag);
    return {
      image: {
        base64: tagged.base64,
        contentType: run.result.contentType,
        width: STUDIO_AI_IMAGE_SIZE_PX,
        height: STUDIO_AI_IMAGE_SIZE_PX,
      },
      provider: run.result.provider,
      model: run.model,
      ...(run.failover ? { failover: run.failover } : {}),
      quota: {
        userDailyLimit: limits.userDailyImages,
        userRemaining: Math.max(0, limits.userDailyImages - usageBefore.userImages - 1),
      },
      aiDisclosure: {
        aiGenerated: true,
        generator: tagged.metadata.generator,
        compliance: tagged.metadata.compliance,
        embeddedPngText: tagged.embedded,
      },
    };
  }
}
