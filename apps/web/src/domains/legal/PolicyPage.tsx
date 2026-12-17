import {
  CalendarDays,
  Check,
  Download,
  FileCheck2,
  FileText,
  Link2,
  Printer,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Fragment, useState } from "react";

import {
  formatPolicyDate,
  getStaticPolicyDocument,
  groupPolicySections,
  parsePolicyBlocks,
  policyPublicUrl,
  shortContentHash,
  splitBoldSegments,
  type PolicyBlock,
  type PolicyDocument,
  type PolicySlug,
} from "./policy-content";
import {
  buildPolicyClausesCsv,
  downloadPolicyClausesCsv,
  parsePolicyQuery,
} from "./policy-page-csv";
import { DocumentToneSurface } from "./document-tone-surface";
import { DocumentReadingProgress, LegalRelatedDocs } from "./LegalDocTools";
import { PrivacyPolicyLayout } from "./PrivacyPolicyLayout";
import "./policy-page.css";

import { SectionArt } from "@/shared/components/section-art";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("PolicyPage", ko, en);

const POLICY_SUMMARIES: Record<PolicySlug, { ko: readonly string[]; en: readonly string[] }> = {
  "terms-of-service": {
    ko: [
      "사용자가 만든 원고와 창작물의 권리는 원칙적으로 사용자에게 남습니다.",
      "안전한 운영과 법적 의무를 위해 필요한 최소 범위에서 서비스 이용을 제한할 수 있습니다.",
      "중요한 정책 변경은 시행 전에 알리고, 현재 배포본의 버전과 문서 ID를 함께 표시합니다.",
    ],
    en: [
      "Rights to manuscripts and creations you make stay with you as a rule.",
      "Service use may be limited to the minimum extent needed for safe operation and legal duties.",
      "Important policy changes are announced before they take effect, with the current release version and document ID shown.",
    ],
  },
  "privacy-policy": {
    ko: [
      "서비스 제공에 필요한 계정·이용 정보만 목적별로 구분해 처리합니다.",
      "기기 안 AI와 MediaPipe 처리는 되도록 브라우저 안에서 하고, 밖으로 보내는 범위는 따로 안내합니다.",
      "사용자는 개인정보의 열람과 정정, 삭제, 처리 제한을 요청할 수 있습니다.",
    ],
    en: [
      "Only account and usage information needed to provide the service is processed, separated by purpose.",
      "On-device AI and MediaPipe processing runs in the browser whenever possible, with transfer scope explained separately.",
      "You can request to view, correct or delete your personal data, and to limit its processing.",
    ],
  },
};

function policySectionId(index: number): string {
  return `policy-section-${index + 1}`;
}

