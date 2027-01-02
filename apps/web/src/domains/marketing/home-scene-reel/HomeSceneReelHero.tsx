import { PenLine, UsersRound } from "lucide-react";
import { useId, useLayoutEffect } from "react";

import { useStudioQuickStartLink } from "@/domains/creator/public/studio-quick-start";
import { SpectrumNavIcon } from "@/shared/components/icons/SpectrumNavIcon";
import "@/shared/components/scene/scene.css";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { takePublicOpening } from "@/shared/lib/public-opening";
import { PRODUCT_IDENTITY } from "@/shared/lib/product-identity";
import Link from "@/shared/navigation/router-link";

import { HomeNowCard } from "../HomeNowCard";
import { HomeQuickDrawBlockedNotice } from "../home-quick-draw/HomeQuickDrawBlockedNotice";
import { HomeFilm } from "./HomeFilm";
import "./home-cover.css";

/** 스크립트가 늦게 뜨거나 새 탭으로 열 때 주 행동이 가는 곳. */
const START_FALLBACK_HREF = "/create";
const COVER = "/brand/ink-tide/scenes/courier-cover";
const COVER_PLACEHOLDER = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * 홈 첫 컷. 그림과 글을 나눠 작은 화면에서도 시작 버튼을 바로 찾을 수 있게 한다.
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
      <picture className="home-cover__scene">
        <source
          media="(width < 768px)"
          srcSet={`${COVER}-portrait-450.webp 450w, ${COVER}-portrait-810.webp 810w, ${COVER}-portrait-1422.webp 1422w`}
          sizes="100vw"
          width={810}
          height={1440}
        />
        <source
          srcSet={`${COVER}-1280.webp 1280w, ${COVER}-1920.webp 1920w, ${COVER}-2720.webp 2720w`}
          sizes="(min-width: 768px) 65vw, 100vw"
          width={1280}
          height={720}
        />
        {/* WebKit은 React가 아직 picture에 붙이지 않은 img의 src도 읽으므로 원격 폴백 요청을 두지 않는다. */}
        <img
          className="scene-panel__still home-cover__art"
          src={COVER_PLACEHOLDER}
          width={1280}
          height={720}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          decoding="async"
        />
      </picture>
      <span className="home-cover__category">{bi(PRODUCT_IDENTITY.ko.category, PRODUCT_IDENTITY.en.category)}</span>
      <div className="home-cover__narration">
        <h1 id="creator-hero-title" className="home-cover__title">
          {headline.endsWith(".") ? <>{headline.slice(0, -1)}<span>.</span></> : headline}
        </h1>
        <p className="home-cover__detail">
          {bi("콘티, 2D 작화, 3D 배경부터 팀 검수와 연재 관리까지 한곳에서.", "Plan panels, draw in 2D, build 3D backgrounds, review with your team and manage your series.")}
        </p>
      </div>
      <div className="home-cover__context"><HomeNowCard /></div>
      <div className="home-cover__dock" data-primary-decision="draw">
        <Link
          className="scene-action home-cover__start"
          data-tone="fill"
          data-home-action="draw"
          href={START_FALLBACK_HREF}
          prefetch={false}
          aria-busy={quickDraw.state === "starting" ? true : undefined}
          aria-describedby={quickDraw.state === "blocked" ? noticeId : undefined}
          onClick={quickDraw.onClick}
          onMouseEnter={quickDraw.warm}
          onFocus={quickDraw.warm}
          onTouchStart={quickDraw.warm}
        >
          <span className="home-cover__icon" aria-hidden="true"><SpectrumNavIcon id="make" href="/create" fallbackIcon={PenLine} size={22} tone="on-accent" bare /></span>
          <span>{bi("그리기", "Draw")}</span>
        </Link>
        <Link className="scene-action home-cover__team" data-home-action="team" href="/production">
          <span className="home-cover__icon" aria-hidden="true"><SpectrumNavIcon id="workspace-team" href="/production" fallbackIcon={UsersRound} size={20} bare /></span>
          <span>{bi("팀 협업·승인 시작", "Start team review")}</span>
        </Link>
      </div>
      {quickDraw.state === "blocked" && <HomeQuickDrawBlockedNotice id={noticeId} className="home-cover__notice" />}
      <p className="home-cover__meta">
        {bi("베타 운영 중 · 지금은 결제 없음 · 1인 개발", "In beta · no payment yet · built by one person")}
      </p>
      <HomeFilm />
    </section>
  );
}
