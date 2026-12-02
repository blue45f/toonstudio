import { getActiveI18nLocale, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowUpRight, BookOpen, CalendarDays, Compass, Images, Library, MessageCircle, PenTool, Search, Store } from "lucide-react";
import { useId, useState } from "react";
import { useLocation } from "react-router-dom";

import { SiteAtelierChapter } from "./SiteAtelierChapter";
import { useSiteExperience } from "./site-experience-context";
import { EXPERIENCE_DESTINATIONS, nextExperienceDestinations } from "./site-experience-model";
import { resolveIllustratedCardMetaForPath } from "./site-art-card-meta";
import { SiteJourneyDisclosure } from "../SiteJourneyDisclosure";
import Link from "@/shared/navigation/router-link";
import "./site-art-ui.css";


const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SiteNextSteps", ko, en);

const ICONS = { discover: Compass, research: Search, learn: BookOpen, market: Store, showcase: Images, community: MessageCircle, calendar: CalendarDays, library: Library };

/** Illustrated, contextual exits keep discoveries connected to actual drawing. */
export function SiteNextSteps() {
  useBilingualI18nRevision();
  const { pathname } = useLocation();

  const locale = getActiveI18nLocale() === "ko" ? "ko" : "en";
  const headingId = useId();
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const settings = useSiteExperience();
  const destinations = nextExperienceDestinations(pathname);
  if (!settings || !destinations.length) return null;
  return (
    <SiteJourneyDisclosure key={pathname} onOpenChange={setDisclosureOpen}>
    <section className="site-next-steps" aria-labelledby={headingId} data-testid="site-next-steps">
      <SiteAtelierChapter pathname={pathname} locale={locale} />
      <div className="site-next-steps__heading">
        <div>
          <p className="site-next-steps__eyebrow [word-break:keep-all]">{bi("다음 여정", "Your next chapter")}</p>
          <h2 id={headingId} className="[word-break:keep-all]">{bi("영감을 다음 장면으로", "Turn inspiration into your next scene")}</h2>
          <p className="[word-break:keep-all]">{bi("지금의 발견을 학습과 재료, 새로운 작품으로 이어가세요.", "Connect your discoveries with techniques, materials and new stories.")}</p>
        </div>
        <button type="button" className="site-experience-toggle min-h-11 [word-break:keep-all]" aria-pressed={settings.mode === "calm"}
          onClick={() => settings.setMode(settings.mode === "vivid" ? "calm" : "vivid")}
          title={bi("배경과 장식 효과를 줄여요. 시스템의 모션 감소 설정도 항상 따라요.", "Reduce decorative effects. System reduced-motion settings are always respected.")}>
          {bi("차분한 화면", "Calm appearance")}
        </button>
      </div>
      <nav className="site-next-steps__grid" aria-label={bi("다음 활동 추천", "Suggested next destinations")}>
        {destinations.map((id, index) => {
          const destination = EXPERIENCE_DESTINATIONS[id];
          const Icon = ICONS[destination.icon];
          const [title, description] = bi((destination).ko, (destination).en);
          const nbCard = resolveIllustratedCardMetaForPath(destination.href);
          return (
            <Link href={destination.href} className="site-next-steps__card min-h-11 [word-break:keep-all]" key={id} data-tone={index} data-atelier-card={nbCard.cardId}>
              <span className="site-next-steps__art" aria-hidden="true">{disclosureOpen && nbCard.src640 ? <img src={nbCard.src640} srcSet={nbCard.srcSet} sizes="(max-width: 767px) calc(100% - 48px), 320px" alt="" width={640} height={360} loading="lazy" decoding="async" /> : null}<span>0{index + 1} · {nbCard.stageBadge[locale]}</span></span>
              <span className="site-next-steps__icon"><Icon size={18} strokeWidth={1.5} aria-hidden="true" /></span>
              <span className="site-next-steps__copy"><strong>{title}</strong><span>{description}</span></span>
              <ArrowUpRight className="site-next-steps__arrow" size={16} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          );
        })}
      </nav>
      <div className="site-next-steps__drawing">
        <div className="[word-break:keep-all]"><span>{bi("그리는 사람들을 위한 작업실", "A studio for people who draw")}</span><p>{bi("영감을 모았다면, 이제 내 선으로 그려 보세요.", "You have the inspiration. Make your own mark.")}</p></div>
        <Link href="/studio" className="min-h-11 [word-break:keep-all]"><PenTool size={16} strokeWidth={1.5} aria-hidden="true" />{bi("전문 드로잉 작업실 열기", "Open the drawing studio")}<ArrowUpRight size={16} strokeWidth={1.5} aria-hidden="true" /></Link>
      </div>
    </section>
    </SiteJourneyDisclosure>
  );
}
