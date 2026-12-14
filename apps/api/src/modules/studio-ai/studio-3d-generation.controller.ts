import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
  UnauthorizedException,
} from "@nestjs/common";

import {
  Studio3dGenerationService,
  validateStudio3dGenerationCreateInput,
  type Studio3dGenerationCreateInput,
} from "./studio-3d-generation.service";
import type {
  CrossMcpPipelinePlanInput,
  RightsBom3dAttestation,
  RightsBom3dAttestationInput,
  Smart3dRouteInput,
} from "./studio-3d-smart-broker";
import { Studio3dGenerationProviderError } from "./studio-3d-generation-provider";

import type { Request, Response } from "express";

function requireUserId(userId: string | undefined): string {
  if (!userId?.trim()) throw new UnauthorizedException("3D 생성 기능을 사용하려면 로그인이 필요해요.");
  return userId.trim();
}

function requireProviderApiKey(value: string | undefined): string {
  const key = value?.trim() ?? "";
  if (key.length < 12 || key.length > 4096) {
    throw new BadRequestException({
      code: "USER_PROVIDER_KEY_REQUIRED",
      message: "통합 AI 설정에서 선택한 3D 공급자의 사용자 키를 등록하세요.",
      settingsHref: "/settings/ai",
      operatorFunded: false,
    });
  }
  if (Array.from(key).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  })) {
    throw new BadRequestException("3D 공급자 키 형식을 확인해 주세요.");
  }
  return key;
}

function clientSignal(request: Request, response: Response): {
  readonly signal: AbortSignal;
  readonly dispose: () => void;
} {
  const controller = new AbortController();
  const abort = () => {
    if (!controller.signal.aborted) controller.abort();
  };
  const close = () => {
    if (!response.writableEnded) abort();
  };
  request.once("aborted", abort);
  response.once("close", close);
  if (request.aborted || response.destroyed) abort();
  return Object.freeze({
    signal: controller.signal,
    dispose: () => {
      request.off("aborted", abort);
      response.off("close", close);
    },
  });
}

async function providerCall<T>(operation: () => Promise<T>, response: Response): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (!(error instanceof Studio3dGenerationProviderError)) throw error;
    const authentication = error.responseStatus === 401 || error.responseStatus === 403 || error.code === "authentication";
    const status = authentication ? HttpStatus.BAD_REQUEST
      : error.responseStatus === 409 ? HttpStatus.CONFLICT
      : error.responseStatus === 429 || error.code === "rate-limited" ? HttpStatus.TOO_MANY_REQUESTS
      : error.responseStatus !== null && error.responseStatus >= 400 && error.responseStatus < 500 ? HttpStatus.BAD_REQUEST
      : HttpStatus.SERVICE_UNAVAILABLE;
    const retryAfterSeconds = error.retryAfterMs !== null && Number.isFinite(error.retryAfterMs) && error.retryAfterMs >= 0
      ? Math.max(1, Math.min(3_600, Math.ceil(error.retryAfterMs / 1_000))) : undefined;
    if (retryAfterSeconds !== undefined) response.setHeader("Retry-After", String(retryAfterSeconds));
    throw new HttpException({
      code: authentication ? "STUDIO_3D_PROVIDER_KEY_REQUIRED"
        : status === HttpStatus.CONFLICT ? "STUDIO_3D_PROVIDER_CONFLICT"
        : status === HttpStatus.TOO_MANY_REQUESTS ? "STUDIO_3D_PROVIDER_RATE_LIMITED" : "STUDIO_3D_PROVIDER_UNAVAILABLE",
      message: authentication ? "선택한 3D 공급자의 개인 키와 이용 권한을 확인해 주세요. 기존 작업은 다시 조회할 수 있어요."
        : status === HttpStatus.CONFLICT ? "공급자가 현재 요청을 처리할 수 없어요. 기존 작업 상태를 다시 확인해 주세요."
        : status === HttpStatus.TOO_MANY_REQUESTS ? "공급자 요청이 많아요. 잠시 후 기존 작업 상태를 다시 확인해 주세요."
        : "공급자 응답을 확인하지 못했어요. 기존 작업 상태를 다시 확인해 주세요.",
      retryable: error.retryable,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    }, status);
  }
}

@Controller("studio-ai/3d")
export class Studio3dGenerationController {
  constructor(
    @Inject(Studio3dGenerationService)
    private readonly service: Studio3dGenerationService,
  ) {}

