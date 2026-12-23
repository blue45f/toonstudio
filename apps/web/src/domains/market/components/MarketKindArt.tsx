import type { MarketKindArtId } from "../models/market-kind-tiles";

import { cn } from "@/shared/lib/utils";
import "./market-kind-art.css";

/** 종류마다 가까이 본 도구 한 장. 작은 칸에서도 무엇인지 바로 읽힌다. */
const ART: Record<MarketKindArtId, { readonly src: string; readonly size: number }> = {
  brush: { src: "/brand/ink-tide/tools/line.webp", size: 480 },
  background: { src: "/brand/ink-tide/jobs/background.webp", size: 480 },
  figure: { src: "/brand/ink-tide/tools/pose.webp", size: 480 },
  tone: { src: "/brand/ink-tide/tools/tone.webp", size: 480 },
  balloon: { src: "/brand/ink-tide/tools/balloon.webp", size: 480 },
  model: { src: "/brand/ink-tide/formats/stage.webp", size: 560 },
};

/** 종류 타일과, 미리보기가 없는 소재 표지에 쓰는 장식 그림. 이름은 곁의 글이 읽는다. */
export function MarketKindArt({ kind, className }: { readonly kind: MarketKindArtId; readonly className?: string }) {
  const { src, size } = ART[kind];
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      data-kind={kind}
      className={cn("market-kind-art", className)}
    />
  );
}

const STROKES: Record<MarketKindArtId, string> = {
  brush: "M8 52c26-14 46-30 74-30s40 20 70 14 34-22 40-28",
  background: "M100 10 10 56M100 10l90 46M100 10v46M30 14h20v42M150 14h20v42",
  figure: "M100 8a8 8 0 1 0 0.1 0M100 18c-2 12 0 22 0 30M82 28l18-6 18 6M100 48l-10 10M100 48l12 10",
  tone: "M10 40c20-20 40 20 60 0s40 20 60 0 40 20 60 0",
  balloon: "M30 30c0-14 22-24 50-24s50 10 50 24-22 24-50 24c-6 0-12 0-17-2l-21 12 6-14c-11-5-18-12-18-20Z",
  model: "M100 6 140 26 100 46 60 26ZM60 26v24l40 20 40-20V26M100 46v24",
};

/** 실제 소재 표지 위에, 가리키거나 길게 누르면 그 종류의 선 하나가 그어진다. */
export function MarketKindStroke({ kind }: { readonly kind: MarketKindArtId }) {
  return (
    <svg className="market-kind-stroke" data-kind={kind} viewBox="0 0 200 70" aria-hidden="true" focusable="false">
      <path pathLength={1} d={STROKES[kind]} />
    </svg>
  );
}
