import { ArrowRight } from "lucide-react";
import { useId } from "react";

import { useStudioQuickStartLink } from "@/domains/creator/public/studio-quick-start";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { HomeQuickDrawBlockedNotice } from "../home-quick-draw/HomeQuickDrawBlockedNotice";
import { serviceFlowNext } from "../public/intro-journey";
import { HOME_FINALE_ART, MANUSCRIPT_CARD_TALL_QUERY } from "./home-bands-content";
import { useHomeBandReveal } from "./use-home-band-reveal";

/** D 밴드 — 마지막 한 번 더. 큰 문장 하나와 "바로 그리기" 하나, 처음 온 사람을 위한 소개 링크 하나. */
export function HomeFinaleBand({ motionAllowed }: { readonly motionAllowed: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const quickDraw = useStudioQuickStartLink("webtoon");
  const noticeId = useId();
  const { ref, state } = useHomeBandReveal<HTMLElement>(motionAllowed);
  const art = HOME_FINALE_ART;
  // 처음 둘러보는 순서(홈 → 서비스 소개 → 제품 투어 → 첫 작품)의 다음 칸.
  const next = serviceFlowNext("home");

  return (
    <section ref={ref} className="hb-band hb-finale" data-home-band="finale" data-reveal={state} aria-labelledby="home-finale-title">
      <div className="hb-finale-art" aria-hidden="true">
        <picture>
          <source media={MANUSCRIPT_CARD_TALL_QUERY} srcSet={art.tall} type="image/webp" />
          <img
            src={art.wide}
            alt=""
            width={art.wideWidth}
            height={art.wideHeight}
            loading="lazy"
            decoding="async"
          />
        </picture>
      </div>
      <div className="hb-finale-copy">
        <h2 id="home-finale-title" className="hb-title hb-title--finale">
          <span className="hb-line"><span>{bi("첫 컷에", "What goes in")}</span></span>{" "}
          <span className="hb-line hb-line--accent"><span>{bi("무얼 담을까요?", "your first panel?")}</span></span>
        </h2>
        <div className="hb-finale-actions hb-rise">
          <Link
            href="/create"
            prefetch={false}
            className="hb-finale-start min-h-11"
            aria-busy={quickDraw.state === "starting" ? true : undefined}
            aria-describedby={quickDraw.state === "blocked" ? noticeId : undefined}
            onClick={quickDraw.onClick}
            onMouseEnter={quickDraw.warm}
            onFocus={quickDraw.warm}
            onTouchStart={quickDraw.warm}
          >
            {bi("바로 그리기", "Start drawing")}
            <ArrowRight size={20} strokeWidth={2.4} aria-hidden="true" />
          </Link>
          {next && (
            <Link href={next.href} className="hb-finale-next min-h-11" data-service-flow-next="home">
              {bi("처음이라면 서비스 소개부터", "New here? Start with the tour")}
            </Link>
          )}
          {/* 출고한 작품을 독자가 찾는 길은 마지막에 보조로 둔다(결정 1-A). 카탈로그·랭킹은 그대로다. */}
          <Link href="/discover" className="hb-finale-next min-h-11">
            {bi("출고한 작품, 독자 발견에서 보기", "Finished episodes in reader discovery")}
          </Link>
        </div>
        {quickDraw.state === "blocked" && <HomeQuickDrawBlockedNotice id={noticeId} className="hb-notice" />}
      </div>
    </section>
  );
}
