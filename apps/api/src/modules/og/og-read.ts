import { HttpException } from "@nestjs/common";

import { getCatalogState } from "../../../../../packages/core/src/catalog/catalog-store";

const UNAVAILABLE_PUBLIC_STATUSES = new Set([400, 401, 403, 404, 410, 422]);

/** 저장소 장애를 미존재로 바꾸지 않고, 공개 응답에는 내부 원인을 싣지 않는다. */
export class PublicOgReadUnavailable extends Error {
  constructor() {
    super("공개 페이지 정보를 일시적으로 불러올 수 없습니다.");
    this.name = "PublicOgReadUnavailable";
  }
}

export function assertPublicOgCatalogReady(): void {
  if (getCatalogState().source === "empty") throw new PublicOgReadUnavailable();
}

export async function readPublicOgMetadata(
  reader: ((identifier: string) => unknown | Promise<unknown>) | undefined,
  identifier: string,
): Promise<unknown | null> {
  if (!reader || !identifier) return null;
  try {
    return (await reader(identifier)) ?? null;
  } catch (error) {
    // 인증·권한·존재 여부는 같은 404로 숨긴다. 예외 메시지로 공개 여부를 추측하지 않는다.
    if (error instanceof HttpException && UNAVAILABLE_PUBLIC_STATUSES.has(error.getStatus())) {
      return null;
    }
    throw new PublicOgReadUnavailable();
  }
}
