import { ArrowRight } from "lucide-react";
import { useId } from "react";
import { useLocation } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";
import Link from "@/shared/navigation/router-link";

import {
  getSiteArtCard,
  type SiteArtCardId,
  type SiteArtInteractiveLens,
  resolveSiteArtCardForPath,
} from "./site-art-ui-pack";
import { useRegisterInlineNextLinks, useSiteNextLinksSnapshot } from "./site-next-links-store";
import "./site-art-ui.css";

export interface SiteArtSurfaceSpotlightProps {
  readonly cardId?: SiteArtCardId;
  readonly pathname?: string;
  /** 예전 그림 카드의 배치 옵션. 지금은 모양이 하나라 쓰지 않는다(호출부 호환용). */
  readonly compact?: boolean;
  readonly collapsible?: boolean;
  readonly defaultOpen?: boolean;
  readonly defaultLensId?: SiteArtInteractiveLens["id"];
  readonly className?: string;
}

/**
 * 화면 안 '다음 작업' 줄. 예전 스포트라이트 카드(생성형 그림·궤도 장식·렌즈 단추·단계 그림·"스마트 AI 보조" 띠·알약)를
 * 걷어 내고, 카드가 안내하던 목적지 링크만 글자로 남긴다. 지금 화면으로 가는 링크는 빼서 같은 곳을 두 번 가리키지 않는다.
 * 본문 아래 '다음 작업' 줄(SiteNextLinks)이 있는 화면에서는 링크를 그 줄에 넘기고 여기서는 그리지 않는다(한 화면에 한 줄).
 */
export function SiteArtSurfaceSpotlight({ cardId, pathname, className = "" }: SiteArtSurfaceSpotlightProps) {
  const location = useLocation();
  const lang = useI18n((state) => state.lang) ?? "ko";
  const isEn = !lang.toLowerCase().startsWith("ko");
  const headingId = useId();
  const currentPath = trimTrailingSlashes(pathname ?? location.pathname) || "/";
  const card = cardId ? getSiteArtCard(cardId) : resolveSiteArtCardForPath(currentPath);
  const links = card.lenses.filter((lens, index, all) =>
    lens.ctaHref !== currentPath && all.findIndex((other) => other.ctaHref === lens.ctaHref) === index);
  useRegisterInlineNextLinks(
    `spotlight:${card.cardId}`,
    links.map((lens) => ({ href: lens.ctaHref, ko: lens.ctaLabel.ko, en: lens.ctaLabel.en })),
  );
  const { hostCount } = useSiteNextLinksSnapshot();
  if (links.length === 0 || hostCount > 0) return null;

  return (
    <nav
      className={`site-shortcuts ${className}`.trim()}
      aria-labelledby={headingId}
      data-site-shortcuts={card.cardId}
      data-own-control-size="true"
    >
      <h2 id={headingId} className="site-shortcuts__title">{isEn ? "Next" : "다음 작업"}</h2>
      <ul className="site-shortcuts__list">
        {links.map((lens) => (
          <li key={lens.id}>
            <Link href={lens.ctaHref} className="site-shortcuts__link min-h-11 min-w-11 [word-break:keep-all]" data-site-shortcut={lens.id}>
              <span>{isEn ? lens.ctaLabel.en : lens.ctaLabel.ko}</span>
              <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
