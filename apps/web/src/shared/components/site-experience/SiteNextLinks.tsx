import { ArrowRight, ChevronDown } from "lucide-react";
import { useId } from "react";

import {
  resolveCreationJourneyGroupIdForPath,
  resolveCreationJourneyGroupMeta,
  splitJourneyPrimaryAndAuxiliary,
} from "@/shared/components/creation-journey-groups";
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
 * 본문 아래의 다음 작업. 목적지가 같은 링크는 한 번만 두고 3대 창작 여정(그리기 · 연재/팀 · 소재/배움)으로 구분한다.
 * 보조·실험실 이동 링크는 기본 닫힘 단일 깊이 <details>(더 둘러보기)로 접는다.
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
  const { primary, auxiliary } = splitJourneyPrimaryAndAuxiliary(merged);
  const primaryGroupIds = new Set(
    primary.map((link) => resolveCreationJourneyGroupIdForPath(link.href) ?? "assets-learn"),
  );
  const showPerItemJourneyLabel = primaryGroupIds.size > 1;
  const sharedGroupMeta = primaryGroupIds.size === 1
    ? resolveCreationJourneyGroupMeta([...primaryGroupIds][0]!)
    : null;

  return (
    <nav className="site-next-links" aria-labelledby={headingId} data-testid={testId}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 id={headingId} className="site-next-links__title">{bi("다음 작업", "Next")}</h2>
        {sharedGroupMeta ? (
          <span
            data-journey-group={sharedGroupMeta.id}
            className="text-xs font-medium text-fg-2 [word-break:keep-all]"
          >
            {bi(sharedGroupMeta.koLabel, sharedGroupMeta.enLabel)}
          </span>
        ) : null}
      </div>
      {primary.length > 0 ? (
        <ul className="site-next-links__list">
          {primary.map((link) => {
            const groupId = resolveCreationJourneyGroupIdForPath(link.href) ?? "assets-learn";
            const meta = resolveCreationJourneyGroupMeta(groupId);
            return (
              <li key={link.href} data-journey-group={groupId}>
                {showPerItemJourneyLabel ? (
                  <span className="block pt-2 text-xs font-medium text-fg-2 [word-break:keep-all]">
                    {bi(meta.koLabel, meta.enLabel)}
                  </span>
                ) : null}
                <Link href={link.href} className="site-next-links__link min-h-11 min-w-11 [word-break:keep-all]">
                  <NextMark href={link.href} />
                  <span>{bi(link.ko, link.en)}</span>
                  <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      {auxiliary.length > 0 ? (
        <details data-site-next-explore-more="true" className="group mt-3 border-t border-line pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-1 text-sm font-semibold text-fg-2 [word-break:keep-all] [&::-webkit-details-marker]:hidden hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            <span>
              {bi("더 둘러보기", "Explore more")}{" "}
              <span className="tabular-nums text-xs font-normal text-fg-2">({auxiliary.length})</span>
            </span>
            <ChevronDown
              size={16}
              strokeWidth={1.8}
              aria-hidden="true"
              className="shrink-0 transition-[transform] duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <ul className="site-next-links__list">
            {auxiliary.map((link) => {
              const groupId = resolveCreationJourneyGroupIdForPath(link.href) ?? "assets-learn";
              const meta = resolveCreationJourneyGroupMeta(groupId);
              return (
                <li key={link.href} data-journey-group={groupId}>
                  <span className="block pt-2 text-xs font-medium text-fg-2 [word-break:keep-all]">
                    {bi(meta.koLabel, meta.enLabel)}
                  </span>
                  <Link href={link.href} className="site-next-links__link min-h-11 min-w-11 [word-break:keep-all]">
                    <NextMark href={link.href} />
                    <span>{bi(link.ko, link.en)}</span>
                    <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </nav>
  );
}
