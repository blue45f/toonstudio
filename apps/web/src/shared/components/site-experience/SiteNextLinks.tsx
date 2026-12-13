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

/** 경로의 첫 구간이 같은 작업은 같은 그림 기호를 쓴다. */
function NextMark({ href }: { readonly href: string }) {
  const section = href.split(/[/?#]/u)[1];
  const shape = section === "market" || section === "research"
    ? "m3 7 9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4"
    : section === "community" || section === "collaborate"
      ? "M3 4h18v13H10l-5 4v-4H3zM7 9h10M7 13h6"
      : section === "learn" || section === "library" || section === "story-lab"
        ? "M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1zM12 6v14"
        : section === "create" || section === "studio"
          ? "M4 20l1-5L17 3l4 4L9 19zM14 6l4 4M5 15l4 4"
          : "M3 3h18v18H3zM3 10h18M11 10v11M14 3v7";
  return (
    <svg className="site-next-links__icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={shape} />
    </svg>
  );
}

/**
 * 본문 아래의 다음 작업. 목적지가 같은 링크는 한 번만 둔다.
 * 본문 안에 같은 성격의 줄(SiteArtSurfaceSpotlight)이 있으면 그 링크를 뒤에 합쳐 한 줄로 그리고, 본문 안 줄은 숨는다.
 */
export function SiteNextLinks({ links, testId = "site-next-links" }: { readonly links: readonly SiteNextLink[]; readonly testId?: string }) {
  useBilingualI18nRevision();
  const headingId = useId();
  const active = links.length > 0;
  useRegisterNextLinksHost(active);
  const { extraLinks } = useSiteNextLinksSnapshot();
  if (!active) return null;
  const destinations = new Map<string, SiteNextLink>();
  for (const link of [...links, ...extraLinks]) {
    if (!destinations.has(link.href)) destinations.set(link.href, link);
  }
  const merged = Array.from(destinations.values());
  return (
    <nav className="site-next-links" aria-labelledby={headingId} data-testid={testId}>
      <h2 id={headingId} className="site-next-links__title">{bi("다음 작업", "Next")}</h2>
      <ul className="site-next-links__list">
        {merged.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="site-next-links__link min-h-11 min-w-11 [word-break:keep-all]">
              <NextMark href={link.href} />
              <span>{bi(link.ko, link.en)}</span>
              <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
