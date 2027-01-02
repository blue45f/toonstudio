import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { CharacterChatProfileSchema } from "@toonstudio/contracts/character-chat-profile";

import {
  ME_CHARACTER_CHAT_PROFILE_REPOSITORY,
  type MeCharacterChatProfileRepository,
} from "./me-character-chat-profile.repository";

function ownerIdFromSession(raw: string | undefined): string {
  // 전역 sessionAuth가 서명 토큰·쿠키를 검증하고 헤더를 실제 사용자 ID로 치환한다.
  if (!raw?.trim()) {
    throw new UnauthorizedException("로그인하면 캐릭터 챗 프로필을 동기화할 수 있어요.");
  }
  return raw.trim();
}

@Controller("me/character-chat-profiles")
export class MeCharacterChatProfileController {
  constructor(
    @Inject(ME_CHARACTER_CHAT_PROFILE_REPOSITORY)
    private readonly repository: MeCharacterChatProfileRepository,
  ) {}

  @Get()
  @Header("Cache-Control", "private, no-store, max-age=0")
  async list(@Headers("x-user-id") userId?: string) {
    const ownerId = ownerIdFromSession(userId);
    const [items, deletedItems] = await Promise.all([
      this.repository.list(ownerId),
      this.repository.listDeleted(ownerId),
    ]);
    return { items, deletedItems };
  }

  @Post()
  @Header("Cache-Control", "private, no-store, max-age=0")
  async save(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown) {
    const ownerId = ownerIdFromSession(userId);
    const parsed = CharacterChatProfileSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: "invalid_character_chat_profile",
        message: "캐릭터 챗 프로필 형식을 확인해 주세요.",
      });
    }
    if (parsed.data.ownerId != null && parsed.data.ownerId !== ownerId) {
      throw new ForbiddenException({
        code: "character_chat_profile_owner_changed",
        message: "로그인 계정이 변경됐어요. 프로필을 다시 열어 주세요.",
      });
    }
    // 서버 정본의 소유자는 세션 사용자로 고정한다.
    const profile = { ...parsed.data, ownerId };
    const saved = await this.repository.save(ownerId, profile);
    if (!saved) {
      throw new HttpException(
        {
          code: "character_chat_profile_limit",
          message: "동기화할 수 있는 프로필 수를 넘었어요.",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return { profile };
  }

  @Delete(":profileId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async remove(
    @Headers("x-user-id") userId: string | undefined,
    @Param("profileId") profileId: string,
  ) {
    const ownerId = ownerIdFromSession(userId);
    if (!profileId?.trim() || profileId.length > 80) {
      throw new BadRequestException({
        code: "invalid_character_chat_profile",
        message: "프로필 식별자를 확인해 주세요.",
      });
    }
    await this.repository.remove(ownerId, profileId);
    return { removed: true };
  }
}
