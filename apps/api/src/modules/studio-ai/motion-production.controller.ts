import {
  BadGatewayException, BadRequestException, Body, Controller, Get, Header, Headers,
  HttpCode, HttpException, HttpStatus, Inject, Param, Post, Query, Req, Res, UnauthorizedException,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { MotionProviderClient, MotionProviderError } from "./motion-provider-client";
import { MOTION_DISABLED_OPERATIONS, MOTION_OPERATION_CONTRACTS, MotionValidationError } from "./motion-provider-contract";
import { decodeMotionUpload, downloadMotionArtifact } from "./motion-provider-artifact";

export const MOTION_PROVIDER_CLIENT = Symbol("MOTION_PROVIDER_CLIENT");
const UNBILLED_INPUT_CHECKS = new Set(["verify-audio"]);

/** 전역 sessionAuth가 서명 세션과 대조한 사용자만 본인 키로 호출한다. 운영 환경키는 읽지 않는다. */
function credentials(userId: string | undefined, apiKey: string | undefined): string {
  if (!userId?.trim() || userId.length > 256) {
    throw new UnauthorizedException({ code: "AUTH_REQUIRED", message: "미디어 제작을 사용하려면 로그인해 주세요." });
  }
  const key = apiKey?.trim();
  if (!key || key.length < 8 || key.length > 512 || !/^[\x21-\x7e]+$/u.test(key)) {
    throw new BadRequestException({ code: "MOTION_KEY_REQUIRED", message: "본인의 미디어 API 키를 입력해 주세요." });
  }
  return key;
}
function taskKind(value?: string): "video" | "image" {
  if (value === undefined || value === "video") return "video";
  if (value === "image") return "image";
  throw new BadRequestException({ code: "MOTION_KIND_INVALID", message: "영상 또는 이미지 결과를 선택해 주세요." });
}
function payloadEnvelope(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new BadRequestException({ code: "MOTION_INPUT_INVALID", message: "제작 입력을 확인해 주세요." });
  }
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !["operation", "payload", "costConfirmed"].includes(key))
    || typeof input.operation !== "string" || !input.payload || typeof input.payload !== "object" || Array.isArray(input.payload)) {
    throw new BadRequestException({ code: "MOTION_INPUT_INVALID", message: "제작 기능과 입력을 확인해 주세요." });
  }
  if (!UNBILLED_INPUT_CHECKS.has(input.operation) && input.costConfirmed !== true) {
    throw new BadRequestException({ code: "MOTION_BILLING_CONFIRMATION_REQUIRED", message: "선택한 작업의 본인 계정 과금을 확인해 주세요." });
  }
  return input;
}

async function providerCall<T>(run: () => Promise<T>): Promise<T> {
  try { return await run(); }
  catch (error) {
    if (error instanceof HttpException) throw error;
    if (error instanceof MotionValidationError) {
      throw new BadRequestException({ code: "MOTION_INPUT_INVALID", message: "선택한 기능의 입력 조건을 확인해 주세요.", retryable: false });
    }
    if (error instanceof MotionProviderError) {
      if (error.code === "AUDIO_VERIFICATION_FAILED") {
        throw new BadRequestException({
          code: "MOTION_AUDIO_VERIFICATION_FAILED",
          message: "오디오를 확인하지 못해 영상 생성 요청을 보내지 않았어요. 본인 계정의 오디오 ID와 파일을 확인해 주세요.",
          retryable: false,
          deliveryUnknown: false,
          ...(error.providerCode === undefined ? {} : { providerCode: error.providerCode }),
        });
      }
      // 공급자 401은 사용자 키 문제다. ToonStudio 세션의 401로 바꾸지 않는다.
      const status = error.deliveryUnknown ? HttpStatus.BAD_GATEWAY
        : error.code === "PROVIDER_REJECTED" || (error.httpStatus >= 400 && error.httpStatus < 500)
          ? HttpStatus.BAD_REQUEST : HttpStatus.BAD_GATEWAY;
      throw new HttpException({
        code: error.deliveryUnknown ? "MOTION_SUBMISSION_UNKNOWN" : "MOTION_PROVIDER_REQUEST_FAILED",
        message: error.deliveryUnknown
          ? "접수 결과를 확인하지 못했어요. 공급자 작업 내역을 확인하고 요청 ID로 복구해 주세요."
          : "API 키, 입력 조건, 계정 잔액을 확인해 주세요.",
        retryable: false,
        deliveryUnknown: error.deliveryUnknown,
        ...(error.providerCode === undefined ? {} : { providerCode: error.providerCode }),
      }, status);
    }
    throw new BadGatewayException({ code: "MOTION_PROVIDER_UNAVAILABLE", retryable: false });
  }
}

@Controller("studio-ai/motion")
export class MotionProductionController {
  private readonly downloadingUsers = new Set<string>();
  constructor(@Inject(MOTION_PROVIDER_CLIENT) private readonly provider: MotionProviderClient) {}

  @Get("capabilities")
  @Header("Cache-Control", "no-store, max-age=0")
  capabilities() {
    return {
      userFunded: true, operatorFunded: false, requiresUserKey: true,
      operations: MOTION_OPERATION_CONTRACTS, unavailable: MOTION_DISABLED_OPERATIONS,
      uploadLimitBytes: 8 * 1024 * 1024, artifactLimitBytes: 64 * 1024 * 1024,
      cancellationSupported: false,
    };
  }

