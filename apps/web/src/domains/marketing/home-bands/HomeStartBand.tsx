import { ArrowRight } from "lucide-react";
import type { CSSProperties } from "react";
import { useId } from "react";

import { useStudioQuickStartLink } from "@/domains/creator/public/studio-quick-start";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { HomeQuickDrawBlockedNotice } from "../home-quick-draw/HomeQuickDrawBlockedNotice";
import { HOME_START_PATHS, MANUSCRIPT_CARD_TALL_QUERY, manuscriptCardArt } from "./home-bands-content";
import { HomeSampleReviewFlow } from "./HomeSampleReviewFlow";
import { useHomeBandReveal } from "./use-home-band-reveal";

function staggerStyle(index: number): CSSProperties {
  return { "--hb-i": String(index) } as CSSProperties;
}

/**
 * A 밴드 — 어떻게 시작할까요. 세 갈래 중 "바로 그리기"가 주인공이다.
 * 폰은 가로 목록, 넓은 화면은 세 컷으로 나란히 배치한다.
 */
export function HomeStartBand({ motionAllowed }: { readonly motionAllowed: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  // 히어로와 같은 방식으로 탭 한 번에 새 웹툰 원고를 만들어 캔버스로 간다.
  const quickDraw = useStudioQuickStartLink("webtoon");
  const noticeId = useId();
  const { ref, state } = useHomeBandReveal<HTMLElement>(motionAllowed);

  return (
    <section
      ref={ref}
      className="hb-band hb-start"
      data-home-band="start"
      data-reveal={state}
      aria-labelledby="home-start-title"
    >
      <div className="hb-head">
        <h2 id="home-start-title" className="hb-title">
          <span className="hb-line"><span>{bi("어떻게 시작할까요?", "How do you want to start?")}</span></span>
        </h2>
      </div>
      <ul className="hb-start-grid">
        {HOME_START_PATHS.map((path, index) => {
          const art = manuscriptCardArt(path.art);
          const lead = path.id === "draw";
          return (
            <li
              key={path.id}
              className="hb-start-item hb-rise"
              data-start-path={path.id}
              data-spectrum-domain={path.pigment}
              data-lead={lead ? "true" : undefined}
              style={staggerStyle(index)}
            >
              <Link
                href={path.href}
                prefetch={false}
                className="hb-start-card min-h-11"
                aria-busy={lead && quickDraw.state === "starting" ? true : undefined}
                aria-describedby={lead && quickDraw.state === "blocked" ? noticeId : undefined}
                onClick={lead ? quickDraw.onClick : undefined}
                onMouseEnter={lead ? quickDraw.warm : undefined}
                onFocus={lead ? quickDraw.warm : undefined}
                onTouchStart={lead ? quickDraw.warm : undefined}
              >
                <span className="hb-start-art" aria-hidden="true">
                  <picture>
                    <source media={MANUSCRIPT_CARD_TALL_QUERY} srcSet={art.tall} />
                    <img src={art.wide} alt="" loading="lazy" decoding="async" />
                  </picture>
                </span>
                <span className="hb-start-copy">
                  <span className="hb-start-meta">
                    <span className="hb-start-destination">{bi(path.destination.ko, path.destination.en)}</span>
                    <span className="hb-start-badge">{bi(path.badge.ko, path.badge.en)}</span>
                  </span>
                  <strong>{bi(path.title.ko, path.title.en)}</strong>
                  <span>{bi(path.line.ko, path.line.en)}</span>
                </span>
                <span className="hb-start-arrow" aria-hidden="true"><ArrowRight size={22} strokeWidth={2.2} /></span>
              </Link>
            </li>
          );
        })}
      </ul>
      <HomeSampleReviewFlow />
      {quickDraw.state === "blocked" && <HomeQuickDrawBlockedNotice id={noticeId} className="hb-notice" />}
    </section>
  );
}