  @Get("status")
  @Header("Cache-Control", "no-store, max-age=0")
  status(@Headers("x-studio-3d-provider-key") providerApiKey: string | undefined) {
    const status = this.service.status();
    return {
      ...status,
      configured: Boolean(providerApiKey?.trim()),
      operatorFunded: false,
      requiresUserProviderKey: true,
      settingsHref: "/settings/ai",
    };
  }

  @Get("jobs")
  @Header("Cache-Control", "no-store, max-age=0")
  async list(@Headers("x-user-id") userId: string | undefined) {
    return this.service.list(requireUserId(userId));
  }

  @Get("jobs/:jobId")
  @Header("Cache-Control", "no-store, max-age=0")
  async get(
    @Headers("x-user-id") userId: string | undefined,
    @Param("jobId") jobId: string,
  ) {
    return this.service.get(requireUserId(userId), jobId);
  }

  @Post("jobs")
  @HttpCode(HttpStatus.ACCEPTED)
  async create(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Headers("x-studio-3d-provider-key") providerApiKey: string | undefined,
    @Body() input: Studio3dGenerationCreateInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const authenticatedUserId = requireUserId(userId);
    const cleanIdempotencyKey = idempotencyKey?.trim() ?? "";
    if (!cleanIdempotencyKey || cleanIdempotencyKey.length > 200) {
      throw new BadRequestException("3D 생성 작업 식별자가 필요해요.");
    }
    const userKey = requireProviderApiKey(providerApiKey);
    const validatedInput = validateStudio3dGenerationCreateInput(input);
    const client = clientSignal(request, response);
    try {
      return await providerCall(() => this.service.create(
        authenticatedUserId,
        cleanIdempotencyKey,
        validatedInput,
        userKey,
        client.signal,
      ), response);
    } finally {
      client.dispose();
    }
  }

  @Post("jobs/:jobId/advance")
  @HttpCode(HttpStatus.OK)
  async advance(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("x-studio-3d-provider-key") providerApiKey: string | undefined,
    @Param("jobId") jobId: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const authenticatedUserId = requireUserId(userId);
    const userKey = requireProviderApiKey(providerApiKey);
    const client = clientSignal(request, response);
    try {
      return await providerCall(() => this.service.advance(
        authenticatedUserId,
        jobId,
        userKey,
        client.signal,
      ), response);
    } finally {
      client.dispose();
    }
  }

  @Post("jobs/:jobId/cancel")
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("x-studio-3d-provider-key") providerApiKey: string | undefined,
    @Param("jobId") jobId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const authenticatedUserId = requireUserId(userId);
    const userKey = requireProviderApiKey(providerApiKey);
    return providerCall(() => this.service.cancel(
      authenticatedUserId,
      jobId,
      userKey,
    ), response);
  }

  @Get("artifacts/:revisionId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async artifact(
    @Headers("x-user-id") userId: string | undefined,
    @Param("revisionId") revisionId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const artifact = await this.service.artifact(requireUserId(userId), revisionId);
    response.setHeader("Content-Type", artifact.revision.mimeType);
    response.setHeader(
      "Content-Disposition",
      `attachment; filename="${artifact.revision.modelId.replace(/[^a-z0-9_-]/giu, "_")}.glb"`,
    );
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Studio-Asset-Revision", artifact.revision.id);
    return new StreamableFile(Buffer.from(artifact.bytes));
  }

  @Get("smart-broker/presets")
  @Header("Cache-Control", "no-store, max-age=0")
  smartBrokerPresets() {
    return this.service.smartBrokerPresets();
  }

  @Post("smart-broker/plan-route")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  planSmartRoute(
    @Headers("x-user-id") userId: string | undefined,
    @Body() input: Smart3dRouteInput,
  ) {
    requireUserId(userId);
    return this.service.planSmartRoute(input);
  }

  @Post("smart-broker/plan-cross-mcp")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  planCrossMcp(
    @Headers("x-user-id") userId: string | undefined,
    @Body() input: CrossMcpPipelinePlanInput,
  ) {
    requireUserId(userId);
    return this.service.planCrossMcpPipeline(input);
  }

  @Post("rights-bom/attest")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  attestRightsBom(
    @Headers("x-user-id") userId: string | undefined,
    @Body() input: RightsBom3dAttestationInput,
  ) {
    const authenticatedUserId = requireUserId(userId);
    return this.service.attest3dRightsBom(input, authenticatedUserId);
  }

  @Post("rights-bom/verify")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  verifyRightsBom(
    @Headers("x-user-id") userId: string | undefined,
    @Body() attestation: RightsBom3dAttestation,
  ) {
    requireUserId(userId);
    return this.service.verify3dRightsBom(attestation);
  }
}
