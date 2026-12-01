import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Header, Headers, Inject,
  Logger, Param, Patch, Post, Query, Req, Res,
} from "@nestjs/common";
import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import { LocalAuthRateLimiter } from "../auth/auth-rate-limit";
import { signSession } from "../../server/session";
import { normalizeSessionVersion } from "../../server/user-lifecycle";
import { webAppBaseUrl } from "../../server/oauth";
import {
  resolveSessionCookieName, resolveSessionCookieOptions,
} from "../../session-cookie";
import {
  CreateOrganizationSsoProviderDto, DiscoverOrganizationSsoDto, OrganizationSsoOrganizationParamsDto,
  OrganizationSsoParamsDto, RevokeOrganizationSsoMemberDto, UpdateOrganizationSsoProviderDto,
} from "./organization-sso.dto";
import {
  OrganizationSsoLoginError, OrganizationSsoRepository,
} from "./organization-sso.repository";
import {
  resolveSsoCookieClearOptions, resolveSsoNonceCookieOptions, resolveSsoStateCookieOptions,
  resolveSsoVerifierCookieOptions, ssoNonceCookieName, ssoStateCookieName, ssoVerifierCookieName,
} from "./organization-sso-state";
import type { Request, Response } from "express";

function actor(value: string | undefined): string {
  if (!value) throw new ForbiddenException("로그인이 필요해요.");
  return value;
}

/** IdP에 등록할 콜백 URL. OAuth와 같은 OAUTH_REDIRECT_BASE_URL을 쓴다. */
export function ssoCallbackUrl(providerId: string): string {
  const base = (process.env.OAUTH_REDIRECT_BASE_URL ?? "http://localhost:4001").replace(/\/$/, "");
  return `${base}/api/auth/sso/${encodeURIComponent(providerId)}/callback`;
}

function resolveCookieValue(cookie: string | undefined, name: string): string | null {
  if (!cookie) return null;
  const prefix = `${name}=`;
  for (const part of cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
  }
  return null;
}

const SSO_RATE_LIMIT_WINDOW_MS = 10 * 60_000;
const SSO_RATE_LIMIT_MAX_REQUESTS = 30;

/**
 * 조직 SSO 관리(제공자 설정·구성원 연결 해제)와 SSO 로그인(시작·콜백).
 * 설정은 대표·운영 관리자만 바꿀 수 있고, client_secret 원문은 어떤 응답에도
 * 내보내지 않는다. 로그인 흐름은 OIDC 인가 코드 + PKCE + 서명 state + nonce다.
 */
@Controller()
export class OrganizationSsoController {
  private readonly logger = new Logger(OrganizationSsoController.name);
  private readonly rateLimiter = new LocalAuthRateLimiter();

  constructor(
    @Inject(OrganizationSsoRepository) private readonly repository: OrganizationSsoRepository,
  ) {}

  private enforceRateLimit(identity: string): boolean {
    const decision = this.rateLimiter.consume(identity, SSO_RATE_LIMIT_MAX_REQUESTS, SSO_RATE_LIMIT_WINDOW_MS);
    return decision.status !== "rate-limited" && decision.status !== "saturated";
  }

  @Get("/production/organizations/:organizationId/sso/providers")
  @Header("Cache-Control", "private, no-store")
  listProviders(
    @Param(new ZodValidationPipe(OrganizationSsoOrganizationParamsDto)) params: OrganizationSsoOrganizationParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.repository.listProviders(actor(userId), params.organizationId);
  }

  @Post("/production/organizations/:organizationId/sso/providers")
  @Header("Cache-Control", "private, no-store")
  createProvider(
    @Param(new ZodValidationPipe(OrganizationSsoOrganizationParamsDto)) params: OrganizationSsoOrganizationParamsDto,
    @Body(new ZodValidationPipe(CreateOrganizationSsoProviderDto)) body: CreateOrganizationSsoProviderDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.repository.createProvider(actor(userId), params.organizationId, body);
  }

  @Get("/production/organizations/:organizationId/sso/providers/:providerId")
  @Header("Cache-Control", "private, no-store")
  getProvider(
    @Param(new ZodValidationPipe(OrganizationSsoParamsDto)) params: OrganizationSsoParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.repository.getProvider(actor(userId), params.organizationId, params.providerId);
  }

  @Patch("/production/organizations/:organizationId/sso/providers/:providerId")
  @Header("Cache-Control", "private, no-store")
  updateProvider(
    @Param(new ZodValidationPipe(OrganizationSsoParamsDto)) params: OrganizationSsoParamsDto,
    @Body(new ZodValidationPipe(UpdateOrganizationSsoProviderDto)) body: UpdateOrganizationSsoProviderDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.repository.updateProvider(actor(userId), params.organizationId, params.providerId, body);
  }

  @Delete("/production/organizations/:organizationId/sso/providers/:providerId")
  @Header("Cache-Control", "private, no-store")
  deleteProvider(
    @Param(new ZodValidationPipe(OrganizationSsoParamsDto)) params: OrganizationSsoParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.repository.deleteProvider(actor(userId), params.organizationId, params.providerId);
  }

