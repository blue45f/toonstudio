import { Link, useLocation } from "react-router-dom";
import { useEffect, useRef, type ReactNode } from "react";

import { SectionNav, type SectionNavGroup } from "@/shared/components/section-nav";
import { defineBilingualText, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

import { LESSONS } from "./learning-content";
import { useLearningProgress } from "./use-learning-progress";
import { isLearnLessonPath, isLearnSceneHome } from "./learn-home-mode";
import { LEARN_NAV_GROUPS, type LearnNavDomain } from "./learn-nav-groups";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

import "./learning-enhancements.css";
import "./learning-workroom.css";

const LEARN_NAV_GROUP_PIGMENTS: Readonly<Record<LearnNavDomain, { readonly main: string; readonly soft: string; readonly border: string }>> = {
  collab: {
    main: "var(--spectrum-pigment-collab)",
    soft: "var(--spectrum-pigment-collab-soft)",
    border: "var(--spectrum-pigment-collab-border)",
  },
  draw: {
    main: "var(--spectrum-pigment-draw)",
    soft: "var(--spectrum-pigment-draw-soft)",
    border: "var(--spectrum-pigment-draw-border)",
  },
  market: {
    main: "var(--spectrum-pigment-market)",
    soft: "var(--spectrum-pigment-market-soft)",
    border: "var(--spectrum-pigment-market-border)",
  },
};

const MENU_LABEL = defineBilingualText("learnPageNav", "menu", "학습 메뉴", "Learning menu");

const NAV_ARIA_LABEL = defineBilingualText("learnPageNav", "ariaLabel", "배우기 영역", "Learn area");

const STRIP_LABEL = defineBilingualText("learnProgressStrip", "label", "내 학습 진행", "My learning progress");
const STRIP_DONE = defineBilingualText("learnProgressStrip", "done", "레슨 완료", "lessons completed");
const STRIP_RECORDS = defineBilingualText("learnProgressStrip", "records", "내 학습 기록", "My records");

/**
 * 자체 진행 표시가 없는 하위 화면(자료·트레이스·레퍼런스) 전용 진행 스트립.
 * 홈·경로·클래스·교실·레슨 화면은 이미 진행률을 보여줘서 얹지 않는다.
 * 내비가 아니라 내 진행 정보를 보여 주는 콘텐츠 보조다(역할 분리는 LearnSectionShell 주석 참조).
 */
function LearningProgressStrip() {
  useBilingualI18nRevision();
  const t = useT();
  const { progress } = useLearningProgress();
  const completed = LESSONS.filter((lesson) => progress.lessons[lesson.id]?.completed).length;
  return (
    <section className="learn-progress-strip" aria-label={t(STRIP_LABEL)}>
      <span className="learn-progress-strip__label">{t(STRIP_LABEL)}</span>
      <progress
        className="learn-progress-strip__bar"
        value={completed}
        max={Math.max(LESSONS.length, 1)}
        aria-label={t(STRIP_LABEL)}
      />
      <span className="learn-progress-strip__count tabular-nums">
        <strong>{completed} / {LESSONS.length}</strong> {t(STRIP_DONE)}
      </span>
      <Link className="learn-progress-strip__link" to="/learn/records">
        {t(STRIP_RECORDS)}
      </Link>
    </section>
  );
}

/** 자체 히어로를 가진 레퍼런스 화면군 — 진행 스트립을 본문 아래로 내리는 대상이다. */
const REFERENCE_PATHS: readonly string[] = ["/learn/process", "/learn/careers", "/learn/education"];

/**
 * 학습 셸의 역할 분리 (표준 문서 nav-standard.md의 S-1·S-2):
 * - 전역 크롬(헤더·푸터·단일 지도)은 AppShell이 소유한다. /learn은 몰입 예외가 아니므로
 *   학습 화면은 항상 전역 셸 안에서 렌더링된다.
 * - 모든 화면은 본문 목적부터 시작한다. SectionNav와 보조 진행 정보는 명시적으로 여는
 *   학습 메뉴 한 곳에 보존하며, PC도 같은 계층을 사용한다.
 *
 * 본문은 자식으로 받는다 — LearnPage가 경로별 화면을 골라 넣고, /learn 아래에 살지만
 * LearnPage 밖 라우트로 렌더링되는 화면(제작 레시피)도 라우트 레이어가 같은 셸로 감싼다.
 */
export function LearnSectionShell({ children }: { readonly children: ReactNode }) {
  useBilingualI18nRevision();
  const t = useT();
  const { pathname, search, hash } = useLocation();
  const normalizedPath = trimTrailingSlashes(pathname) || "/";
  // 장면 홈은 같은 목적지를 ⋯ 안에 두고, 강좌 한 편은 실습 칸이 첫 화면을 채운다.
  const menuHidden = isLearnSceneHome(pathname, search, hash) || isLearnLessonPath(pathname);

  const isReferencePath = REFERENCE_PATHS.includes(normalizedPath);
  const showProgressStrip =
    normalizedPath === "/learn/resources" ||
    normalizedPath === "/learn/trace" ||
    isReferencePath;
  // 현재 위치는 목적지당 하나만 표시한다. 학습 홈은 정확히 일치할 때만,
  // 학습 경로는 경로 상세(/learn/paths/*)와 홈의 앵커(#learning-paths)를 함께 본다.
  // 강좌 상세(/learn/lessons/*)는 목적지 경로와 접두사가 겹치지 않아 어느 항목도
  // 현재로 표시되지 않았다 — 강좌 목록("전체 강좌")이 학습 홈에 있고 상세의
  // 복귀 링크도 홈을 가리키므로, 강좌 상세에서는 학습 홈을 현재 위치로 표시한다.
  const isCurrent = (path: string) => path === "/learn#learning-paths"
    ? normalizedPath.startsWith("/learn/paths/") || (normalizedPath === "/learn" && hash === "#learning-paths")
    : path === "/learn"
      ? (normalizedPath === "/learn" && hash !== "#learning-paths") || normalizedPath.startsWith("/learn/lessons/")
      : normalizedPath === path || normalizedPath.startsWith(`${path}/`);
  const navGroups: readonly SectionNavGroup[] = LEARN_NAV_GROUPS.map((group) => {
    const pigment = LEARN_NAV_GROUP_PIGMENTS[group.domain];
    return {
      id: group.id,
      label: t(group.label),
      items: group.items.map((item) => ({
        id: item.id,
        href: item.path,
        icon: item.icon,
        label: t(item.label),
        badge: (
          <span
            aria-hidden="true"
            data-learn-nav-domain={group.domain}
            className="inline-block size-2 rounded-full"
            style={{ backgroundColor: pigment.main }}
          />
        ),
        current: isCurrent(item.path),
      })),
    };
  });

  const currentLabel = navGroups.flatMap((group) => group.items).find((item) => item.current)?.label;
  const menuRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const details = menuRef.current;
    if (!details) return;
    const closeMenu = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !details.open) return;
      event.preventDefault();
      details.open = false;
      details.querySelector("summary")?.focus();
    };
    details.addEventListener("keydown", closeMenu);
    return () => details.removeEventListener("keydown", closeMenu);
  }, [normalizedPath, menuHidden]);

  return (
    <div className="learn-section-layout">
      {menuHidden ? null : <details key={normalizedPath} className="learn-section-menu" ref={menuRef}>
        <summary>
          <span>{t(MENU_LABEL)}</span>
          {currentLabel ? <span className="learn-section-menu__current">{currentLabel}</span> : null}
          <span aria-hidden="true">⌄</span>
        </summary>
        <div className="learn-section-menu__body">
          <div aria-hidden="true" className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
            {LEARN_NAV_GROUPS.map((group) => {
              const pigment = LEARN_NAV_GROUP_PIGMENTS[group.domain];
              return (
                <span
                  key={group.id}
                  data-learn-group-pill={group.domain}
                  className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold text-fg"
                  style={{ borderColor: pigment.border, backgroundColor: pigment.soft }}
                >
                  <span className="size-1.5 rounded-full" style={{ backgroundColor: pigment.main }} />
                  {t(group.label)}
                  <span className="tabular-nums text-fg-2">{group.items.length}</span>
                </span>
              );
            })}
          </div>
          <SectionNav mode="links" label={t(NAV_ARIA_LABEL)} groups={navGroups} />
          {showProgressStrip ? <LearningProgressStrip /> : null}
        </div>
      </details>}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
