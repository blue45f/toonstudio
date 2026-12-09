import type { CSSProperties } from "react";

export function PageMotionStoryboard({ src, frameIndex, label, decorative = false, onError }: {
  readonly src: string;
  readonly frameIndex: number;
  readonly label?: string;
  readonly decorative?: boolean;
  readonly onError: () => void;
}) {
  const index = Math.max(0, Math.min(2, Math.floor(frameIndex)));
  return <span className="pme-storyboard" data-storyboard-frame={index}
    role={decorative ? undefined : "img"} aria-label={decorative ? undefined : label}
    aria-hidden={decorative || undefined}
    style={{ "--pme-frame-index": index } as CSSProperties}>
    <img src={src} alt="" aria-hidden="true" width={1440} height={270}
      loading="lazy" decoding="async" draggable={false} onError={onError} />
  </span>;
}
