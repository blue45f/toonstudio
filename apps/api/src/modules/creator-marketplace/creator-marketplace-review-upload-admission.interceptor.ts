import { HttpException, Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import { finalize, type Observable } from "rxjs";

export const MARKETPLACE_REVIEW_UPLOAD_CONCURRENCY = 4;

/** 인증/소유권 guard 뒤, Multer보다 먼저 파일 버퍼·디코더 동시 사용량을 제한한다. */
@Injectable()
export class MarketplaceReviewUploadAdmissionInterceptor implements NestInterceptor {
  private active = 0;

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (this.active >= MARKETPLACE_REVIEW_UPLOAD_CONCURRENCY) {
      throw new HttpException({ code: "review_attachment_upload_busy" }, 429);
    }
    this.active += 1;
    try {
      return next.handle().pipe(finalize(() => { this.active -= 1; }));
    } catch (error) {
      this.active -= 1;
      throw error;
    }
  }
}
