import {
  Body,
  Controller,
  Header,
  Headers,
  HttpException,
  HttpStatus,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { z } from "zod";

/**
 * 뉴스레터 발송 릴레이 기반.
 *
 * 실발송 게이트는 기본 OFF다. 서버 구독 데이터(수신자 이메일 해석 원천),
 * 발신 도메인 인증(SPF/DKIM), 구독 해지 토큰, 발송자 본인 구독자 검증이
 * 갖춰지기 전에는 어떤 요청도 실제 메일로 나가지 않는다. 게이트가 꺼진
 * 동안에는 구조화된 503 relay_not_ready를 돌려줘 클라이언트가 일반
 * 실패와 구분해 "릴레이 준비 중"으로 정직하게 표시하게 한다.
 *
 * apiKey는 전송 전용이다. 저장하거나 로그에 남기지 않는다.
 */

const DeliverSchema = z
  .object({
    apiKey: z.string().min(1).max(512),
    authorName: z.string().trim().min(1).max(120),
    subject: z.string().trim().min(1).max(300),
    body: z.string().min(1).max(200_000),
    recipientIds: z.array(z.string().trim().min(1).max(160)).min(1).max(10_000),
    unsubscribePath: z.string().trim().min(1).max(300),
  })
  .strict();

export function newsletterRelayEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.NEWSLETTER_RELAY_ENABLED === "true";
}

@Controller("newsletter")
export class NewsletterRelayController {
  @Post("deliver")
  @Header("Cache-Control", "private, no-store, max-age=0")
  deliver(
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ): never {
    if (!userId) {
      throw new UnauthorizedException({
        code: "auth_required",
        message: "로그인이 필요해요.",
      });
    }
    const parsed = DeliverSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpException(
        {
          code: "invalid_newsletter_delivery",
          message: "발송 요청 형식을 확인해 주세요.",
        },
        HttpStatus.BAD_REQUEST,
      );
    }
    // 게이트 ON이어도 선행 조건(서버 구독·발신 도메인·해지 토큰)이
    // 코드로 강제되기 전에는 발송하지 않는다. 활성화는 별도 결정이다.
    throw new HttpException(
      {
        code: "relay_not_ready",
        message:
          "뉴스레터 발송 릴레이가 아직 준비 중이에요. 실제 메일은 나가지 않았어요.",
        relayEnabled: newsletterRelayEnabled(),
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
