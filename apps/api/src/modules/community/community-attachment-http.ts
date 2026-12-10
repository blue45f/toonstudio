import { BadRequestException, ForbiddenException, HttpException, Inject, Injectable, type CallHandler, type CanActivate, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import { finalize, type Observable } from "rxjs";
import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { CreateCommunityAttachmentIntentSchema } from "@toonstudio/contracts/community-attachments";

import { runCommunityAttachmentOperation } from "./community-attachment-error";
import { CommunityAttachmentService } from "./community-attachment.service";

export const CommunityAttachmentCafeParamsSchema = z.object({ slug: z.string().min(1).max(160).regex(/^[\p{L}\p{N}-]+$/u) }).strict();
export const CommunityAttachmentUploadParamsSchema = CommunityAttachmentCafeParamsSchema.extend({ attachmentId: z.string().uuid() });
export class CommunityAttachmentCafeParamsDto extends createZodDto(CommunityAttachmentCafeParamsSchema) {}
export class CommunityAttachmentUploadParamsDto extends createZodDto(CommunityAttachmentUploadParamsSchema) {}
export class CommunityAttachmentContentParamsDto extends createZodDto(z.object({ postId: z.string().uuid(), attachmentId: z.string().uuid() }).strict()) {}
export class CommunityAttachmentIntentDto extends createZodDto(CreateCommunityAttachmentIntentSchema) {}

export function requireCommunityAttachmentUser(userId: string | undefined): string {
  if (!userId) throw new ForbiddenException("로그인이 필요해요.");
  return userId;
}

@Injectable()
export class CommunityAttachmentUploadGuard implements CanActivate {
  constructor(@Inject(CommunityAttachmentService) private readonly service: CommunityAttachmentService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ params?: unknown; headers: Record<string, string | string[] | undefined> }>();
    const id = request.headers["x-user-id"];
    const userId = requireCommunityAttachmentUser(typeof id === "string" ? id : undefined);
    const params = CommunityAttachmentUploadParamsSchema.safeParse(request.params);
    if (!params.success) throw new BadRequestException({ code: "community_attachment_params_invalid" });
    await runCommunityAttachmentOperation(() => this.service.authorizeUpload(params.data.slug, userId, params.data.attachmentId));
    return true;
  }
}

/** 파일 버퍼를 만들기 전에 전체 API 프로세스의 첨부 업로드 수를 제한한다. */
@Injectable()
export class CommunityAttachmentUploadAdmissionInterceptor implements NestInterceptor {
  private active = 0;
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (this.active >= 2) throw new HttpException({ code: "community_attachment_upload_busy" }, 429);
    this.active += 1;
    try { return next.handle().pipe(finalize(() => { this.active -= 1; })); }
    catch (error) { this.active -= 1; throw error; }
  }
}
