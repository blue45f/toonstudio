import { ArrowRight } from "lucide-react";
import { useId } from "react";

import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useRegisterNextLinksHost, useSiteNextLinksSnapshot } from "./site-next-links-store";
import "./site-next-links.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SiteNextLinks", ko, en);

export interface SiteNextLink {
  readonly href: string;
  readonly ko: string;
  readonly en: string;
}

/**
 * 본문 아래 '다음 작업' 글자 링크 줄. 그림·번호·접기 없이 보여 준다.
 * 본문 안에 같은 성격의 줄(SiteArtSurfaceSpotlight)이 있으면 그 링크를 뒤에 합쳐 한 줄로 그리고, 본문 안 줄은 숨는다.
 */
export function SiteNextLinks({ links, testId = "site-next-links" }: { readonly links: readonly SiteNextLink[]; readonly testId?: string }) {
  useBilingualI18nRevision();
  const headingId = useId();
  const active = links.length > 0;
  useRegisterNextLinksHost(active);
  const { extraLinks } = useSiteNextLinksSnapshot();
  if (!active) return null;
  const own = new Set(links.map((link) => link.href));
  const merged = [...links, ...extraLinks.filter((link) => !own.has(link.href))];
  return (
    <nav className="site-next-links" aria-labelledby={headingId} data-testid={testId}>
      <h2 id={headingId} className="site-next-links__title">{bi("다음 작업", "Next")}</h2>
      <ul className="site-next-links__list">
        {merged.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="site-next-links__link min-h-11 min-w-11 [word-break:keep-all]">
              <span>{bi(link.ko, link.en)}</span>
              <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
