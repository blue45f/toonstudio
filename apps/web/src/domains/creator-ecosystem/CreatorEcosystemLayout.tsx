import { NavLink } from "react-router-dom";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PictureGrid } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { spokenName } from "@/shared/components/scene/spoken-name";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { ReactNode } from "react";

import "./creator-ecosystem-illustrated.css";

const NAV_ITEMS = [
  {
    to: "/ecosystem/education",
    label: "성장 · 교육",
    short: "성장",
    description: "학과·학원·교육·지원사업",
    art: "lesson",
  },
  {
    to: "/ecosystem/collaboration",
    label: "비즈니스 · 협업",
    short: "협업",
    description: "굿즈·영상·브랜드·IP 제안",
    art: "drying",
  },
  {
    to: "/ecosystem/fandom",
    label: "팬덤 · 코스프레",
    short: "팬덤",
    description: "코스프레·행사·팬 창작",
    art: "fest",
  },
  {
    to: "/ecosystem/library",
    label: "라이브러리",
    short: "서재",
    description: "소장·읽음·대여·도서관",
    art: "bookstacks",
  },
] as const;

export function CreatorEcosystemLayout({
  scene,
  title,
  intro,
  action,
  more,
  corner,
  children,
}: {
  /** 이 갈래의 머리 그림. 갈래마다 다른 장면을 쓴다. */
  scene: SceneId;
  title: string;
  intro: string;
  /** 이 갈래에서 할 일 하나. */
  action?: SceneActionSpec;
  more?: readonly MoreItem[];
  /** 이 갈래 안에서 바꿔 보는 화면들. */
  corner?: ReactNode;
  children: ReactNode;
}) {
  const bt = useBilingual("CreatorEcosystemLayout");
  return (
    <div className="creator-ecosystem-illustrated mx-auto w-full max-w-7xl space-y-4 px-4 py-4 text-fg sm:px-6 sm:py-6">
      <SceneHead scene={scene} size="strip" title={title} action={action} more={more} corner={corner} moreLabel={bt("더보기", "More")} />
      <nav aria-label="창작자 생태계 메뉴">
        <PictureGrid label={bt("창작 활동", "Creator activities")} flow="row" min="7.5rem" className="ecosystem-navigation">
          {NAV_ITEMS.map(({ to, label, short, description, art }) => (
            <NavLink
              key={to}
              to={to}
              aria-label={spokenName(short, `${label}. ${description}`)}
              className="picture-tile ecosystem-navigation-card"
            >
              <span className="picture-tile__art" data-ratio="wide">
                <img className="ecosystem-navigation-art" src={`/brand/ink-tide/scenes/${art}-small.webp`} alt="" aria-hidden="true" width={120} height={140} loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} />
              </span>
              <span className="picture-tile__label"><span>{short}</span></span>
            </NavLink>
          ))}
        </PictureGrid>
      </nav>
      {children}
      <details className="rounded-lg border border-line bg-panel">
        <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-bold text-fg-2">{bt("안내", "About")}</summary>
        <p className="max-w-3xl break-keep px-4 pb-4 text-sm leading-7 text-fg-2">{intro}</p>
      </details>
    </div>
  );
}
