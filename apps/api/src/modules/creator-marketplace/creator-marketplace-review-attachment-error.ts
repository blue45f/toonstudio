import { HttpException, ServiceUnavailableException } from "@nestjs/common";

/** 사진 저장소/원장의 내부 오류·SQL·locator는 공개 응답으로 보내지 않는다. */
export async function runMarketplaceReviewPhotoOperation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    throw new ServiceUnavailableException({ code: "review_photos_unavailable" });
  }
}
