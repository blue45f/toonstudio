import { useLocation } from "react-router-dom";
import { useEffect, useRef, type ReactNode } from "react";

import { SectionNav, type SectionNavGroup } from "@/shared/components/section-nav";
import { defineBilingualText, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

import { hasLearnSceneHead, isLearnLessonPath, isLearnSceneHome } from "./learn-home-mode";
import { isCurrentLearnNav, LEARN_NAV_GROUPS, type LearnNavDomain } from "./learn-nav-groups";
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

/**
 * 학습 셸의 역할 분리 (표준 문서 nav-standard.md의 S-1·S-2):
 * - 전역 크롬(헤더·푸터·단일 지도)은 AppShell이 소유한다. /learn은 몰입 예외가 아니므로
 *   학습 화면은 항상 전역 셸 안에서 렌더링된다.
 * - 모든 화면은 본문 목적부터 시작한다. 하위 화면의 이웃 이동과 진행 정보는 LearnSceneHead가 맡고,
 *   탭 허브(/learn?view=…)와 제작 레시피만 여기의 학습 메뉴를 쓴다.
 *
 * 본문은 자식으로 받는다 — LearnPage가 경로별 화면을 골라 넣고, /learn 아래에 살지만
 * LearnPage 밖 라우트로 렌더링되는 화면(제작 레시피)도 라우트 레이어가 같은 셸로 감싼다.
 */
export function LearnSectionShell({ children }: { readonly children: ReactNode }) {
  useBilingualI18nRevision();
  const t = useT();
  const { pathname, search, hash } = useLocation();
  const normalizedPath = trimTrailingSlashes(pathname) || "/";
  // 장면 홈은 같은 목적지를 ⋯ 안에, 쪽 머리가 있는 화면은 이름표 하나에 둔다. 강좌 한 편은 실습 칸이 첫 화면을 채운다.
  const menuHidden = isLearnSceneHome(pathname, search, hash) || isLearnLessonPath(pathname) || hasLearnSceneHead(pathname);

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
        current: isCurrentLearnNav(item.path, pathname, hash),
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
        </div>
      </details>}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
