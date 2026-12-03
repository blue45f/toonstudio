import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Res,
} from "@nestjs/common";

import { applyAuthSessionCookie } from "../../session-cookie";
import { webAppBaseUrl } from "../../server/oauth";
import { EducationLtiService } from "./education-lti.service";

import type { Response } from "express";

/**
 * 교육 LTI 1.3 컨트롤러.
 *
 * 런치 POST는 LMS에서 보내는 크로스 사이트 form_post다. 세션 쿠키는
 * SameSite=Lax라 따라오지 않으므로 CSRF 미들웨어의 익명 비인증
 * 경로로 통과하고, 런치 자체의 HMAC 서명 state + id_token nonce가
 * CSRF·재전송 방지를 맡는다. id_token 원문은 저장하지 않는다.
 */
@Controller()
export class EducationLtiController {
  constructor(
    @Inject(EducationLtiService)
    private readonly lti: EducationLtiService,
  ) {}

  @Get("education/lti/jwks")
  @Header("Cache-Control", "public, max-age=3600")
  getToolJwks(@Res() response: Response) {
    const jwks = this.lti.getToolJwks();
    if (!jwks) {
      return response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        error: "Service Unavailable",
        message: "LTI 도구 키가 설정되지 않았어요.",
      });
    }
    return response.json(jwks);
  }

  @Post("education/institutions/:institutionId/lti-platforms")
  registerPlatform(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
    @Body() body: unknown,
  ) {
    return this.lti.registerPlatform(userId, institutionId, body);
  }

  @Get("education/institutions/:institutionId/lti-platforms")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listPlatforms(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
  ) {
    return this.lti.listPlatforms(userId, institutionId);
  }

  @Delete("education/lti-platforms/:platformId")
  deletePlatform(
    @Headers("x-user-id") userId: string | undefined,
    @Param("platformId") platformId: string,
  ) {
    return this.lti.deletePlatform(userId, platformId);
  }

  @Get("education/lti/platforms/:platformId/login")
  async startLogin(
    @Param("platformId") platformId: string,
    @Query("login_hint") loginHint: unknown,
    @Res() response: Response,
  ) {
    const web = webAppBaseUrl();
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(platformId) || platformId.length > 160) {
      return response.redirect(`${web}/learn/classroom?lti=failed`);
    }
    let started;
    try {
      started = await this.lti.buildLoginStart(
        platformId,
        typeof loginHint === "string" && loginHint.length > 0 ? loginHint : null,
      );
    } catch {
      return response.redirect(`${web}/learn/classroom?lti=failed`);
    }
    return response.redirect(started.authorizeUrl);
  }

  @Post("education/lti/launch")
  @HttpCode(HttpStatus.OK)
  async launch(@Body() body: Record<string, unknown>, @Res() response: Response) {
    const web = webAppBaseUrl();
    const fail = () => response.redirect(`${web}/learn/classroom?lti=failed`);
    const idToken = body.id_token;
    const state = body.state;
    if (typeof idToken !== "string" || typeof state !== "string") return fail();
    let result;
    try {
      result = await this.lti.completeLaunch({ idToken, state });
    } catch {
      return fail();
    }
    const token = this.lti.signLaunchSession(result.userId, result.sessionVersion);
    applyAuthSessionCookie(response, token);
    return response.redirect(result.redirectUrl);
  }

  @Get("education/lti/launches/:launchId/deep-linking")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getDeepLinkingLaunch(
    @Headers("x-user-id") userId: string | undefined,
    @Param("launchId") launchId: string,
  ) {
    return this.lti.getDeepLinkingLaunch(userId, launchId);
  }

  @Post("education/lti/launches/:launchId/deep-linking/response")
  createDeepLinkingResponse(
    @Headers("x-user-id") userId: string | undefined,
    @Param("launchId") launchId: string,
    @Body() body: unknown,
  ) {
    return this.lti.createDeepLinkingResponse(userId, launchId, body);
  }

  @Post("education/submissions/:submissionId/lti-score")
  postSubmissionScore(
    @Headers("x-user-id") userId: string | undefined,
    @Param("submissionId") submissionId: string,
  ) {
    return this.lti.postSubmissionScore(userId, submissionId);
  }
}