function InlineText({ text }: { text: string }) {
  const segments = splitBoldSegments(text);
  return (
    <>
      {segments.map((segment, index) =>
        segment.bold ? (
          <strong key={index} className="font-semibold text-fg">
            {segment.text}
          </strong>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}

function PolicyBlockView({ block }: { block: PolicyBlock }) {
  if (block.kind === "heading") {
    return <h2 className="mb-2 text-base font-bold text-fg">{block.text}</h2>;
  }
  if (block.kind === "list") {
    const ListTag = block.ordered ? "ol" : "ul";
    return (
      <ListTag className={cn("space-y-1.5 pl-5", block.ordered ? "list-decimal" : "list-disc")}>
        {block.items.map((item, index) => (
          <li key={index}><InlineText text={item} /></li>
        ))}
      </ListTag>
    );
  }
  return <p><InlineText text={block.text} /></p>;
}

/** First-party policy body and its reviewed release identity. */
export function PolicyArticle({
  doc,
  focusableSections = false,
  filterQuery = "",
}: {
  doc: PolicyDocument;
  focusableSections?: boolean;
  filterQuery?: string;
}) {
  useBilingualI18nRevision();
  const sections = groupPolicySections(parsePolicyBlocks(doc.body));
  const effective = formatPolicyDate(doc.effectiveAt);
  const normalizedQuery = filterQuery.trim().toLowerCase();

  return (
    <>
      <div className="policy-page__article space-y-8 text-sm leading-7 text-fg-2">
        {sections.map((section, index) => {
          if (normalizedQuery) {
            const sectionText = [
              section.heading ?? "",
              ...section.blocks.map((b) => (b.kind === "list" ? b.items.join(" ") : b.text)),
            ]
              .join(" ")
              .toLowerCase();
            if (!sectionText.includes(normalizedQuery)) return null;
          }
          const id = section.heading ? policySectionId(index) : undefined;
          return (
            <section key={`${section.heading ?? "intro"}-${index}`} id={id} tabIndex={focusableSections && section.heading ? -1 : undefined} className="scroll-mt-28">
              {section.heading ? (
                <div className="group mb-3 flex items-start gap-2">
                  <h2 className="min-w-0 text-base font-bold leading-7 text-fg sm:text-lg">{section.heading}</h2>
                  <a
                    href={`#${id}`}
                    className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 opacity-70 transition hover:bg-panel hover:text-accent focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                    aria-label={bi(`${section.heading} 조항 링크`, `Link to clause: ${section.heading}`)}
                    title={bi("이 조항으로 연결", "Link to this clause")}
                  >
                    <Link2 size={14} aria-hidden="true" />
                  </a>
                </div>
              ) : null}
              <div className="space-y-3">
                {section.blocks.map((block, blockIndex) => <PolicyBlockView key={blockIndex} block={block} />)}
              </div>
            </section>
          );
        })}
      </div>
      <footer className="mt-10 rounded-2xl border border-line/60 bg-card/30 p-4 text-xs leading-relaxed text-fg-3">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <FileCheck2 size={14} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="font-medium text-fg-2">{bi("툰스튜디오 게시 정책", "ToonStudio published policy")}</span>
          <span>{doc.versionLabel}</span>
          {effective ? <span>{bi(`· 시행일 ${effective}`, `· Effective ${effective}`)}</span> : null}
          <span>{bi(`· 문서 ID `, `· Document ID `)}<code className="font-mono text-fg-2">{shortContentHash(doc.contentHash)}</code></span>
        </p>
        <p className="mt-2">{bi(
          "이 문서는 서비스 배포본에 포함된 검토 정책입니다. 외부 게시 서비스가 중단되어도 같은 내용으로 계속 제공됩니다.",
          "This document is the reviewed policy shipped with the service release. It keeps being served with the same content even if external publishing services go down.",
        )}</p>
      </footer>
    </>
  );
}

/** Kept for defensive route-level failures; the canonical link is first-party. */
export function PolicyErrorFallback({ slug, label, onRetry }: { slug: PolicySlug; label: string; onRetry?: () => void }) {
  return (
    <div className="mt-8 space-y-4">
      <ErrorState title={bi(`${label}을 표시하지 못했습니다.`, `Could not display ${label}.`)} message={bi("페이지를 새로고침하거나 잠시 후 다시 시도해 주십시오.", "Reload the page or try again in a moment.")} onRetry={onRetry} />
      <a href={policyPublicUrl(slug)} className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11" })}>{bi("자사 정책 페이지 다시 열기", "Reopen the first-party policy page")}</a>
    </div>
  );
}

function PolicyPageShell({ slug, eyebrow, fallbackName }: { slug: PolicySlug; eyebrow: string; fallbackName: string }) {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [query, setQuery] = useState(() =>
    typeof window === "undefined" ? "" : parsePolicyQuery(window.location.search),
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const doc = getStaticPolicyDocument(slug);
  const sections = groupPolicySections(parsePolicyBlocks(doc.body));
  const outline = sections.flatMap((section, index) => section.heading ? [{ id: policySectionId(index), label: section.heading }] : []);
  const effective = formatPolicyDate(doc.effectiveAt);
  const title = doc.name || fallbackName;
  useDocumentTitle(title);

  const updateQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setQuery(cleaned);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (cleaned.trim()) params.set("q", cleaned.trim());
      else params.delete("q");
      const qs = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`,
      );
    }
  };

  const handleCopyPolicyLink = async () => {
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

  const handlePrint = () => {
    // 검색 필터가 걸린 채 인쇄하면 일부 조항만 PDF에 담긴다. 전체 본문을 인쇄한다.
    if (query.trim()) {
      updateQuery("");
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()));
    } else {
      window.print();
    }
  };

  const handleExportCsv = () => {
    downloadPolicyClausesCsv(
      `toonstudio-${slug}-${locale}.csv`,
      buildPolicyClausesCsv(doc, locale),
    );
  };

  return (
    <DocumentToneSurface kind="legal">
      <Container size="wide" className="policy-page py-8 sm:py-12 lg:py-16">
        <DocumentReadingProgress />
        <header className="max-w-4xl">
          <p className="eyebrow text-accent">{eyebrow}</p>
          <h1 className="mt-3 text-balance break-keep font-sans text-[clamp(2rem,6vw,3.25rem)] font-bold leading-[1.1] tracking-[-0.045em] text-fg">{title}</h1>
          <div className="mt-5 flex flex-wrap gap-2 text-xs text-fg-2">
            {effective ? <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-card px-3"><CalendarDays size={14} aria-hidden="true" />{bi("시행일", "Effective")} {effective}</span> : null}
            <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-card px-3"><FileText size={14} aria-hidden="true" />{doc.versionLabel}</span>
            <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-card px-3 font-mono">ID {shortContentHash(doc.contentHash)}</span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 print:hidden">
            <label className="relative flex min-w-[200px] flex-1 items-center">
              <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
              <input
                type="search"
                data-testid="policy-clause-search"
                value={query}
                onChange={(event) => updateQuery(event.target.value)}
                placeholder={bi("조항 검색 (저작권, 해지, 면책…)", "Search clauses")}
                aria-label={bi("정책 조항 검색", "Search policy clauses")}
                className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none transition-colors focus:border-accent"
              />
            </label>
            <button
              type="button"
              data-testid="policy-copy-link"
              onClick={() => void handleCopyPolicyLink()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 hover:border-accent hover:text-fg"
            >
              {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
              {copiedLink ? bi("주소 복사됨", "Link copied") : bi("정책 주소 복사", "Copy policy link")}
            </button>
            <button
              type="button"
              data-testid="policy-export-csv"
              onClick={handleExportCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 hover:border-accent hover:text-fg"
            >
              <Download size={14} aria-hidden="true" />
              {bi("조항 목차 CSV", "Export clauses CSV")}
            </button>
          </div>
        </header>

        <SectionArt
          image="explore"
          className="mt-8 aspect-[21/9] w-full rounded-3xl border border-line object-cover print:hidden"
        />

        <section className="policy-page__summary mt-8 rounded-3xl border border-accent/25 bg-accent-soft/25 p-5 sm:p-7" aria-labelledby="policy-summary-title">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent/25 bg-card text-accent"><ShieldCheck size={19} aria-hidden="true" /></span>
            <div>
              <h2 id="policy-summary-title" className="font-display text-lg font-bold text-fg">{bi("먼저 보는 쉬운 말 요약", "A plain-language summary first")}</h2>
              <p className="mt-1 text-xs leading-6 text-fg-3">{bi("아래 요약은 이해를 돕기 위한 안내이며, 권리와 의무는 전체 정책 본문을 기준으로 합니다.", "The summary below is a guide to help understanding; rights and duties follow the full policy text.")}</p>
              {locale === "en" ? <p className="mt-1 text-xs leading-6 text-fg-3">The full policy text is provided in Korean, which is the authoritative version. The summary here is an English guide.</p> : null}
            </div>
          </div>
          <ul className="mt-5 grid gap-3 md:grid-cols-3">
            {bi(POLICY_SUMMARIES[slug].ko, POLICY_SUMMARIES[slug].en).map((item, index) => (
              <li key={item} className="rounded-2xl border border-line bg-card/80 p-4 text-sm leading-6 text-fg-2">
                <strong className="mb-2 block font-display text-xs text-accent">0{index + 1}</strong>{item}
              </li>
            ))}
          </ul>
        </section>

        <div className="policy-page__layout mt-10 grid gap-10 lg:grid-cols-[15rem_minmax(0,46rem)] lg:items-start lg:justify-between">
          <aside className="policy-page__toc print:hidden lg:sticky lg:top-24" aria-label={bi("정책 목차", "Policy outline")}>
            <div className="rounded-2xl border border-line bg-panel/60 p-4">
              <h2 className="font-display text-sm font-bold text-fg">{bi("문서 목차", "Contents")}</h2>
              <nav className="mt-3 max-h-[58dvh] overflow-y-auto pr-1">
                <ol className="space-y-1">
                  {outline.map((item, index) => (
                    <li key={item.id}>
                      <a href={`#${item.id}`} className="flex min-h-11 items-start gap-2 rounded-lg px-2 py-2.5 text-xs leading-5 text-fg-3 hover:bg-card hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
                        <span className="mt-px font-mono text-xs text-accent">{String(index + 1).padStart(2, "0")}</span>
                        <span>{item.label}</span>
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
              <button type="button" onClick={handlePrint} className="policy-page__print mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-card px-3 text-xs font-bold text-fg-2 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
                <Printer size={15} aria-hidden="true" />{bi("인쇄·PDF 저장", "Print / save as PDF")}
              </button>
            </div>
          </aside>
          <article lang="ko" aria-label={bi(`${title} 전체 본문`, "Full policy text")} className="min-w-0 max-w-[46rem]">
            <PolicyArticle doc={doc} filterQuery={query} />
          </article>
        </div>

        <div className="print:hidden"><LegalRelatedDocs currentHref={policyPublicUrl(slug)} /></div>
      </Container>
    </DocumentToneSurface>
  );
}

export function TermsPage() {
  return <PolicyPageShell slug="terms-of-service" eyebrow={bi("이용약관", "TERMS")} fallbackName="이용약관" />;
}

export function PrivacyPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [copiedLink, setCopiedLink] = useState(false);
  const doc = getStaticPolicyDocument("privacy-policy");
  const sections = groupPolicySections(parsePolicyBlocks(doc.body));
  const outline = sections.flatMap((section, index) => section.heading ? [{ id: policySectionId(index), label: section.heading }] : []);

  const handleCopyPrivacyLink = async () => {
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}${window.location.pathname}${window.location.hash}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
      }
    } catch {
      setCopiedLink(false);
    }
  };

  return (
    <>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-end gap-2 px-4 pt-3 print:hidden">
        <button
          type="button"
          data-testid="privacy-copy-link"
          onClick={() => void handleCopyPrivacyLink()}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 hover:border-accent hover:text-fg"
        >
          {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
          {copiedLink ? bi("주소 복사됨", "Link copied") : bi("방침 주소 복사", "Copy privacy link")}
        </button>
        <button
          type="button"
          data-testid="privacy-export-csv"
          onClick={() =>
            downloadPolicyClausesCsv(
              `toonstudio-privacy-policy-${locale}.csv`,
              buildPolicyClausesCsv(doc, locale),
            )
          }
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 hover:border-accent hover:text-fg"
        >
          <Download size={14} aria-hidden="true" />
          {bi("조항 목차 CSV", "Export clauses CSV")}
        </button>
      </div>
      <PrivacyPolicyLayout doc={doc} outline={outline} summaries={POLICY_SUMMARIES["privacy-policy"]}>
        <PolicyArticle doc={doc} focusableSections />
      </PrivacyPolicyLayout>
    </>
  );
}
