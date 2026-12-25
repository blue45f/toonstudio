import { ArrowLeft, Compass, HelpCircle, Upload } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { MARKET_HOME_SECTIONS, type MarketHomeSection } from "./market-home-section";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { Container } from "@/shared/components/section";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SECTION_SCENE: Record<Exclude<MarketHomeSection, "buy">, SceneId> = {
  explore: "map",
  sell: "share",
  guide: "lesson",
};

const SECTION_ICON = { explore: Compass, sell: Upload, guide: HelpCircle } as const;

/**
 * 둘러보기·공유·안내 화면의 머리. 장면 한 장과 제목, 마켓으로 돌아가는 길 하나.
 * 다른 목적 화면은 더보기에 있고, 이동·뒤로가기는 실제 주소 기록으로 처리한다.
 */
export function MarketHomeSectionNavigation({ section }: { readonly section: MarketHomeSection }) {
  const t = useBilingual("MarketHomeSectionNavigation");
  const location = useLocation();
  const navigate = useNavigate();
  const previousScreen = useRef(section);
  const selected = MARKET_HOME_SECTIONS.find((item) => item.id === section) ?? MARKET_HOME_SECTIONS[0];

  useEffect(() => {
    if (previousScreen.current === section) return;
    previousScreen.current = section;
    const heading = document.querySelector<HTMLElement>("main h1, h1");
    if (!heading) return;
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }, [section]);

  const hrefFor = (target: MarketHomeSection) => {
    const params = new URLSearchParams(location.search);
    if (target === "buy") params.delete("section");
    else params.set("section", target);
    const query = params.toString();
    return `${location.pathname}${query ? `?${query}` : ""}${location.hash}`;
  };

  if (section === "buy") return null;

  const more: MoreItem[] = MARKET_HOME_SECTIONS.filter((item) => item.id !== "buy" && item.id !== section).map((item) => ({
    label: t(item.label[0], item.label[1]),
    icon: SECTION_ICON[item.id as Exclude<MarketHomeSection, "buy">],
    onSelect: () => navigate(hrefFor(item.id), { state: location.state as unknown }),
  }));

  return (
    <Container size="wide" className="market-home-purpose">
      <Link
        to={hrefFor("buy")}
        state={location.state}
        className="market-home-purpose__back"
        aria-label={t("마켓 · 소재 찾기로 이동", "Market · Back to materials")}
      >
        <ArrowLeft size={20} aria-hidden="true" />
        <span>{t("마켓", "Market")}</span>
      </Link>
      <SceneHead
        scene={SECTION_SCENE[section]}
        size="strip"
        title={t(selected.label[0], selected.label[1])}
        more={more}
        moreLabel={t("다른 화면", "Other screens")}
      />
    </Container>
  );
}
