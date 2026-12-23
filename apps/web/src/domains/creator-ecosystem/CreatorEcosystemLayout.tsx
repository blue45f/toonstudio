import { useLocation } from "react-router-dom";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { ReactNode } from "react";

import "./creator-ecosystem-illustrated.css";

const NAV_ITEMS = [
  { to: "/ecosystem/education", ko: "성장 · 교육", en: "Growth" },
  { to: "/ecosystem/collaboration", ko: "비즈니스 · 협업", en: "Business" },
  { to: "/ecosystem/fandom", ko: "팬덤 · 코스프레", en: "Fandom" },
  { to: "/ecosystem/library", ko: "라이브러리", en: "Library" },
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
  const { pathname } = useLocation();
  const branches = (
    <SceneSwitch
      label={bt("창작자 생태계 메뉴", "Creator ecosystem menu")}
      items={NAV_ITEMS.map(({ to, ko, en }) => ({ id: to, label: bt(ko, en), to, active: pathname === to }))}
    />
  );
  return (
    <div className="creator-ecosystem-illustrated mx-auto w-full max-w-7xl space-y-4 px-4 py-4 text-fg sm:px-6 sm:py-6">
      <SceneHead scene={scene} size="strip" title={title} action={action} more={more} corner={corner ? <div className="flex flex-wrap gap-2">{branches}{corner}</div> : branches} moreLabel={bt("더보기", "More")} />
      {children}
      <details className="rounded-lg border border-line bg-panel">
        <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-bold text-fg-2">{bt("안내", "About")}</summary>
        <p className="max-w-3xl break-keep px-4 pb-4 text-sm leading-7 text-fg-2">{intro}</p>
      </details>
    </div>
  );
}
