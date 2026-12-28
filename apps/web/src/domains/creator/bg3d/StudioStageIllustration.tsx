import { useState } from "react";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly source: string;
  readonly fullSource?: string;
  readonly layers?: readonly string[];
  readonly title?: string;
  readonly large?: boolean;
  readonly compact?: boolean;
  readonly fallback?: string;
}

/** 같은 카메라에서 렌더한 배경과 배역을 겹친다. 일부 파일이 빠지면 인원수를 오해하지 않도록 그림 전체를 대체한다. */
export function StudioStageIllustration({ source, fullSource, layers, title = "", large, compact, fallback }: Props) {
  const [failed, setFailed] = useState<string>();
  if (failed && (failed === source || layers?.includes(failed))) {
    return fallback ? <span className="px-3 text-center text-sm text-fg-2">{fallback}</span> : null;
  }
  // 소품은 카드 원본만 제공한다. 별도 확대본이 실패해도 확인한 카드로 계속 고를 수 있다.
  const full = large && !layers && failed !== fullSource ? fullSource : undefined;
  // Chromium은 picture가 붙기 전에 img의 작은 원본을 먼저 받을 수 있다.
  // 반응형 그림은 레이아웃이 정해진 뒤 한 번만 요청하고 보이는 확대본을 우선한다.
  const loading = large && !full ? "eager" : "lazy";
  // 손 소품의 중앙 사진만 정사각형으로 표시한다. 배경과 인물 레이어는 같은 구도를 유지한다.
  const square = compact && !large && !layers;
  return (
    <span className={cn("isolate block overflow-hidden", large ? "absolute inset-0"
      : square ? "relative aspect-square w-11 max-w-full shrink-0 rounded-lg bg-raised min-[360px]:w-12 sm:w-16"
        : "relative aspect-[80/51] w-full bg-raised")}>
      {/* 이전 장면의 img에 다음 확대본이 먼저 연결되지 않도록 반응형 소스 전체를 함께 교체한다. */}
      <picture key={full ?? source}>
        {full && <source media="(min-width: 640px)" srcSet={full} />}
        <img alt={title} src={source} width={960} height={612} draggable={false}
          className={cn("absolute inset-0 size-full", square ? "object-cover" : "object-contain")}
          loading={loading} fetchPriority={full ? "high" : undefined}
          decoding="async" onError={event => setFailed(full && event.currentTarget.currentSrc.endsWith(full) ? full : source)} />
      </picture>
      {layers?.map(layer => (
        <img key={layer} src={layer} alt="" width={960} height={612} data-stage-cast-layer draggable={false}
          className="pointer-events-none absolute inset-0 size-full object-contain" loading={large ? "eager" : "lazy"}
          decoding="async" onError={() => setFailed(layer)} />
      ))}
    </span>
  );
}
