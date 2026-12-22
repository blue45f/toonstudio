import { Building2, Check, Download, HandCoins, Handshake, Link2, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import "./legal-scene.css";
import "./support-us.css";
import "./support-us-i18n";
import {
  buildSupportUsChannelsCsv,
  downloadSupportUsCsv,
  parseSupportUsQueryParam,
} from "./support-us-csv";
import { useFoldOpen } from "./use-fold-open";
import { SupporterCheckoutPanel } from "./SupporterCheckoutPanel";
import { useLegalHashDisclosure } from "./use-legal-hash-disclosure";
import { SupporterTransparencyPanel } from "./SupporterTransparencyPanel";

import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useI18n, useT } from "@/shared/lib/i18n";

const PRINCIPLE_KEYS = [
  "supportUs.principles.hosted",
  "supportUs.principles.noWallet",
  "supportUs.principles.noSecurities",
  "supportUs.principles.noDonationReceipt",
] as const;

const WAYS = [
  { id: "individual", scene: "stall", ko: "한 번 후원", en: "One-time" },
  { id: "business", scene: "baton", ko: "기업 협찬", en: "Sponsor" },
  { id: "donation", scene: "door", ko: "안 해도 무료", en: "Still free" },
] as const;

export function SupportUsPage() {
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseSupportUsQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

  useLegalHashDisclosure();
  useDocumentTitle(t("supportUs.documentTitle"));

  const updateQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) next.set("q", cleaned.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const normalizedQuery = query.trim().toLowerCase();
  const visiblePrincipleKeys = normalizedQuery
    ? PRINCIPLE_KEYS.filter((key) => t(key).toLowerCase().includes(normalizedQuery))
    : PRINCIPLE_KEYS;

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
      }
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportCsv = () => {
    const channels = [
      {
        id: "individual",
        title: t("supportUs.individual.title"),
        summary: t("supportUs.individual.body"),
        href: "/support-us#supporter-checkout",
      },
      {
        id: "business",
        title: t("supportUs.business.title"),
        summary: t("supportUs.business.body"),
        href: "/business?type=sponsorship",
      },
      {
        id: "donation",
        title: t("supportUs.donation.title"),
        summary: t("supportUs.donation.body"),
        href: "/support-us#support-legal-title",
      },
    ];
    const principles = visiblePrincipleKeys.map((key) => t(key));
    downloadSupportUsCsv(
      `toonstudio-support-us-${locale}.csv`,
      buildSupportUsChannelsCsv(channels, principles, locale),
    );
  };

  const principleFold = useFoldOpen(Boolean(normalizedQuery));
  const more: MoreItem[] = [
    { label: t("supportUs.hero.creators"), to: "/support-creators", icon: Handshake },
    { label: t("supportUs.hero.sponsor"), to: "/business?type=sponsorship", icon: Building2 },
    { label: locale === "en" ? (copiedLink ? "Link copied" : "Copy guide link") : (copiedLink ? "주소 복사됨" : "응원 안내 주소 복사"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyLink() },
    { label: locale === "en" ? "Export channels CSV" : "후원 경로·원칙 CSV", icon: Download, onSelect: handleExportCsv },
  ];

  return (
    <div className="legal-scene support-us">
      <SceneHead
        scene="warm"
        size="strip"
        title={locale === "en" ? "Support us" : "응원하기"}
        titleId="support-us-title"
        action={{ label: locale === "en" ? "Contribute" : "후원하기", href: "#supporter-checkout", icon: HandCoins }}
        more={more}
        moreLabel={locale === "en" ? "More" : "더보기"}
      />

      <PageExtra>
        <p className="m-0 font-bold text-fg">{t("supportUs.hero.title")}</p>
        <p className="m-0 text-sm leading-6 text-fg-2">{t("supportUs.hero.description")}</p>
      </PageExtra>

      {/* 세 갈래: 돈이 어디로 가고 무엇이 달라지지 않는지 그림으로 먼저 보인다. */}
      <section className="support-us__ways" aria-label={t("supportUs.documentTitle")}>
        {WAYS.map((way) => (
          <details key={way.id} className="support-us__way">
            <summary>
              <ScenePanel scene={way.scene} ratio="photo" playback="hover" decorative />
              <span>{locale === "en" ? way.en : way.ko}</span>
            </summary>
            <div className="support-us__way-body">
              <h2>{t(`supportUs.${way.id}.title`)}</h2>
              <p>{t(`supportUs.${way.id}.body`)}</p>
              {way.id === "individual" ? <p className="font-semibold text-fg">{t("supportUs.individual.enabled")}</p> : null}
              {way.id === "business" ? (
                <Link href="/business?type=sponsorship" className="inline-flex min-h-11 items-center font-bold text-accent hover:underline">
                  {t("supportUs.business.cta")}
                </Link>
              ) : null}
            </div>
          </details>
        ))}
      </section>

      <SupporterCheckoutPanel />

      <SupporterTransparencyPanel />

      <div className="legal-scene__folds">
        <details className="legal-fold" {...principleFold}>
          <summary><h2 className="text-base font-bold">{t("supportUs.principles.title")}</h2><span className="legal-fold__count">{visiblePrincipleKeys.length}</span></summary>
          <label className="legal-scene__search mx-4 mt-3">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              data-testid="support-us-search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder={locale === "en" ? "Find" : "원칙 찾기"}
              aria-label={locale === "en" ? "Filter supporter principles" : "서포터 운영 원칙 검색"}
            />
          </label>
          <ul>
            {visiblePrincipleKeys.map((key) => (
              <li key={key}><ShieldCheck size={18} aria-hidden="true" /><span>{t(key)}</span></li>
            ))}
          </ul>
        </details>
        <details id="supporter-status" className="legal-fold">
          <summary><h2 className="text-base font-bold">{t("supportUs.status.title")}</h2></summary>
          <div className="legal-doc-fold__body space-y-2 text-sm leading-7 text-fg-2">
            <p className="font-bold text-fg">{t("supportUs.status.enabledTitle")}</p>
            <p>{t("supportUs.status.enabledBody")}</p>
          </div>
        </details>
        <details className="legal-fold">
          <summary><h2 id="support-legal-title" className="text-base font-bold">{t("supportUs.legal.title")}</h2></summary>
          <div className="legal-doc-fold__body space-y-3 text-sm leading-7 text-fg-2">
            <p>{t("supportUs.legal.body")}</p>
            <p>{t("supportUs.legal.tax")}</p>
            <p>{t("supportUs.legal.refund")}</p>
            <p className="flex flex-wrap gap-x-5">
              <Link href="/terms" className="inline-flex min-h-11 items-center">{t("route.terms")}</Link>
              <Link href="/privacy" className="inline-flex min-h-11 items-center">{t("route.privacy")}</Link>
              <Link href="/business" className="inline-flex min-h-11 items-center">{t("route.business")}</Link>
            </p>
          </div>
        </details>
      </div>
    </div>
  );
}
