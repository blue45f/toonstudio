import {
  Controller,
  Get,
  Header,
  Headers,
  HttpException,
  HttpStatus,
  Post,
  UnauthorizedException,
} from "@nestjs/common";

import {
  DEVELOPER_API_BETA_LIMITS,
  DEVELOPER_API_BETA_SCOPES,
} from "@toonstudio/contracts/developer-api";

/**
 * 개발자 API 기반 게이트 (베타, 미개방).
 *
 * 키 발급은 운영자 활성화 전까지 503으로 막는다. 활성화 뒤에도 베타
 * 기간에는 읽기 전용 scope와 보수적 한도, 견적·승인 게이트를 유지하고
 * 화면의 베타 표기를 지우지 않는다.
 */

export function developerApiEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.DEVELOPER_API_ENABLED === "true";
}

@Controller("developer")
export class DeveloperApiController {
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

  @Post("keys")
  @Header("Cache-Control", "private, no-store, max-age=0")
  issueKey(@Headers("x-user-id") userId?: string): never {
    if (!userId) {
      throw new UnauthorizedException({
        code: "auth_required",
        message: "로그인이 필요해요.",
      });
    }
    throw new HttpException(
      {
        code: "developer_api_not_ready",
        message:
          "개발자 API 키 발급은 운영자 활성화가 필요한 단계예요. 아직 발급되지 않아요.",
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
