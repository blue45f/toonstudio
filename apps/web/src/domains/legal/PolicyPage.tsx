import {
  Check,
  Download,
  FileCheck2,
  Link2,
  ListTree,
  Printer,
  Search,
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
import { setAllPolicyClauses, usePolicyClauseDisclosure } from "./policy-clause-disclosure";
import { DocumentToneSurface } from "./document-tone-surface";
import "./legal-scene.css";
import { DocumentReadingProgress, LegalRelatedDocs } from "./LegalDocTools";
import { PrivacyPolicyLayout } from "./PrivacyPolicyLayout";
import "./policy-page.css";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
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

/** ⋯ 안의 공통 항목: 모두 펼치기, 인쇄, 조항 바로가기. */
function buildPolicyMoreItems(outline: readonly { id: string; label: string }[], extra: readonly MoreItem[], print = () => window.print()): MoreItem[] {
  return [
    { id: "expand", label: bi("모두 펼치기", "Expand all"), icon: ListTree, onSelect: () => setAllPolicyClauses(true) },
    { id: "collapse", label: bi("모두 접기", "Collapse all"), onSelect: () => setAllPolicyClauses(false) },
    { id: "print", label: bi("인쇄·PDF 저장", "Print / save as PDF"), icon: Printer, onSelect: print },
    { id: "support", label: bi("문의 안내", "Support guide"), href: "/support" },
    ...extra,
    ...outline.map((item) => ({ id: item.id, label: item.label, href: `#${item.id}` })),
  ];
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
  usePolicyClauseDisclosure();
  const sections = groupPolicySections(parsePolicyBlocks(doc.body));
  const effective = formatPolicyDate(doc.effectiveAt);
  const normalizedQuery = filterQuery.trim().toLowerCase();

  return (
    <>
      <div className="policy-page__article space-y-2 text-sm leading-7 text-fg-2">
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
          const blocks = section.blocks.map((block, blockIndex) => <PolicyBlockView key={blockIndex} block={block} />);
          return (
            <section key={`${section.heading ?? "intro"}-${index}`} id={id} tabIndex={focusableSections && section.heading ? -1 : undefined} className="scroll-mt-28">
              {section.heading ? (
                <details className="legal-fold policy-clause" open={normalizedQuery ? true : undefined}>
                  <summary>
                    <h2 className="min-w-0 text-base font-bold leading-7 text-fg">{section.heading}</h2>
                  </summary>
                  <div className="legal-doc-fold__body space-y-3">
                    {blocks}
                    <a
                      href={`#${id}`}
                      className="inline-grid size-11 place-items-center rounded-lg text-fg-3 hover:bg-panel hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                      aria-label={bi(`${section.heading} 조항 링크`, `Link to clause: ${section.heading}`)}
                      title={bi("이 조항으로 연결", "Link to this clause")}
                    >
                      <Link2 size={14} aria-hidden="true" />
                    </a>
                  </div>
                </details>
              ) : (
                <details className="legal-fold policy-clause" open={normalizedQuery ? true : undefined}>
                  <summary>{bi("시행 안내", "About this version")}</summary>
                  <div className="legal-doc-fold__body space-y-3">{blocks}</div>
                </details>
              )}
            </section>
          );
        })}
      </div>
      <footer className="mt-6 border-t border-line pt-4 text-xs leading-relaxed text-fg-3">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <FileCheck2 size={14} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="font-medium text-fg-2">{bi("툰스튜디오 게시 정책", "ToonStudio published policy")}</span>
          <span>{doc.versionLabel}</span>
          {effective ? <span>{bi(`· 시행일 ${effective}`, `· Effective ${effective}`)}</span> : null}
          <span>{bi(`· 문서 ID `, `· Document ID `)}<code className="font-mono text-fg-2">{shortContentHash(doc.contentHash)}</code></span>
        </p>
        <p className="mt-2">{bi(
          "이 문서는 서비스 배포본에 포함된 검토 정책입니다.",
          "This document is the reviewed policy shipped with the service release.",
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

function PolicyPageShell({ slug, fallbackName }: { slug: PolicySlug; fallbackName: string }) {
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
  const title = locale === "en"
    ? (slug === "terms-of-service" ? "Terms of Service" : "Privacy Policy")
    : (doc.name || fallbackName);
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

  // 찾기로 걸러 둔 채 인쇄하면 조항이 빠진다. 거르기를 풀고 전체를 인쇄한다.
  const handlePrint = () => {
    if (!query.trim()) {
      window.print();
      return;
    }
    updateQuery("");
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()));
  };

  const handleExportCsv = () => {
    downloadPolicyClausesCsv(
      `toonstudio-${slug}-${locale}.csv`,
      buildPolicyClausesCsv(doc, locale),
    );
  };

  const more = buildPolicyMoreItems(outline, [
    { id: "copy", label: copiedLink ? bi("주소 복사됨", "Link copied") : bi("정책 주소 복사", "Copy policy link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyPolicyLink() },
    { id: "csv", label: bi("조항 목차 CSV", "Export clauses CSV"), icon: Download, onSelect: handleExportCsv },
  ], handlePrint);

  return (
    <DocumentToneSurface kind="legal">
      <div className="legal-scene policy-page">
        <DocumentReadingProgress />
        <SceneHead scene="pact" size="strip" title={title} more={more} moreLabel={bi("더보기", "More")}>
          <label className="legal-scene__search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              data-testid="policy-clause-search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder={bi("저작권, 해지, 면책", "Search clauses")}
              aria-label={bi("정책 조항 검색", "Search policy clauses")}
            />
          </label>
        </SceneHead>
        <SurfaceTelemetryAudioHud
          className="print:hidden"
          testId="policy-telemetry-hud"
          audioButtonTestId="policy-telemetry-audio-btn"
          locale={locale}
          title={bi("정책 조항 구조 브리핑", "Policy clause structure brief")}
          summaryBadge={`ID ${shortContentHash(doc.contentHash)}`}
          segments={[
            { id: "clauses", label: bi("문서 조항", "Clauses"), value: outline.length, tone: "accent" },
            { id: "summary", label: bi("핵심 요약", "Key points"), value: POLICY_SUMMARIES[slug].ko.length, tone: "good" },
            { id: "filter", label: bi("검색 필터", "Query filter"), value: query.trim() ? 1 : 0, tone: "cool" },
          ]}
        />
        <PolicySummary slug={slug} effective={effective} />
        <article lang="ko" aria-label={bi(`${title} 전체 본문`, "Full policy text")} className="min-w-0">
          <PolicyArticle doc={doc} filterQuery={query} />
        </article>
        <div className="print:hidden"><LegalRelatedDocs currentHref={policyPublicUrl(slug)} /></div>
      </div>
    </DocumentToneSurface>
  );
}

/** 쉬운 말 요약. 본문이 아니라 길잡이라 펼침 안에 둔다. 시행일은 접어도 보인다. */
function PolicySummary({ slug, effective }: { slug: PolicySlug; effective: string | null }) {
  useBilingualI18nRevision();
  return (
    <details className="legal-fold policy-page__summary">
      <summary>
        <span>{bi("쉬운 요약", "Summary")}</span>
        {effective ? <span className="ml-auto text-xs font-normal text-fg-3">{bi("시행일", "Effective")} {effective}</span> : null}
      </summary>
      <section aria-labelledby="policy-summary-title" className="legal-doc-fold__body">
        <h2 id="policy-summary-title" className="sr-only">{bi("먼저 보는 쉬운 말 요약", "A plain-language summary first")}</h2>
        <ul className="space-y-2 pl-5 list-disc text-sm leading-6 text-fg-2">
          {bi(POLICY_SUMMARIES[slug].ko, POLICY_SUMMARIES[slug].en).map((item) => <li key={item}>{item}</li>)}
        </ul>
        <p className="text-xs leading-6 text-fg-3">{bi("권리와 의무는 아래 조항 본문을 기준으로 합니다.", "Binding rights and duties follow the full clauses below.")}</p>
      </section>
    </details>
  );
}

export function TermsPage() {
  return <PolicyPageShell slug="terms-of-service" fallbackName="이용약관" />;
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

  const more = buildPolicyMoreItems(outline, [
    { id: "copy", label: copiedLink ? bi("주소 복사됨", "Link copied") : bi("방침 주소 복사", "Copy privacy link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyPrivacyLink() },
    {
      id: "csv",
      label: bi("조항 목차 CSV", "Export clauses CSV"),
      icon: Download,
      onSelect: () => downloadPolicyClausesCsv(`toonstudio-privacy-policy-${locale}.csv`, buildPolicyClausesCsv(doc, locale)),
    },
  ]);

  return (
    <PrivacyPolicyLayout doc={doc} more={more} summaries={POLICY_SUMMARIES["privacy-policy"]}>
      <PolicyArticle doc={doc} focusableSections />
    </PrivacyPolicyLayout>
  );
}
