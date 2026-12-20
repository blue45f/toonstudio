import { Building2, Check, Download, HandCoins, Handshake, Link2, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import "./legal-story-hero.css";
import "./support-us-i18n";
import {
  buildSupportUsChannelsCsv,
  downloadSupportUsCsv,
  parseSupportUsQueryParam,
} from "./support-us-csv";
import { SupporterCheckoutPanel } from "./SupporterCheckoutPanel";
import { SupporterTransparencyPanel } from "./SupporterTransparencyPanel";

import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { PublicStoryHero } from "@/shared/components/public-story-hero";
import { Container } from "@/shared/components/section";
import { useI18n, useT } from "@/shared/lib/i18n";

const PRINCIPLE_KEYS = [
  "supportUs.principles.hosted",
  "supportUs.principles.noWallet",
  "supportUs.principles.noSecurities",
  "supportUs.principles.noDonationReceipt",
] as const;

export function SupportUsPage() {
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseSupportUsQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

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

  return (
    <Container size="wide" className="legal-story-hero-page py-8 sm:py-12 lg:py-16">
      <PublicStoryHero
        purpose="rights"
        eyebrow={t("supportUs.hero.eyebrow")}
        title={t("supportUs.hero.title")}
        description={t("supportUs.hero.description")}
        image="materials"
        imageAlt="ToonStudio creator workspace materials"
        caption="SUPPORTER · SPONSORSHIP · CLEAR BOUNDARIES"
      >
        <a
          href="#supporter-checkout"
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-bold text-on-accent transition-colors hover:bg-accent-2"
        >
          {t("supportUs.hero.checkout")}
          <HandCoins size={16} aria-hidden="true" />
        </a>
        <Link
          href="/support-creators"
          className="ml-4 inline-flex min-h-12 items-center gap-2 text-sm font-semibold text-fg-2 hover:text-accent"
        >
          {t("supportUs.hero.creators")}
          <HandCoins size={16} aria-hidden="true" />
        </Link>
        <Link
          href="/business?type=sponsorship"
          className="ml-4 inline-flex min-h-12 items-center gap-2 text-sm font-semibold text-fg-2 hover:text-accent"
        >
          {t("supportUs.hero.sponsor")}
          <Handshake size={16} aria-hidden="true" />
        </Link>
      </PublicStoryHero>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-card/70 px-3.5 py-2.5">
        <label className="relative flex min-w-[200px] flex-1 items-center">
          <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
          <input
            type="search"
            data-testid="support-us-search"
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder={locale === "en" ? "Filter boundary principles" : "운영 원칙 키워드 검색"}
            aria-label={locale === "en" ? "Filter supporter principles" : "서포터 운영 원칙 검색"}
            className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none transition-colors focus:border-accent"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="support-us-copy-link"
            onClick={() => void handleCopyLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
          >
            {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            {locale === "en" ? (copiedLink ? "Link copied" : "Copy guide link") : (copiedLink ? "주소 복사됨" : "응원 안내 주소 복사")}
          </button>
          <button
            type="button"
            data-testid="support-us-export-csv"
            onClick={handleExportCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
          >
            <Download size={14} aria-hidden="true" />
            {locale === "en" ? "Export channels CSV" : "후원 경로·원칙 CSV"}
          </button>
        </div>
      </div>

      <section
        className="mt-8 grid gap-4 lg:grid-cols-3"
        aria-label={t("supportUs.documentTitle")}
      >
        <article className="rounded-3xl border border-accent/35 bg-accent-soft/45 p-6">
          <p className="text-xs font-bold tracking-normal text-accent [word-break:keep-all]">
            {t("supportUs.individual.kicker")}
          </p>
          <div className="mt-4 flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl border border-line bg-card text-accent">
              <HandCoins size={22} aria-hidden="true" />
            </span>
            <h2 className="text-xl font-bold text-fg">
              {t("supportUs.individual.title")}
            </h2>
          </div>
          <p className="mt-4 text-sm leading-7 text-fg-2">
            {t("supportUs.individual.body")}
          </p>
          <p className="mt-4 rounded-xl border border-line bg-card/70 px-4 py-3 text-sm font-semibold text-fg">
            {t("supportUs.individual.enabled")}
          </p>
        </article>

        <article className="rounded-3xl border border-line bg-card p-6">
          <p className="text-xs font-bold tracking-normal text-accent [word-break:keep-all]">
            {t("supportUs.business.kicker")}
          </p>
          <div className="mt-4 flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl border border-line bg-panel text-accent">
              <Building2 size={22} aria-hidden="true" />
            </span>
            <h2 className="text-xl font-bold text-fg">
              {t("supportUs.business.title")}
            </h2>
          </div>
          <p className="mt-4 text-sm leading-7 text-fg-2">
            {t("supportUs.business.body")}
          </p>
          <Link
            href="/business?type=sponsorship"
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-panel px-4 text-sm font-bold text-fg transition-colors hover:border-accent/45 hover:text-accent"
          >
            {t("supportUs.business.cta")}
          </Link>
        </article>

        <article className="rounded-3xl border border-line bg-card p-6">
          <p className="text-xs font-bold tracking-normal text-accent [word-break:keep-all]">
            {t("supportUs.donation.kicker")}
          </p>
          <div className="mt-4 flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl border border-line bg-panel text-accent">
              <ShieldCheck size={22} aria-hidden="true" />
            </span>
            <h2 className="text-xl font-bold text-fg">
              {t("supportUs.donation.title")}
            </h2>
          </div>
          <p className="mt-4 text-sm leading-7 text-fg-2">
            {t("supportUs.donation.body")}
          </p>
        </article>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section
          className="rounded-3xl border border-line bg-card p-6 sm:p-7"
          aria-labelledby="support-boundaries-title"
        >
          <h2
            id="support-boundaries-title"
            className="text-xl font-bold text-fg"
          >
            {t("supportUs.principles.title")}
          </h2>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2">
            {visiblePrincipleKeys.map((key) => (
              <li
                key={key}
                className="flex gap-3 rounded-2xl border border-line bg-panel/55 p-4 text-sm leading-6 text-fg-2"
              >
                <ShieldCheck
                  size={18}
                  className="mt-0.5 shrink-0 text-accent"
                  aria-hidden="true"
                />
                <span>{t(key)}</span>
              </li>
            ))}
          </ul>
        </section>

        <aside
          id="supporter-status"
          className="rounded-3xl border border-line bg-panel/65 p-6"
        >
          <p className="text-xs font-bold tracking-normal text-accent [word-break:keep-all]">
            {t("supportUs.status.title")}
          </p>
          <h2 className="mt-2 text-lg font-bold text-fg">
            {t("supportUs.status.enabledTitle")}
          </h2>
          <p className="mt-3 text-sm leading-7 text-fg-2">
            {t("supportUs.status.enabledBody")}
          </p>
        </aside>
      </div>

      <SupporterTransparencyPanel />

      <SupporterCheckoutPanel />

      <section
        className="mt-6 rounded-3xl border border-line bg-card p-6 sm:p-7"
        aria-labelledby="support-legal-title"
      >
        <h2 id="support-legal-title" className="text-xl font-bold text-fg">
          {t("supportUs.legal.title")}
        </h2>
        <p className="mt-3 text-sm leading-7 text-fg-2">
          {t("supportUs.legal.body")}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <p className="rounded-2xl border border-line bg-panel/55 p-4 text-sm leading-6 text-fg-2">
            {t("supportUs.legal.tax")}
          </p>
          <p className="rounded-2xl border border-line bg-panel/55 p-4 text-sm leading-6 text-fg-2">
            {t("supportUs.legal.refund")}
          </p>
        </div>
        <div className="mt-5 flex flex-wrap gap-4 text-sm font-semibold">
          <Link href="/terms" className="inline-flex min-h-11 items-center text-accent hover:underline">
            {t("route.terms")}
          </Link>
          <Link href="/privacy" className="inline-flex min-h-11 items-center text-accent hover:underline">
            {t("route.privacy")}
          </Link>
          <Link href="/business" className="inline-flex min-h-11 items-center text-accent hover:underline">
            {t("route.business")}
          </Link>
        </div>
      </section>
    </Container>
  );
}