  @Post("/production/organizations/:organizationId/sso/revoke-member")
  @Header("Cache-Control", "private, no-store")
  revokeMember(
    @Param(new ZodValidationPipe(OrganizationSsoOrganizationParamsDto)) params: OrganizationSsoOrganizationParamsDto,
    @Body(new ZodValidationPipe(RevokeOrganizationSsoMemberDto)) body: RevokeOrganizationSsoMemberDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.repository.revokeMemberSsoLinks(actor(userId), params.organizationId, body.userId);
  }

  @Get("/auth/sso/discover")
  @Header("Cache-Control", "private, no-store")
  discover(@Query(new ZodValidationPipe(DiscoverOrganizationSsoDto)) query: DiscoverOrganizationSsoDto) {
    if (!this.enforceRateLimit(`sso-discover:${query.email}`)) {
      throw new BadRequestException("요청이 너무 많아요. 잠시 후 다시 시도해 주세요.");
    }
    return this.repository.discoverByEmail(query.email);
  }

  @Get("/auth/sso/:providerId/start")
  async startLogin(@Param("providerId") providerId: string, @Res() response: Response) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(providerId) || providerId.length > 160) {
      return response.redirect(`${webAppBaseUrl()}/auth/callback#error=sso_unavailable`);
    }
    if (!this.enforceRateLimit(`sso-start:${providerId}`)) {
      return response.redirect(`${webAppBaseUrl()}/auth/callback#error=sso_rate_limited`);
    }
    let started;
    try {
      started = await this.repository.buildLoginStart(providerId, ssoCallbackUrl(providerId));
    } catch (error: unknown) {
      this.logger.warn({ event: "auth.sso.start_failed", reason: error instanceof OrganizationSsoLoginError ? error.code : "unexpected" });
      return response.redirect(`${webAppBaseUrl()}/auth/callback#error=sso_unavailable`);
    }
    response.cookie(ssoStateCookieName(), started.state, resolveSsoStateCookieOptions());
    response.cookie(ssoNonceCookieName(), started.nonce, resolveSsoNonceCookieOptions());
    response.cookie(ssoVerifierCookieName(), started.codeVerifier, resolveSsoVerifierCookieOptions());
    return response.redirect(started.authorizeUrl);
  }

  @Get("/auth/sso/:providerId/callback")
  async callback(
    @Param("providerId") providerId: string,
    @Query("code") code: unknown,
    @Query("state") state: unknown,
    @Query("error") error: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const web = webAppBaseUrl();
    const fail = (codeValue: string) => response.redirect(`${web}/auth/callback#error=${encodeURIComponent(codeValue)}`);
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(providerId) || providerId.length > 160) {
      return fail("sso_unavailable");
    }
    if (!this.enforceRateLimit(`sso-callback:${providerId}`)) {
      return fail("sso_rate_limited");
    }
    const clearFlowCookies = () => {
      response.clearCookie(ssoStateCookieName(), resolveSsoCookieClearOptions());
      response.clearCookie(ssoNonceCookieName(), resolveSsoCookieClearOptions());
      response.clearCookie(ssoVerifierCookieName(), resolveSsoCookieClearOptions());
    };
    if (error !== undefined) {
      clearFlowCookies();
      const errorCode = typeof error === "string" && /^[A-Za-z0-9._-]{1,80}$/u.test(error) ? error : "provider_error";
      return fail(`sso_${errorCode}`);
    }
    if (typeof code !== "string" || code.length === 0 || code.length > 8192) {
      clearFlowCookies();
      return fail("sso_no_code");
    }
    const expectedState = resolveCookieValue(request.headers.cookie, ssoStateCookieName());
    const nonce = resolveCookieValue(request.headers.cookie, ssoNonceCookieName());
    const codeVerifier = resolveCookieValue(request.headers.cookie, ssoVerifierCookieName());
    clearFlowCookies();
    if (!expectedState || !nonce || !codeVerifier) {
      return fail("sso_bad_state");
    }
    try {
      const user = await this.repository.completeLogin(providerId, {
        code,
        state: typeof state === "string" ? state : "",
        expectedState,
        nonce,
        codeVerifier,
        redirectUri: ssoCallbackUrl(providerId),
      });
      const token = signSession(user.userId, normalizeSessionVersion(user.sessionVersion));
      response.cookie(resolveSessionCookieName(), token, resolveSessionCookieOptions());
      return response.redirect(`${web}/auth/callback#session=1`);
    } catch (caught: unknown) {
      if (caught instanceof OrganizationSsoLoginError) {
        this.logger.warn({ event: "auth.sso.login_failed", reason: caught.code });
        return fail(`sso_${caught.code}`);
      }
      this.logger.error({ event: "auth.sso.login_failed", reason: "unexpected" });
      return fail("sso_failed");
    }
  }
}
