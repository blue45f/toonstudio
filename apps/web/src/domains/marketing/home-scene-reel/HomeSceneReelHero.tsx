import { PenLine } from "lucide-react";
import { useId, useLayoutEffect } from "react";

import { useStudioQuickStartLink } from "@/domains/creator/public/studio-quick-start";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { takePublicOpening } from "@/shared/lib/public-opening";
import { PRODUCT_IDENTITY } from "@/shared/lib/product-identity";
import Link from "@/shared/navigation/router-link";

import { HomeNowCard } from "../HomeNowCard";
import { HomeQuickDrawBlockedNotice } from "../home-quick-draw/HomeQuickDrawBlockedNotice";
import "./home-cover.css";

/** 스크립트가 늦게 뜨거나 새 탭으로 열 때 주 행동이 가는 곳. */
const START_FALLBACK_HREF = "/create";

/**
 * 홈 첫 컷. 화면을 꽉 채운 장면 한 장, 그 위에 걸친 내레이션 칸 하나, 채운 단추 하나.
 * 단추는 마법사를 거치지 않고 새 웹툰 원고를 만들어 캔버스로 간다.
 */
export function HomeSceneReelHero() {
  useLayoutEffect(() => takePublicOpening("home"), []);
  const bi = useBilingualLocalizer("domains.marketing.ReferenceCreatorDashboard");
  const quickDraw = useStudioQuickStartLink("webtoon");
  const noticeId = useId();
  const headline = bi(PRODUCT_IDENTITY.ko.headline.join(" "), PRODUCT_IDENTITY.en.headline.join(" "));

  return (
    <section className="home-cover" aria-labelledby="creator-hero-title" data-home-cover="true" data-home-band="hero">
      <ScenePanel scene="courier" ratio="fill" priority className="home-cover__scene" />
      <div className="home-cover__narration">
        <h1 id="creator-hero-title" className="home-cover__title" data-script={bi("hangul", "latin")}>
          {headline}
        </h1>
        <p className="mt-2 text-sm">
          {bi("베타 운영 중 · 지금은 결제 없음 · 1인 개발", "In beta · no payment yet · built by one person")}
        </p>
      </div>
      <div className="home-cover__dock">
        <HomeNowCard />
        <Link
          className="scene-action home-cover__start"
          data-tone="fill"
          href={START_FALLBACK_HREF}
          prefetch={false}
          aria-busy={quickDraw.state === "starting" ? true : undefined}
          aria-describedby={quickDraw.state === "blocked" ? noticeId : undefined}
          onClick={quickDraw.onClick}
          onMouseEnter={quickDraw.warm}
          onFocus={quickDraw.warm}
          onTouchStart={quickDraw.warm}
        >
          <PenLine size={20} aria-hidden="true" />
          <span>{bi("그리기", "Draw")}</span>
        </Link>
        <Link className="scene-action home-cover__team" href="/production">
          {bi("팀 협업·승인 시작", "Start team review")}
        </Link>
      </div>
      {quickDraw.state === "blocked" && <HomeQuickDrawBlockedNotice id={noticeId} className="home-cover__notice" />}
    </section>
  );
}
