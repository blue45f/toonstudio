import { BadRequestException, Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Inject, Param, Post, Query } from "@nestjs/common";
import { parseClassroomConversationCreateInput, parseClassroomConversationReviewInput } from "@toonstudio/contracts/classroom-conversation";

import { EducationConversationService } from "./education-conversation.service";

@Controller("education/classes/:classId/conversations")
export class EducationConversationController {
  constructor(@Inject(EducationConversationService) private readonly conversations: EducationConversationService) {}

  @Post()
  @Header("Cache-Control", "private, no-store, max-age=0")
  create(@Headers("x-user-id") userId: string | undefined, @Param("classId") classId: string, @Body() body: unknown) {
    const input = parseClassroomConversationCreateInput(body);
    if (!input.ok) throw new BadRequestException(input.error);
    return this.conversations.create(userId, classId, input.value);
  }

  @Get()
  @Header("Cache-Control", "private, no-store, max-age=0")
  list(@Headers("x-user-id") userId: string | undefined, @Param("classId") classId: string, @Query("cursor") cursor?: string) {
    return this.conversations.list(userId, classId, cursor);
  }

  @Get(":id")
  @Header("Cache-Control", "private, no-store, max-age=0")
  get(@Headers("x-user-id") userId: string | undefined, @Param("classId") classId: string, @Param("id") id: string) {
    return this.conversations.get(userId, classId, id);
  }

  @Post(":id/review")
  @Header("Cache-Control", "private, no-store, max-age=0")
  @HttpCode(HttpStatus.OK)
  review(@Headers("x-user-id") userId: string | undefined, @Param("classId") classId: string, @Param("id") id: string, @Body() body: unknown) {
    const input = parseClassroomConversationReviewInput(body);
    if (!input.ok) throw new BadRequestException(input.error);
    return this.conversations.review(userId, classId, id, input.value);
  }

  @Post(":id/revoke")
  @Header("Cache-Control", "private, no-store, max-age=0")
  @HttpCode(HttpStatus.OK)
  revoke(@Headers("x-user-id") userId: string | undefined, @Param("classId") classId: string, @Param("id") id: string, @Body() body: unknown) {
    if (typeof body !== "object" || body === null || Array.isArray(body) || Object.keys(body).length !== 0) {
      throw new BadRequestException("철회 요청에는 다른 사용자의 정보나 대화 내용을 넣을 수 없어요.");
    }
    return this.conversations.revoke(userId, classId, id);
  }
}
