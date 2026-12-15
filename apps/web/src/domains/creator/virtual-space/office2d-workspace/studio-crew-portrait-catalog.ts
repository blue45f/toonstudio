import { useEffect, useState } from "react";

/**
 * 가상 스튜디오 전용 고해상도 팀원 포트레이트 슬롯(v16).
 * 파일이 아직 배포되지 않았거나 로드 전이면 깨진 이미지 없이 다층 벡터 아바타로 우아하게 전환한다.
 */
export const STUDIO_CREW_PORTRAIT_URLS: Readonly<Record<string, string>> = Object.freeze({
  "mate-conti": "/assets/virtual-studio/studio-art-v16/crew/crew-seoyeon-conti.webp",
  "mate-lineart": "/assets/virtual-studio/studio-art-v16/crew/crew-doyun-lineart.webp",
  "mate-coloring": "/assets/virtual-studio/studio-art-v16/crew/crew-harin-color.webp",
  "mate-lettering": "/assets/virtual-studio/studio-art-v16/crew/crew-jiho-lettering.webp",
  "mate-pd": "/assets/virtual-studio/studio-art-v16/crew/crew-minji-pd.webp",
});

/**
 * 스튜디오 공간 고해상도 일러스트 슬롯(v16).
 */
export const STUDIO_SPACE_ART_V16_URLS = Object.freeze({
  skyport: "/assets/virtual-studio/studio-art-v16/spaces/space-skyport-atrium.webp",
  creatorPlaza: "/assets/virtual-studio/studio-art-v16/spaces/space-creator-plaza.webp",
  campusCommons: "/assets/virtual-studio/studio-art-v16/spaces/space-campus-walkway.webp",
  soundproofMeeting: "/assets/virtual-studio/studio-art-v16/spaces/space-soundproof-meeting.webp",
});

const assetStatusCache = new Map<string, "loaded" | "error">();

/**
 * 선택적 에셋 URL이 실제로 디코딩 가능한지 미리 확인한다.
 * 준비되지 않았거나 404인 경우 DOM에 naturalWidth=0 깨진 <img>를 남기지 않는다.
 */
export function useOptionalAssetAvailable(url: string | undefined): boolean {
  const [available, setAvailable] = useState<boolean>(() => (url ? assetStatusCache.get(url) === "loaded" : false));

  useEffect(() => {
    if (!url || typeof Image === "undefined") {
      setAvailable(false);
      return;
    }
    const cached = assetStatusCache.get(url);
    if (cached === "loaded") {
      setAvailable(true);
      return;
    }
    if (cached === "error") {
      setAvailable(false);
      return;
    }
    let cancelled = false;
    const probe = new Image();
    probe.decoding = "async";
    probe.onload = () => {
      if (probe.naturalWidth > 0) {
        assetStatusCache.set(url, "loaded");
        if (!cancelled) setAvailable(true);
      } else {
        assetStatusCache.set(url, "error");
        if (!cancelled) setAvailable(false);
      }
    };
    probe.onerror = () => {
      assetStatusCache.set(url, "error");
      if (!cancelled) setAvailable(false);
    };
    probe.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);

  return available;
}
