import { BookOpen, PenLine } from "lucide-react";
import { useState } from "react";

import { cn } from "@/shared/lib/utils";

export type PublishingEmptyArtKind = "storyboard" | "publish";

const PUBLISHING_EMPTY_ART: Readonly<Record<PublishingEmptyArtKind, string>> = {
  storyboard: "/brand/atelier-editorial/atelier-spot-empty-storyboard.webp",
  publish: "/brand/atelier-editorial/atelier-spot-empty-publish.webp",
};

const PUBLISHING_EMPTY_ART_DIMENSIONS = Object.freeze({
  width: 1280,
  height: 720,
});

/**
 * 콘티·출판 빈 화면과 시작 안내에 쓰는 16:9 수채 잉크 삽화 프레임.
 * 이미지 로드 실패나 0px 디코드 시 아이콘 폴백으로 전환해 깨진 이미지를 남기지 않는다.
 */
export function PublishingEmptyArt({
  kind,
  className,
}: {
  readonly kind: PublishingEmptyArtKind;
  readonly className?: string;
}) {
  const src = PUBLISHING_EMPTY_ART[kind];
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const FallbackIcon = kind === "storyboard" ? PenLine : BookOpen;

  if (failedSrc === src) {
    return (
      <span
        aria-hidden="true"
        data-publishing-empty-art-fallback={kind}
        className="inline-grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-accent"
      >
        <FallbackIcon size={20} aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width={PUBLISHING_EMPTY_ART_DIMENSIONS.width}
      height={PUBLISHING_EMPTY_ART_DIMENSIONS.height}
      loading="lazy"
      decoding="async"
      onError={() => setFailedSrc(src)}
      onLoad={(event) => {
        if (event.currentTarget.naturalWidth === 0) {
          setFailedSrc(src);
        }
      }}
      className={cn(
        "aspect-video w-full rounded-xl object-cover outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10",
        className,
      )}
    />
  );
}
