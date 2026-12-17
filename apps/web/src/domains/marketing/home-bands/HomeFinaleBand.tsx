import { CalendarDays, Clapperboard, Compass, Info, Plus } from "lucide-react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { serviceFlowNext } from "../public/intro-journey";
import { HOME_MORE_LINKS } from "./home-bands-content";
import type { HomeMoreLink } from "./home-bands-content";

const MORE_ICONS: Readonly<Record<HomeMoreLink["id"], typeof Info>> = {
  tour: Clapperboard,
  production: CalendarDays,
  discover: Compass,
};

/**
 * 마지막 컷 — 노을 지는 방파제와 단추 하나(새 작품: 형식을 고르는 시작 화면).
 * 처음 둘러보는 순서(홈 → 서비스 소개)와 투어·연재 관리·작품 찾기는 ⋯ 안에 있다.
 */
export function HomeFinaleBand({ motionAllowed }: { readonly motionAllowed: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const next = serviceFlowNext("home");
  const more: MoreItem[] = [
    ...(next ? [{ label: bi("서비스 소개", "About"), to: next.href, icon: Info }] : []),
    ...HOME_MORE_LINKS.map((link) => ({ label: bi(link.label.ko, link.label.en), to: link.href, icon: MORE_ICONS[link.id] })),
  ];

  return (
    <section className="home-finale" data-home-band="finale" data-home-motion={motionAllowed ? "on" : "off"} aria-labelledby="home-finale-title">
      <ScenePanel scene="sunset" ratio="fill" className="home-finale__scene" />
      <div className="home-finale__narration">
        <h2 id="home-finale-title" className="home-finale__title">{bi("연재", "Series")}</h2>
      </div>
      <div className="home-finale__dock">
        <Link href="/create" prefetch={false} className="scene-action home-finale__start" data-tone="fill">
          <Plus size={20} aria-hidden="true" />
          <span>{bi("새 작품", "New work")}</span>
        </Link>
        <MoreMenu label={bi("더보기", "More")} items={more} className="home-finale__more" />
      </div>
    </section>
  );
}
