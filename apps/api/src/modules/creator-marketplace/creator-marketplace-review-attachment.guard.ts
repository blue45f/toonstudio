import { BadRequestException, ForbiddenException, Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";

import { runMarketplaceReviewPhotoOperation } from "./creator-marketplace-review-attachment-error";
import { MarketplaceReviewAttachmentParamsSchema } from "./creator-marketplace-review-attachment.dto";
import { CreatorMarketplaceReviewAttachmentService } from "./creator-marketplace-review-attachment.service";

@Injectable()
export class MarketplaceReviewAttachmentUploadGuard implements CanActivate {
  constructor(
    @Inject(CreatorMarketplaceReviewAttachmentService)
    private readonly service: CreatorMarketplaceReviewAttachmentService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      params?: unknown;
      headers: Record<string, string | string[] | undefined>;
    }>();
    const userId = request.headers["x-user-id"];
    if (typeof userId !== "string" || !userId) throw new ForbiddenException("로그인이 필요해요.");
    const params = MarketplaceReviewAttachmentParamsSchema.safeParse(request.params);
    if (!params.success) throw new BadRequestException({ code: "review_attachment_params_invalid" });
    await runMarketplaceReviewPhotoOperation(() => this.service.authorizeUpload(params.data.id, userId, params.data.attachmentId));
    return true;
  }
}
