import { useState } from "react";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly source: string;
  readonly layers?: readonly string[];
  readonly title?: string;
  readonly large?: boolean;
  readonly fallback?: string;
}

/** 같은 카메라에서 렌더한 배경과 배역을 겹친다. 일부 파일이 빠지면 인원수를 오해하지 않도록 그림 전체를 대체한다. */
export function StudioStageIllustration({ source, layers, title = "", large, fallback }: Props) {
  const [failed, setFailed] = useState<string>();
  if (failed && (failed === source || layers?.includes(failed))) {
    return fallback ? <span className="px-3 text-center text-sm text-fg-2">{fallback}</span> : null;
  }
  const full = large && !layers ? source.replace(/\/([^/]+\.webp)$/u, "/previews/$1") : null;
  return (
    <span className={cn("isolate block overflow-hidden", large ? "absolute inset-0" : "relative aspect-[80/51] w-full bg-raised")}>
      <picture>
        {full && <source media="(min-width: 640px)" srcSet={full} />}
        <img key={source} alt={title} src={source} width={960} height={612} draggable={false}
          className="absolute inset-0 size-full object-contain" loading={large ? "eager" : "lazy"}
          decoding="async" onError={() => setFailed(source)} />
      </picture>
      {layers?.map(layer => (
        <img key={layer} src={layer} alt="" width={960} height={612} data-stage-cast-layer draggable={false}
          className="pointer-events-none absolute inset-0 size-full object-contain" loading={large ? "eager" : "lazy"}
          decoding="async" onError={() => setFailed(layer)} />
      ))}
    </span>
  );
}
