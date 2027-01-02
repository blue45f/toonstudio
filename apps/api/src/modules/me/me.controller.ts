import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";

import type { Request, Response } from "express";

import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import { requireRecentAuthentication } from "../auth/step-up";
import { clearAuthSessionCookie } from "../../session-cookie";

import { CollectionMutationDto, CollectionMutationSchema } from "./me.dto";
import { MeService } from "./me.service";

interface ReviewPayload {
  titleId?: unknown;
  rating?: unknown;
  text?: unknown;
  tags?: unknown;
  spoiler?: unknown;
}

interface ReviewLikePayload {
  reviewId?: unknown;
}

interface RatingPayload {
  titleId?: unknown;
  value?: unknown;
}

interface ReadPayload {
  titleId?: unknown;
  state?: unknown;
}

interface SubscriptionPayload {
  titleId?: unknown;
}

interface ProfilePayload {
  name?: unknown;
  bio?: unknown;
  image?: unknown;
  creatorRoleProfile?: unknown;
  regionSettings?: unknown;
}

interface MergePayload {
  ratings?: Record<string, unknown>;
  reads?: Record<string, unknown>;
  subscriptions?: Record<string, unknown>;
  reviews?: Record<string, unknown>;
  likedReviews?: Record<string, unknown>;
  collections?: unknown[];
}

function requireBodyObject<T extends object>(body: unknown): T {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestException("요청 본문(JSON 객체)이 필요해요.");
  }
  return body as T;
}

@Controller("me")
export class MeController {
  constructor(@Inject(MeService) private readonly meService: MeService) {}

  private userIdFromHeader(userId?: string) {
    if (!userId) throw new UnauthorizedException("로그인이 필요해요.");
    return userId;
  }

  @Get()
  async getMe(@Headers("x-user-id") userId?: string) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.getMe(uid);
  }

  @Patch("profile")
  async updateProfile(@Headers("x-user-id") userId: string | undefined, @Body() body: ProfilePayload) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.updateProfile(uid, requireBodyObject<ProfilePayload>(body));
  }

  @Get("account/deletion-readiness")
  async getAccountDeletionReadiness(@Headers("x-user-id") userId?: string) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.getAccountDeletionReadiness(uid);
  }

  @Delete("account")
  async deleteAccount(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const uid = this.userIdFromHeader(userId);
    // 탈퇴는 되돌리기 어려운 민감 동작이라 최근 본인 인증을 요구한다.
    requireRecentAuthentication(request);
    // 세션만으로 즉시 지우지 않는다. 화면에서 직접 입력한 확인 문구를
    // 서버에서도 검사해 우발적·자동화된 삭제를 막는다.
    const confirmation =
      body && typeof body === "object"
        ? (body as { confirmation?: unknown }).confirmation
        : undefined;
    if (confirmation !== "계정 삭제" && confirmation !== "DELETE ACCOUNT") {
      throw new BadRequestException({
        code: "delete_confirmation_required",
        message: "확인 문구를 정확히 입력해 주세요.",
      });
    }
    const result = await this.meService.deleteAccount(uid);
    // 삭제 응답에서 바로 세션 쿠키를 지운다. 웹의 후속 로그아웃이
    // 실패해도 무효 쿠키가 남지 않는다.
    clearAuthSessionCookie(response);
    return result;
  }

  @Post("review")
  async upsertReview(@Headers("x-user-id") userId: string | undefined, @Body() body: ReviewPayload) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.upsertReview(uid, requireBodyObject<ReviewPayload>(body));
  }

  @Delete("review")
  async deleteReview(@Headers("x-user-id") userId: string | undefined, @Body() body: ReviewPayload) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.deleteReview(uid, requireBodyObject<ReviewPayload>(body));
  }

  @Post("review-like")
  async toggleReviewLike(@Headers("x-user-id") userId: string | undefined, @Body() body: ReviewLikePayload) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.toggleReviewLike(uid, requireBodyObject<ReviewLikePayload>(body));
  }

  @Post("rating")
  async upsertRating(@Headers("x-user-id") userId: string | undefined, @Body() body: RatingPayload) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.upsertRating(uid, requireBodyObject<RatingPayload>(body));
  }

  @Post("read")
  async upsertRead(@Headers("x-user-id") userId: string | undefined, @Body() body: ReadPayload) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.upsertRead(uid, requireBodyObject<ReadPayload>(body));
  }

  @Post("subscription")
  async toggleSubscription(@Headers("x-user-id") userId: string | undefined, @Body() body: SubscriptionPayload) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.toggleSubscription(uid, requireBodyObject<SubscriptionPayload>(body));
  }

  @Post("collection")
  async updateCollection(
    @Headers("x-user-id") userId: string | undefined,
    @Body(new ZodValidationPipe(CollectionMutationDto)) body: CollectionMutationDto
  ) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.updateCollection(uid, CollectionMutationSchema.parse(body));
  }

  @Post("merge")
  async mergeMe(@Headers("x-user-id") userId: string | undefined, @Body() body: MergePayload) {
    const uid = this.userIdFromHeader(userId);
    return this.meService.merge(uid, requireBodyObject<MergePayload>(body));
  }
}
