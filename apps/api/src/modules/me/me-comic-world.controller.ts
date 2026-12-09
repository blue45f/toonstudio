import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header,
  Headers, Inject, Put, UnauthorizedException,
} from "@nestjs/common";
import { SaveStudioComicWorldSchema } from "@toonstudio/contracts/studio-comic-world";

import { ComicWorldDocumentValidationError } from "./me-comic-world-normalize";
import { ME_COMIC_WORLD_REPOSITORY, type MeComicWorldRepository } from "./me-comic-world.repository";

function ownerIdFromSession(raw: string | undefined): string {
  // 전역 sessionAuth가 서명 토큰·쿠키를 검증한 뒤 전달한 계정만 사용한다.
  if (!raw?.trim()) throw new UnauthorizedException("로그인하면 세계관 자료실을 동기화할 수 있어요.");
  return raw.trim();
}

@Controller("me/comic-world")
export class MeComicWorldController {
  constructor(@Inject(ME_COMIC_WORLD_REPOSITORY) private readonly repository: MeComicWorldRepository) {}

  @Get()
  @Header("Cache-Control", "private, no-store, max-age=0")
  get(@Headers("x-user-id") userId?: string) {
    return this.repository.get(ownerIdFromSession(userId));
  }

  @Put()
  @Header("Cache-Control", "private, no-store, max-age=0")
  async save(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown) {
    const ownerId = ownerIdFromSession(userId);
    const parsed = SaveStudioComicWorldSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: "invalid_world_document", message: "세계관 자료실의 형식·권리 설정·이미지 크기를 확인해 주세요. 임시 blob 주소는 동기화할 수 없어요." });
    }
    if (parsed.data.expectedOwnerId !== ownerId) {
      throw new ForbiddenException({ code: "world_owner_changed", message: "로그인 계정이 변경됐어요. 자료실을 다시 열어 주세요." });
    }
    let saved;
    try {
      saved = await this.repository.save(ownerId, parsed.data.baseRevision, parsed.data.document);
    } catch (error) {
      if (error instanceof ComicWorldDocumentValidationError) {
        throw new BadRequestException({ code: "invalid_world_document", message: error.message });
      }
      throw error;
    }
    if (saved) return saved;
    throw new ConflictException({
      code: "world_revision_conflict", message: "다른 화면에서 세계관 자료실이 변경됐어요. 보관할 버전을 선택해 주세요.",
      latest: await this.repository.get(ownerId),
    });
  }
}
