import {
  Body,
  Controller,
  Delete,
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
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";

import {
  DEVELOPER_API_BETA_LIMITS,
  DEVELOPER_API_BETA_SCOPES,
} from "@toonstudio/contracts/developer-api";

import { requireRecentAuthentication } from "../auth/step-up";
import { DeveloperApiKeyService } from "./developer-api-key.service";

/**
 * 개발자 API 베타 경계.
 *
 * 운영자 활성화 전에는 키 발급·목록·폐기·호출을 모두 막는다. 활성화
 * 뒤에도 베타 기간에는 읽기 전용 scope, 90일 만료, 분·일 한도와
 * 최근 본인 인증(step-up)을 유지한다. 쓰기·유료 호출은 아직 열지 않는다.
 */

export function developerApiEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.DEVELOPER_API_ENABLED === "true";
}

function requireEnabled(): void {
  if (developerApiEnabled()) return;
  throw new HttpException(
    {
      code: "developer_api_not_ready",
      message:
        "개발자 API 키 발급은 운영자 활성화가 필요한 단계예요. 아직 발급되지 않아요.",
    },
    HttpStatus.SERVICE_UNAVAILABLE,
  );
}

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new UnauthorizedException({
      code: "auth_required",
      message: "로그인이 필요해요.",
    });
  }
  return userId;
}

@Controller("developer")
export class DeveloperApiController {
  constructor(
    @Inject(DeveloperApiKeyService)
    private readonly keys: DeveloperApiKeyService = new DeveloperApiKeyService(),
  ) {}

  @Get("status")
  @Header("Cache-Control", "private, no-store, max-age=0")
  status() {
    return {
      enabled: developerApiEnabled(),
      beta: true,
      issuableScopes: [...DEVELOPER_API_BETA_SCOPES],
      limits: DEVELOPER_API_BETA_LIMITS,
    };
  }

  @Get("keys")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async listKeys(@Headers("x-user-id") userId?: string) {
    const ownerId = requireUserId(userId);
    requireEnabled();
    return this.keys.list(ownerId);
  }

  @Post("keys")
  @HttpCode(HttpStatus.CREATED)
  @Header("Cache-Control", "private, no-store, max-age=0")
  async issueKey(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    const ownerId = requireUserId(userId);
    requireEnabled();
    requireRecentAuthentication(request);
    return this.keys.issue(ownerId, body);
  }

  @Delete("keys/:keyId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async revokeKey(
    @Headers("x-user-id") userId: string | undefined,
    @Param("keyId") keyId: string,
    @Req() request: Request,
  ) {
    const ownerId = requireUserId(userId);
    requireEnabled();
    requireRecentAuthentication(request);
    return this.keys.revoke(ownerId, keyId);
  }

  @Get("profile")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async profile(@Headers("authorization") authorization?: string) {
    requireEnabled();
    const authenticated = await this.keys.authenticate({
      authorization,
      requiredScope: "profile.read",
      method: "GET",
      pathTemplate: "/developer/profile",
    });
    return {
      beta: true,
      profile: authenticated.profile,
      scopes: authenticated.scopes,
    };
  }

  @Get("usage")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async usage(@Headers("authorization") authorization?: string) {
    requireEnabled();
    const authenticated = await this.keys.authenticate({
      authorization,
      requiredScope: "profile.read",
      method: "GET",
      pathTemplate: "/developer/usage",
    });
    return {
      beta: true,
      usage: authenticated.usage,
      scopes: authenticated.scopes,
    };
  }
}

