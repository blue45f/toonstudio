import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { z } from "zod";

import {
  countMyNewsletterSubscribers,
  listMyNewsletterSubscriptions,
  NewsletterAuthorNotFoundError,
  NewsletterSubscriptionUnavailableError,
  subscribeToNewsletter,
  unsubscribeFromNewsletter,
  updateNewsletterCadence,
} from "./newsletter-subscription.service";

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

const SubscribeSchema = z
  .object({
    authorId: z.string().trim().min(1).max(160),
    cadence: z.enum(["weekly", "instant"]).optional(),
  })
  .strict();

const CadenceSchema = z
  .object({ cadence: z.enum(["weekly", "instant"]) })
  .strict();

const UnsubscribeSchema = z
  .object({ token: z.string().trim().min(16).max(200) })
  .strict();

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

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new UnauthorizedException({
      code: "auth_required",
      message: "로그인이 필요해요.",
    });
  }
  return userId;
}

function subscriptionUnavailable(): HttpException {
  return new HttpException(
    {
      code: "newsletter_subscription_unavailable",
      message: "구독 기록을 아직 저장할 수 없어요. 잠시 뒤 다시 시도해 주세요.",
    },
    HttpStatus.SERVICE_UNAVAILABLE,
  );
}

/**
 * 서버 구독 기록 경계. 구독·해지는 메일을 보내지 않으며, 발송 릴레이
 * 게이트와 독립적으로 동작한다.
 */
@Controller("newsletter")
export class NewsletterSubscriptionController {
  @Post("subscriptions")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async subscribe(@Body() body: unknown, @Headers("x-user-id") userId?: string) {
    const subscriberId = requireUserId(userId);
    const parsed = SubscribeSchema.safeParse(body);
    if (!parsed.success || parsed.data.authorId === subscriberId) {
      throw new HttpException(
        {
          code: "invalid_newsletter_subscription",
          message: "구독할 작가를 확인해 주세요.",
        },
        HttpStatus.BAD_REQUEST,
      );
    }
    try {
      const result = await subscribeToNewsletter({
        authorId: parsed.data.authorId,
        subscriberId,
        cadence: parsed.data.cadence,
      });
      return {
        subscription: result.subscription,
        unsubscribeToken: result.unsubscribeToken,
        delivery: "not_sent" as const,
      };
    } catch (error) {
      if (error instanceof NewsletterAuthorNotFoundError) {
        throw new HttpException(
          {
            code: "newsletter_author_not_found",
            message: "구독할 작가를 찾을 수 없어요.",
          },
          HttpStatus.NOT_FOUND,
        );
      }
      if (error instanceof NewsletterSubscriptionUnavailableError) {
        throw subscriptionUnavailable();
      }
      throw error;
    }
  }

  @Get("subscriptions/mine")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async mine(@Headers("x-user-id") userId?: string) {
    const subscriberId = requireUserId(userId);
    return { items: await listMyNewsletterSubscriptions(subscriberId) };
  }

  @Patch("subscriptions/:authorId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async updateCadence(
    @Param("authorId") authorId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    const subscriberId = requireUserId(userId);
    const parsed = CadenceSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpException(
        {
          code: "invalid_newsletter_cadence",
          message: "발송 주기를 확인해 주세요.",
        },
        HttpStatus.BAD_REQUEST,
      );
    }
    try {
      const subscription = await updateNewsletterCadence({
        authorId,
        subscriberId,
        cadence: parsed.data.cadence,
      });
      if (!subscription) {
        throw new HttpException(
          {
            code: "newsletter_subscription_not_found",
            message: "활성 구독을 찾을 수 없어요.",
          },
          HttpStatus.NOT_FOUND,
        );
      }
      return { subscription };
    } catch (error) {
      if (error instanceof NewsletterSubscriptionUnavailableError) {
        throw subscriptionUnavailable();
      }
      throw error;
    }
  }

  /** 작가 본인의 활성 서버 구독자 수. 구독자 목록·이메일은 돌려주지 않는다. */
  @Get("subscribers/count")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async subscriberCount(@Headers("x-user-id") userId?: string) {
    const authorId = requireUserId(userId);
    try {
      return { subscriberCount: await countMyNewsletterSubscribers(authorId) };
    } catch (error) {
      if (error instanceof NewsletterSubscriptionUnavailableError) {
        throw subscriptionUnavailable();
      }
      throw error;
    }
  }

  @Delete("subscriptions/:authorId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async unsubscribeMine(
    @Param("authorId") authorId: string,
    @Headers("x-user-id") userId?: string,
  ) {
    const subscriberId = requireUserId(userId);
    const changed = await unsubscribeFromNewsletter({ authorId, subscriberId });
    return { unsubscribed: changed };
  }

  @Post("unsubscribe")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async unsubscribeByToken(@Body() body: unknown) {
    const parsed = UnsubscribeSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpException(
        {
          code: "invalid_unsubscribe_token",
          message: "구독 해지 링크를 확인해 주세요.",
        },
        HttpStatus.BAD_REQUEST,
      );
    }
    const changed = await unsubscribeFromNewsletter({
      unsubscribeToken: parsed.data.token,
    });
    return { unsubscribed: changed };
  }
}
