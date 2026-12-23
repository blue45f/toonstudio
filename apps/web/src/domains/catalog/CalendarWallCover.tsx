import { useState } from "react";

import { EditorialCoverMotif } from "@/shared/components/editorial-cover-motif";
import { isRenderableCoverUrl } from "@/shared/lib/cover-proxy";

/** 요일 벽의 작은 표지. 그림이 없거나 불러오지 못하면 장르 무늬를 그린다. */
export function CalendarWallCover({ src, genres }: {
  readonly src?: string | null;
  readonly genres?: readonly string[];
}) {
  // 실패한 주소를 기억해, 다른 표지로 바뀌면 다시 불러온다.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || src === failedSrc || !isRenderableCoverUrl(src)) {
    return <EditorialCoverMotif genres={genres} className="size-full text-fg-3" />;
  }
  return <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailedSrc(src)} className="size-full object-cover" />;
}
