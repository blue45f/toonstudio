import { useAtelierMotion } from "@/shared/components/site-experience/use-atelier-motion";

import { HomeFinaleBand } from "./home-bands/HomeFinaleBand";
import { HomeStartBand } from "./home-bands/HomeStartBand";
import { HomeTryBand } from "./home-bands/HomeTryBand";
import { HomeSceneReelHero } from "./home-scene-reel/HomeSceneReelHero";
import "./home-bands/home-bands.css";

/**
 * 공개 홈 = 한 편의 짧은 웹툰. 스크롤이 곧 이야기 진행이고 설명문은 없다.
 * 첫 컷(그리기 단추 하나) → 장면 컷(그리기·이야기·함께) → 직접 그려 보는 칸 → 노을(새 작품 하나).
 * 움직임은 모션 줄이기·직접 고른 "차분히"에서 멈춘다.
 */
export function ReferenceCreatorDashboard() {
  const { motionAllowed } = useAtelierMotion({ honorDefaultCalm: false });

  return (
    <div
      className="home-story"
      data-reference-dashboard="true"
      data-home-editorial="webtoon-story"
      data-first-screen-decision="home"
    >
      <HomeSceneReelHero />
      <HomeStartBand motionAllowed={motionAllowed} />
      <HomeTryBand motionAllowed={motionAllowed} />
      <HomeFinaleBand motionAllowed={motionAllowed} />
    </div>
  );
}