  @Post("requests")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  async submit(@Headers("x-user-id") userId: string | undefined,
    @Headers("x-motion-api-key") apiKey: string | undefined, @Body() body: unknown) {
    const key = credentials(userId, apiKey);
    const input = payloadEnvelope(body);
    const result = await providerCall(() => this.provider.submit(key, input.operation, input.payload));
    if (result.kind === "mask" || result.kind === "verification") return { kind: "data", data: result.data ?? {}, traceId: result.traceId };
    if (!result.taskId || (result.kind !== "video" && result.kind !== "image")) {
      throw new BadGatewayException({ code: "MOTION_SUBMISSION_UNKNOWN", retryable: false });
    }
    return { id: result.taskId, kind: result.kind, traceId: result.traceId, ...(result.credits === undefined ? {} : { credits: result.credits }) };
  }

  @Get("tasks/:id")
  @Header("Cache-Control", "no-store, max-age=0")
  async status(@Headers("x-user-id") userId: string | undefined,
    @Headers("x-motion-api-key") apiKey: string | undefined, @Param("id") id: string, @Query("kind") kind?: string) {
    const key = credentials(userId, apiKey);
    const media = taskKind(kind);
    const result = await providerCall(() => this.provider.status(key, media, id));
    const state = result.status === "completed" ? "succeeded" : result.status === "accepted" ? "queued"
      : result.status === "processing" ? "running" : result.status === "moderated" ? "blocked"
        : result.status === "failed" ? "failed" : "unknown";
    return { id: result.taskId ?? id, kind: media, state, traceId: result.traceId, providerStatus: result.providerStatus,
      ...(result.outputUrl ? { url: result.outputUrl } : {}) };
  }

  @Get("catalog/:kind")
  @Header("Cache-Control", "no-store, max-age=0")
  async catalog(@Headers("x-user-id") userId: string | undefined,
    @Headers("x-motion-api-key") apiKey: string | undefined, @Param("kind") kind: string, @Query("page") page?: string) {
    const key = credentials(userId, apiKey);
    if (kind !== "templates" && kind !== "speakers" && kind !== "restyles" && kind !== "balance") {
      throw new BadRequestException({ code: "MOTION_CATALOG_INVALID", message: "지원하는 목록을 선택해 주세요." });
    }
    if (page !== undefined && (!/^[1-9][0-9]{0,4}$/u.test(page) || Number(page) > 10000)) {
      throw new BadRequestException({ code: "MOTION_CATALOG_PAGE_INVALID", message: "목록 페이지를 확인해 주세요." });
    }
    const result = await providerCall(() => this.provider.catalog(key, kind, { page: page === undefined ? 1 : Number(page) }));
    return { kind, data: result.data ?? {}, traceId: result.traceId };
  }

  @Post("uploads/:kind")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  async upload(@Headers("x-user-id") userId: string | undefined,
    @Headers("x-motion-api-key") apiKey: string | undefined, @Param("kind") kind: string, @Body() body: unknown) {
    const key = credentials(userId, apiKey);
    if (kind !== "image" && kind !== "video" && kind !== "audio") {
      throw new BadRequestException({ code: "MOTION_KIND_INVALID", message: "지원하는 미디어 종류를 선택해 주세요." });
    }
    const file = decodeMotionUpload(body, kind);
    const result = await providerCall(() => this.provider.upload(key, kind === "image" ? "image" : "media", file));
    if (!result.taskId) throw new BadGatewayException({ code: "MOTION_UPLOAD_RECEIPT_INVALID", retryable: false });
    return { id: result.taskId, kind, traceId: result.traceId };
  }

  @Post("artifacts/:id")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  async artifact(@Headers("x-user-id") userId: string | undefined,
    @Headers("x-motion-api-key") apiKey: string | undefined, @Param("id") id: string,
    @Query("kind") kind: string | undefined, @Req() request: Request, @Res() response: Response) {
    const key = credentials(userId, apiKey);
    const media = taskKind(kind);
    const actor = userId?.trim() ?? "";
    if (this.downloadingUsers.has(actor) || this.downloadingUsers.size >= 2) {
      throw new HttpException({ code: "MOTION_DOWNLOAD_BUSY", message: "진행 중인 결과 저장이 끝나면 다시 확인해 주세요.", retryable: false }, HttpStatus.TOO_MANY_REQUESTS);
    }
    this.downloadingUsers.add(actor);
    const cancellation = new AbortController();
    const abortDownload = () => cancellation.abort();
    request.once("aborted", abortDownload);
    response.once("close", abortDownload);
    if (request.aborted || response.destroyed) cancellation.abort();
    try {
      const result = await providerCall(() => this.provider.status(key, media, id));
      if (result.status !== "completed" || !result.outputUrl) {
        throw new BadRequestException({ code: "MOTION_OUTPUT_NOT_READY", message: "공급자에서 완료된 결과를 먼저 확인해 주세요." });
      }
      const output = await providerCall(() => downloadMotionArtifact(result.outputUrl ?? "", media, fetch, cancellation.signal));
      response.setHeader("Content-Type", output.mime);
      response.setHeader("Content-Length", output.bytes.byteLength);
      response.setHeader("X-Content-Sha256", output.sha256);
      response.setHeader("Cache-Control", "no-store, max-age=0");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setTimeout(30_000, () => response.destroy());
      // 수신자가 읽지 않는 동안에도 다운로드 슬롯을 점유해 버퍼가 누적되지 않게 한다.
      await new Promise<void>((resolve, reject) => {
        const finish = () => { cleanup(); resolve(); };
        const fail = (error: Error) => { cleanup(); reject(error); };
        const cleanup = () => { response.off("finish", finish); response.off("close", finish); response.off("error", fail); };
        response.once("finish", finish); response.once("close", finish); response.once("error", fail);
        try { response.send(Buffer.from(output.bytes.buffer, output.bytes.byteOffset, output.bytes.byteLength)); }
        catch (error) { cleanup(); reject(error); }
      });
    } finally {
      request.off("aborted", abortDownload);
      response.off("close", abortDownload);
      this.downloadingUsers.delete(actor);
    }
  }
}

