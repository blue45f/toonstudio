import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header,
  Headers, Inject, Put, UnauthorizedException,
} from "@nestjs/common";
import { SaveCharacterCanonSchema } from "@toonstudio/contracts/studio-character-canon";

import { ME_CHARACTER_CANON_REPOSITORY, type MeCharacterCanonRepository } from "./me-character-canon.repository";

function ownerIdFromSession(raw: string | undefined): string {
  // 전역 sessionAuth가 서명 토큰·쿠키를 검증하고 헤더를 실제 사용자 ID로 치환한다.
  if (!raw?.trim()) throw new UnauthorizedException("로그인하면 캐릭터 자료실을 동기화할 수 있어요.");
  return raw.trim();
}

@Controller("me/canon-characters")
export class MeCharacterCanonController {
  constructor(
    @Inject(ME_CHARACTER_CANON_REPOSITORY) private readonly repository: MeCharacterCanonRepository,
  ) {}

  @Get()
  @Header("Cache-Control", "private, no-store, max-age=0")
  get(@Headers("x-user-id") userId?: string) {
    return this.repository.get(ownerIdFromSession(userId));
  }

  @Put()
  @Header("Cache-Control", "private, no-store, max-age=0")
  async save(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown) {
    const ownerId = ownerIdFromSession(userId);
    const parsed = SaveCharacterCanonSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: "invalid_canon_document",
        message: "캐릭터 자료실 형식이나 이미지 크기를 확인해 주세요. 임시 blob 주소는 동기화할 수 없어요.",
      });
    }
    if (parsed.data.expectedOwnerId !== ownerId) {
      throw new ForbiddenException({ code: "canon_owner_changed", message: "로그인 계정이 변경됐어요. 자료실을 다시 열어 주세요." });
    }
    const saved = await this.repository.save(ownerId, parsed.data.baseRevision, parsed.data.document);
    if (saved) return saved;
    throw new ConflictException({
      code: "canon_revision_conflict",
      message: "다른 화면에서 캐릭터 자료실이 변경됐어요. 보관할 버전을 선택해 주세요.",
      latest: await this.repository.get(ownerId),
    });
  }
}
