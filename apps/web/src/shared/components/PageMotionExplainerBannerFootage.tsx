import { useMemo } from "react";
import type { ReactNode } from "react";

import { DOMAIN_PLATE } from "./manuscript/core/print-plates";
import type { SpectrumDomain } from "./manuscript/core/print-types";
import { FootageLoop } from "./manuscript/footage/FootageLoop";
import type { FootageClip, FootageFile, FootageMountPolicy } from "./manuscript/footage/footage-types";

export interface PageMotionExplainerBannerFootageProps {
  readonly videoSrc: string;
  readonly posterSrc: string;
  readonly posterAlt: string;
  readonly durationSeconds: number;
  readonly domain: SpectrumDomain;
  readonly steps: readonly { readonly label: string; readonly previewTimeSec: number }[];
  readonly mountPolicy: FootageMountPolicy;
  readonly still: ReactNode;
  readonly badge: ReactNode;
  readonly seekTo: { readonly at: number; readonly key: number } | null;
  readonly onTimeChange: (seconds: number) => void;
  readonly lang: "ko" | "en";
}

/**
 * 안내 배너 안쪽 영상. 배너가 `lazy()` 로 부르므로 이 파일과 녹화 부품은 배너를 정적으로 부르는 화면
 * (BG3D 편집기 모달 등)의 활성화 묶음에 들어가지 않는다. 안내 영상은 한 벌이라 네 판이 같은 파일을 쓴다.
 */
export default function PageMotionExplainerBannerFootage({
  videoSrc, posterSrc, posterAlt, durationSeconds, domain, steps, mountPolicy, still, badge, seekTo, onTimeChange, lang,
}: PageMotionExplainerBannerFootageProps) {
  const clip = useMemo<FootageClip>(() => {
    const file: FootageFile = { src720: videoSrc, poster: posterSrc, bytes: 0, width: 960, height: 540 };
    const variant = { d: file };
    return {
      id: videoSrc,
      durationSec: durationSeconds,
      label: { ko: posterAlt, en: posterAlt },
      beats: steps.map((step) => ({ at: step.previewTimeSec, label: { ko: step.label, en: step.label } })),
      variants: { "ink-ko": variant, "ink-en": variant, "paper-ko": variant, "paper-en": variant },
    };
  }, [durationSeconds, posterAlt, posterSrc, steps, videoSrc]);

  return (
    <FootageLoop clip={clip} label={clip.label} plate={DOMAIN_PLATE[domain]} mountPolicy={mountPolicy}
      showBeats={false} still={still} badge={badge} seekTo={seekTo} onTimeChange={onTimeChange} lang={lang}
      className="pme-footage" />
  );
}
