/**
 * 페이지 진입 연출. 담당 라우트(마켓/커뮤니티/플레이/펜카페/홍보)의 본문 `[data-intro-item]`을 차례로 떠오르게 한다.
 *
 * - 화면을 덮는 층을 두지 않는다. 본문은 처음부터 보이고 바로 누를 수 있다.
 * - `prefers-reduced-motion`이면 움직이지 않는다.
 * - 세션·경로당 1회만 재생한다.
 *
 * 상수·유틸은 page-intro-utils.ts에 있다(react-refresh/only-export-components 준수).
 */
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

import {
  alreadySeen,
  markSeen,
  PAGE_INTRO_DURATION_MS,
  prefersReducedMotion,
  type PageIntroVariant,
} from "./page-intro-utils";
import "./page-intro.css";

type Phase = "playing" | "done";

function PageIntroView({ variant, pathname, children }: {
  variant: PageIntroVariant;
  pathname: string;
  children: ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>(() =>
    prefersReducedMotion() || alreadySeen(pathname) ? "done" : "playing",
  );

  useEffect(() => {
    if (phase !== "playing") return;
    const timer = window.setTimeout(() => {
      markSeen(pathname);
      setPhase("done");
    }, PAGE_INTRO_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [phase, pathname]);

  return (
    <div className="page-intro" data-page-intro={phase} data-page-intro-variant={variant}>
      {children}
    </div>
  );
}

/**
 * 라우트 원소에 감싸는 진입점. 경로가 바뀌면 key로 리마운트되어 페이지마다 한 번 재생된다.
 */
export function PageIntro({ variant, children }: {
  variant: PageIntroVariant;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  return (
    <PageIntroView key={pathname} variant={variant} pathname={pathname}>
      {children}
    </PageIntroView>
  );
}
