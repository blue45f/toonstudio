import { useState, type CSSProperties } from "react";

import { cn } from "@/shared/lib/utils";

/** 섹션 키 비주얼 — 가로 배너 비율·초점·안전 폴백을 일관되게 보장하는 공통 일러스트 컴포넌트.
 *  기본은 장식용(alt="")이며, 의미를 전달해야 할 때만 alt를 전달한다. */
interface SectionArtAsset {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly objectPosition: string;
}

const SECTION_ART_ASSETS = {
  explore: {
    src: "/images/section-explore.webp",
    width: 1280,
    height: 720,
    objectPosition: "58% 55%",
  },
  market: {
    src: "/images/section-market.webp",
    width: 1280,
    height: 720,
    objectPosition: "50% 56%",
  },
  learn: {
    src: "/images/section-learn.webp",
    width: 1280,
    height: 720,
    objectPosition: "54% 55%",
  },
  community: {
    src: "/images/section-community.webp",
    width: 1280,
    height: 720,
    objectPosition: "50% 56%",
  },
  fortune: {
    src: "/images/section-fortune.webp",
    width: 1280,
    height: 720,
    objectPosition: "52% 54%",
  },
  "studio-lobby": {
    src: "/images/section-studio-lobby.webp",
    width: 1280,
    height: 720,
    objectPosition: "54% 55%",
  },
} as const satisfies Record<string, SectionArtAsset>;

export type SectionArtImage = keyof typeof SECTION_ART_ASSETS;

export function SectionArt({
  image,
  alt = "",
  eager = false,
  className,
}: {
  readonly image: SectionArtImage;
  readonly alt?: string;
  /** 히어로 등 LCP 영역에서만 true — 기본은 lazy. */
  readonly eager?: boolean;
  readonly className?: string;
}) {
  const [failedImage, setFailedImage] = useState<SectionArtImage | null>(null);
  const asset = SECTION_ART_ASSETS[image];
  const decorative = alt === "";

  if (failedImage === image) {
    return (
      <span
        data-section-art-fallback={image}
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : alt}
        aria-hidden={decorative ? true : undefined}
        className={cn("block border border-line/70 bg-panel", className)}
      />
    );
  }

  return (
    <img
      src={asset.src}
      width={asset.width}
      height={asset.height}
      alt={alt}
      aria-hidden={decorative ? true : undefined}
      data-section-art={image}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      draggable={false}
      style={{ objectPosition: asset.objectPosition } as CSSProperties}
      onError={() => setFailedImage(image)}
      className={cn("section-art block object-cover select-none", className)}
    />
  );
}
