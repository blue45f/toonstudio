import { ArrowLeft, ArrowRight, Clapperboard, Download, Presentation } from "lucide-react";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { INTRO_SECTION } from "./public/intro-tokens";
import { IR_BRIEF_SECTIONS as SECTIONS, IR_BRIEF_GROUPS as GROUPS, resolveIrBriefSection } from "./ir-brief-navigation";

const BriefContext = createContext("overview");


/** 본문은 한 목적 안에서 한 항목씩 읽고, 기존 발표·파일 링크는 어디서든 찾을 수 있다. */
export function IrBriefLayout({ children, more = [], onPresent }: {
  readonly children: ReactNode;
  readonly more?: readonly MoreItem[];
  readonly onPresent: (trigger: HTMLElement | null) => void;
}) {
  const bi = useBilingualLocalizer("IrBriefLayout"), location = useLocation();
  const selected = resolveIrBriefSection(location.search, location.hash);
  const section = SECTIONS.find(item => item.id === selected);
  const previous = useRef(selected);
  const href = (id: string) => {
    const query = new URLSearchParams(location.search);
    if (id === "overview") query.delete("brief"); else query.set("brief", id);
    return `${location.pathname}${query.size ? `?${query}` : ""}${id === "overview" ? "" : `#ir-${id}-title`}`;
  };
  useEffect(() => {
    if (previous.current === selected) return;
    previous.current = selected;
    const target = document.getElementById(selected === "overview" ? "ir-brief-title" : `ir-${selected}-title`);
    if (!target) return;
    if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
    target.focus();
  }, [selected]);
  const index = SECTIONS.findIndex(item => item.id === selected), next = SECTIONS[index + 1], prior = SECTIONS[index - 1];
  return <BriefContext.Provider value={selected}>
    <SceneHead
      scene="unveil"
      size={section ? "strip" : "hero"}
      title={section ? bi(section.ko, section.en) : bi("투자 소개", "Investor brief")}
      titleId="ir-brief-title"
      action={{
        label: bi("발표 시작", "Start presenting"),
        icon: Presentation,
        onSelect: () => onPresent(document.querySelector<HTMLElement>(".scene-head .scene-action")),
      }}
      moreLabel={bi("더보기", "More")}
      more={[
        { id: "ir-present", label: bi("전체 발표 · 24씬", "Full presentation · 24 scenes"), icon: Clapperboard, href: "/ir/present" },
        { id: "ir-downloads", label: bi("자료 받기", "Get the deck"), icon: Download, href: href("downloads") },
        ...more,
      ]}
      corner={<SceneSwitch
        label={bi("투자 소개 주제", "Investor topics")}
        items={[{ id: "overview", ko: "개요", en: "Overview" }, ...SECTIONS].map(item => ({
          id: item.id, label: bi(item.ko, item.en), to: href(item.id), active: selected === item.id,
        }))}
      />}
    />
    <PageExtra><p>{bi("웹툰 기획부터 연재·운영까지 연결하는 브라우저 제작 OS. 궁금한 주제를 골라 읽어 보세요.", "A browser production OS connecting webtoon planning, publishing and operations. Choose a topic to read.")}</p></PageExtra>
    {section ? null : <nav aria-label={bi("투자 소개 목적 고르기", "Choose an investor topic")} className="my-4 grid gap-2 sm:grid-cols-3">
      {GROUPS.map(group => <Link key={group.id} href={href(group.start)} title={bi(group.detailKo, group.detailEn)} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 text-fg hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <strong>{bi(group.ko, group.en)}</strong><ArrowRight size={18} aria-hidden />
      </Link>)}
    </nav>}
    {children}
    {section ? <nav aria-label={bi("소개 읽기 이동", "Read the brief")} className="mt-6 flex flex-wrap justify-between gap-3 border-t border-line py-5">
      <Link href={href(prior?.id ?? "overview")} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-fg"><ArrowLeft size={16} aria-hidden />{prior ? bi(prior.ko, prior.en) : bi("소개 목차", "Brief contents")}</Link>
      <Link href={href(next?.id ?? "overview")} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-fg">{next ? bi(next.ko, next.en) : bi("소개 목차", "Brief contents")}<ArrowRight size={16} aria-hidden /></Link>
    </nav> : null}
  </BriefContext.Provider>;
}

export function IrBriefSection({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  const selected = useContext(BriefContext);
  if (selected !== id) return null;
  return <section className={INTRO_SECTION} aria-labelledby={id === "overview" ? "ir-brief-title" : `ir-${id}-title`} data-ir-brief-section={id}>{children}</section>;
}
