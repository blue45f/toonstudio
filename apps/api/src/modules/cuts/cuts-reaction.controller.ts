import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Headers,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from "@nestjs/common";

import {
  CUTS_REACTION_REPOSITORY,
  type CutsReactionRepository,
} from "./cuts-reaction.repository";

const CLIP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const RATE_LIMIT = 120;
const RATE_WINDOW_MS = 10 * 60_000;
const rateBuckets = new Map<string, number[]>();

function ownerIdFromSession(raw: string | undefined): string {
  // 전역 sessionAuth가 서명 토큰·쿠키를 검증하고 헤더를 실제 사용자 ID로 치환한다.
  if (!raw?.trim()) {
    throw new UnauthorizedException("로그인하면 조회와 좋아요를 동기화할 수 있어요.");
  }
  return raw.trim();
}

function parseClipId(raw: string): string {
  const clipId = raw?.trim() ?? "";
  if (!CLIP_ID_PATTERN.test(clipId)) {
    throw new BadRequestException({
      code: "invalid_cuts_clip_id",
      message: "클립 식별자를 확인해 주세요.",
    });
  }
  return clipId;
}

function checkRateLimit(userId: string): void {
  const now = Date.now();
  const recent = (rateBuckets.get(userId) ?? []).filter(
    (at) => now - at < RATE_WINDOW_MS,
  );
  if (recent.length >= RATE_LIMIT) {
    throw new HttpException(
      { code: "cuts_reaction_rate_limited", message: "잠시 뒤에 다시 시도해 주세요." },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  recent.push(now);
  rateBuckets.set(userId, recent);
  if (rateBuckets.size > 10_000) {
    for (const key of [...rateBuckets.keys()].slice(0, 100)) rateBuckets.delete(key);
  }
}

/**
 * 컷츠 조회·좋아요 동기화. 토글이 아닌 상태 설정형이라 클라이언트 큐
 * 재전송에 멱등하다. 게스트 기록은 로그인 후 큐가 소진되며 계정에 귀속된다.
 */
@Controller("cuts")
export class CutsReactionController {
  constructor(
    @Inject(CUTS_REACTION_REPOSITORY)
    private readonly repository: CutsReactionRepository,
  ) {}

  @Get("reactions")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async reactions(
    @Headers("x-user-id") userId: string | undefined,
    @Query("ids") ids?: string,
  ) {
    const ownerId = ownerIdFromSession(userId);
    const clipIds = [...new Set((ids ?? "").split(",").map((id) => id.trim()).filter(Boolean))]
      .slice(0, 100)
      .map(parseClipId);
    return { items: await this.repository.list(ownerId, clipIds) };
  }

  @Post(":clipId/view")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async view(
    @Headers("x-user-id") userId: string | undefined,
    @Param("clipId") clipId: string,
  ) {
    const ownerId = ownerIdFromSession(userId);
    checkRateLimit(ownerId);
    return this.repository.setViewed(ownerId, parseClipId(clipId));
  }

  @Post(":clipId/like")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async like(
    @Headers("x-user-id") userId: string | undefined,
    @Param("clipId") clipId: string,
  ) {
    const ownerId = ownerIdFromSession(userId);
    checkRateLimit(ownerId);
    return this.repository.setLiked(ownerId, parseClipId(clipId), true);
  }

  @Post(":clipId/unlike")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async unlike(
    @Headers("x-user-id") userId: string | undefined,
    @Param("clipId") clipId: string,
  ) {
    const ownerId = ownerIdFromSession(userId);
    checkRateLimit(ownerId);
    return this.repository.setLiked(ownerId, parseClipId(clipId), false);
  }
}
