import { useAtelierMotion } from "@/shared/components/site-experience/use-atelier-motion";

import { HomeNowCard } from "./HomeNowCard";
import { HomeFinaleBand } from "./home-bands/HomeFinaleBand";
import { HomeProofBand } from "./home-bands/HomeProofBand";
import { HomeStartBand } from "./home-bands/HomeStartBand";
import { HomeTryBand } from "./home-bands/HomeTryBand";
import { HomeSceneReelHero } from "./home-scene-reel/HomeSceneReelHero";
import "./reference-creator-dashboard.css";
import "./home-vivid.css";
import "./home-bands/home-bands.css";

/**
 * 공개 홈. 히어로 장면 릴 아래에 밴드 넷만 둔다:
 * 어떻게 시작할까요 → 10초 직접 해 보기 → 증거 세 줄 → 마지막 한 번 더.
 * 밴드 등장 연출은 히어로와 같은 조건(모션 감소·직접 고른 "차분히"면 끔)을 따른다.
 */
export function ReferenceCreatorDashboard() {
  const { motionAllowed } = useAtelierMotion({ honorDefaultCalm: false });

  return (
    <div className="reference-dashboard home-vivid" data-reference-dashboard="true" data-home-editorial="cinema-bands">
      <div data-home-band="hero">
        <HomeSceneReelHero />
      </div>
      <div className="home-vivid-body hb-stage" data-home-motion={motionAllowed ? "on" : "off"}>
        <HomeNowCard />
        <HomeStartBand motionAllowed={motionAllowed} />
        <HomeTryBand motionAllowed={motionAllowed} />
        <HomeProofBand motionAllowed={motionAllowed} />
        <HomeFinaleBand motionAllowed={motionAllowed} />
      </div>
    </div>
  );
}
