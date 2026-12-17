import {
  Ban,
  Check,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileSearch,
  Link2,
  MailQuestion,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildCrawlerPolicyCsv,
  downloadCrawlerPolicyCsv,
  parseCrawlerPolicyQueryParam,
  type CrawlerPolicyCsvRow,
} from "./crawler-policy-csv";
import { DocumentReadingProgress, LegalDocAnchor, LegalDocOutline, LegalRelatedDocs } from "./LegalDocTools";
import { DocumentToneSurface } from "./document-tone-surface";

import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { SectionArt } from "@/shared/components/section-art";
import { Container } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("CrawlerPolicyPage", ko, en);

const COLLECTION_CHANNELS = [
  {
    id: "api",
    ko: ["공식 API·오픈데이터", "제공기관이 문서화한 REST·GraphQL API와 공개 데이터 파일을 우선 사용합니다."],
    en: ["Official APIs & open data", "We prefer documented REST/GraphQL APIs and open data files from the providing organizations."],
  },
  {
    id: "standards",
    ko: ["개방형 표준", "OAI-PMH, SPARQL, IIIF, RSS·Atom처럼 자동 이용을 위해 공개된 표준 인터페이스를 사용합니다."],
    en: ["Open standards", "We use standard interfaces published for automated use, like OAI-PMH, SPARQL, IIIF and RSS·Atom."],
  },
  {
    id: "owner-feeds",
    ko: ["소유자 직접 피드", "출판사나 CP, 작가가 도메인 소유를 확인하고 제공한 카탈로그와 업데이트 피드를 수집합니다."],
    en: ["Owner-provided feeds", "We collect catalog and update feeds provided by publishers, CPs and creators after verifying domain ownership."],
  },
  {
    id: "reviewed-metadata",
    ko: ["검토된 공개 메타데이터", "공식 기계 인터페이스가 없을 때에만 robots.txt와 이용조건을 검토하고 공개 페이지의 최소 메타데이터를 제한적으로 확인합니다."],
    en: ["Reviewed public metadata", "Only when no official machine interface exists do we review robots.txt and terms of use, and check the minimum metadata of public pages."],
  },
] as const;

const COLLECTED_FIELDS = {
  ko: [
    "작품, 도서, 행사의 제목과 공식 원문 주소",
    "공식 작가, 저자, 출판사, 제작기관",
    "ISBN, 판본, 언어, 발행일과 공개일, 접수일",
    "Schema.org JSON-LD와 Open Graph의 공개 메타데이터",
    "자료별 이용조건, 출처표시 문구, 조회 시각",
  ],
  en: [
    "Titles of works/books/events and their official canonical URLs",
    "Official creators, authors, publishers and producing organizations",
    "ISBN, edition, language, publication/release/receipt dates",
    "Public metadata from Schema.org JSON-LD and Open Graph",
    "Per-source usage terms, attribution wording and lookup timestamps",
  ],
} as const;

const NEVER_COLLECTED = {
  ko: [
    "로그인이나 개인 쿠키가 필요한 정보",
    "성인인증이나 CAPTCHA, 봇 차단을 우회해 얻는 정보",
    "웹툰 회차 본문·원고 컷·유료 미리보기",
    "댓글과 리뷰 작성자의 프로필, 구매 내역 같은 개인정보",
    "모바일 앱이나 JavaScript 번들에서 역공학한 비공개 API",
  ],
  en: [
    "Information requiring login or personal cookies",
    "Information obtained by bypassing age verification, CAPTCHA or bot blocking",
    "Webtoon episode bodies, manuscript cuts and paid previews",
    "Personal data such as comment/review author profiles and purchase history",
    "Private APIs reverse-engineered from mobile apps or JavaScript bundles",
  ],
} as const;

const RIGHTS_COLUMNS = [
  {
    id: "access",
    ko: ["접근", "robots, 로그인, 차단 여부"],
    en: ["Access", "robots, login and blocking status"],
  },
  {
    id: "storage",
    ko: ["저장", "약관, 저작권, 개인정보"],
    en: ["Storage", "Terms, copyright and privacy"],
  },
  {
    id: "use",
    ko: ["활용", "표시, 수정, AI, 상업 이용"],
    en: ["Reuse", "Display, modification, AI and commercial use"],
  },
] as const;

export function CrawlerPolicyPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseCrawlerPolicyQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

  useDocumentTitle(bi("크롤러 정책", "Crawler Policy"));

  const updateQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) {
      next.set("q", cleaned.trim());
    } else {
      next.delete("q");
    }
    setSearchParams(next, { replace: true });
  };

  const normalizedQuery = query.trim().toLowerCase();
  const visibleChannels = normalizedQuery
    ? COLLECTION_CHANNELS.filter((item) => `${item.ko.join(" ")} ${item.en.join(" ")}`.toLowerCase().includes(normalizedQuery))
    : COLLECTION_CHANNELS;
  const collectedItems = bi(COLLECTED_FIELDS.ko, COLLECTED_FIELDS.en);
  const visibleCollected = normalizedQuery
    ? collectedItems.filter((item) => item.toLowerCase().includes(normalizedQuery))
    : collectedItems;
  const neverItems = bi(NEVER_COLLECTED.ko, NEVER_COLLECTED.en);
  const visibleNever = normalizedQuery
    ? neverItems.filter((item) => item.toLowerCase().includes(normalizedQuery))
    : neverItems;
  const visibleRights = normalizedQuery
    ? RIGHTS_COLUMNS.filter((col) => `${col.ko.join(" ")} ${col.en.join(" ")}`.toLowerCase().includes(normalizedQuery))
    : RIGHTS_COLUMNS;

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
    const rows: CrawlerPolicyCsvRow[] = [
      ...visibleChannels.map((item) => {
        const [title, detail] = locale === "en" ? item.en : item.ko;
        return {
          category: locale === "en" ? "Collection Channel" : "수집 채널",
          title,
          detail,
        };
      }),
      ...visibleCollected.map((item, idx) => ({
        category: locale === "en" ? "Verified Public Metadata" : "확인 공개 정보",
        title: `#${idx + 1}`,
        detail: item,
      })),
      ...visibleNever.map((item, idx) => ({
        category: locale === "en" ? "Never Collected / Bypassed" : "수집·우회 금지",
        title: `#${idx + 1}`,
        detail: item,
      })),
      ...visibleRights.map((col) => {
        const [title, detail] = locale === "en" ? col.en : col.ko;
        return {
          category: locale === "en" ? "Rights Separation" : "권리 분리 검토",
          title,
          detail,
        };
      }),
    ];
    downloadCrawlerPolicyCsv(
      `toonstudio-crawler-policy-${locale}.csv`,
      buildCrawlerPolicyCsv(rows, locale),
    );
  };

  const outline = [
    { id: "crawler-section-identity", label: bi("수집 봇 식별 정보", "Crawler identity") },
    { id: "crawler-section-channels", label: bi("사용하는 수집 채널", "Collection channels we use") },
    { id: "crawler-section-collected", label: bi("확인하는 공개 정보", "Public information we verify") },
    { id: "crawler-section-never", label: bi("수집하거나 우회하지 않는 정보", "Information we never collect or bypass for") },
    { id: "crawler-section-rights", label: bi("접근 허용과 재사용 권리는 다릅니다", "Permission to access is not a right to reuse") },
    { id: "crawler-section-requests", label: bi("정정, 삭제, 수집 중지 요청", "Correction, removal and opt-out requests") },
  ];

  return (
    <DocumentToneSurface kind="legal">
      <Container size="prose" className="py-10 sm:py-14">
        <DocumentReadingProgress />
        <header>
          <p className="eyebrow text-accent">{bi("공개 데이터 수집 · 투명성", "DATA COLLECTION · TRANSPARENCY")}</p>
          <h1 className="mt-2 text-balance font-display text-[clamp(1.8rem,7vw,2.25rem)] font-bold tracking-tight text-fg sm:text-5xl">
            {bi("공개 데이터를 정직하게 연결합니다", "Connecting public data honestly")}
          </h1>
          <p className="mt-4 text-base leading-8 text-fg-2">
            {bi(
              "ToonStudio는 작품 본문을 복제하는 서비스가 아닙니다. 공식 API와 오픈데이터, 소유자가 직접 제공한 피드를 먼저 쓰고, 공개 웹을 확인할 때도 접근할 수 있는지, 저장할 수 있는지, 표시하거나 상업적으로 써도 되는지를 따로 검토합니다. 배포된 서비스는 외부 사이트를 실시간으로도 주기적으로도 수집하지 않으며, 갱신이 필요하면 운영자가 별도 환경에서 직접 실행하고 검토합니다.",
              "ToonStudio is not a service that reproduces full work content. We prefer official APIs, open data and owner-provided feeds, and even when checking the public web we review accessibility, storability and display/commercial-use rights as separate criteria. The deployed service never crawls external sites in real time or on a schedule; when an update is needed, an operator runs and reviews it manually in a separate environment.",
            )}
          </p>
        </header>

        <SectionArt
          image="explore"
          className="mt-6 aspect-[21/9] w-full rounded-2xl border border-line object-cover"
        />

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-card/70 px-3.5 py-2.5">
          <label className="relative flex min-w-[200px] flex-1 items-center">
            <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
            <input
              type="search"
              data-testid="crawler-policy-search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder={bi("정책 항목 검색 (API, robots, ISBN, 쿠키…)", "Filter policy rules (API, robots, ISBN…)")}
              aria-label={bi("크롤러 정책 항목 검색", "Filter crawler policy rules")}
              className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none transition-colors focus:border-accent"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="crawler-policy-copy-link"
              onClick={() => void handleCopyLink()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
            >
              {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
              {copiedLink ? bi("주소 복사됨", "Link copied") : bi("정책 주소 복사", "Copy link")}
            </button>
            <button
              type="button"
              data-testid="crawler-policy-export-csv"
              onClick={handleExportCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
            >
              <Download size={14} aria-hidden="true" />
              {bi("정책 기준 CSV", "Export policy CSV")}
            </button>
          </div>
        </div>

        <LegalDocOutline sections={outline} />

        <section id="crawler-section-identity" className="mt-10 scroll-mt-28 rounded-2xl border border-line bg-panel/50 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <FileSearch size={19} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-2">
                <h2 className="min-w-0 flex-1 text-lg font-bold text-fg">{bi("수집 봇 식별 정보", "Crawler identity")}</h2>
                <LegalDocAnchor id="crawler-section-identity" label={bi("수집 봇 식별 정보", "Crawler identity")} />
              </div>
              <p className="mt-2 text-sm leading-7 text-fg-2">
                {bi("자동 요청은 일반 브라우저로 가장하지 않고 아래 User-Agent로 식별합니다.", "Automated requests never pretend to be a regular browser; they identify with the User-Agent below.")}
              </p>
              {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
              <code tabIndex={0} role="region" aria-label={bi("User-Agent 문자열", "User-Agent string")} className="mt-3 block overflow-x-auto rounded-xl border border-line bg-canvas p-3 text-xs leading-6 text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                ToonStudio/1.0 (+https://www.toonstudio.cloud/about/crawler)
              </code>
            </div>
          </div>
        </section>

        <section id="crawler-section-channels" className="mt-10 scroll-mt-28">
          <div className="flex items-center gap-2">
            <Database size={19} className="text-accent" aria-hidden="true" />
            <h2 className="min-w-0 flex-1 text-xl font-bold text-fg">{bi("사용하는 수집 채널", "Collection channels we use")}</h2>
            <LegalDocAnchor id="crawler-section-channels" label={bi("사용하는 수집 채널", "Collection channels we use")} />
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {visibleChannels.map((item) => {
              const [title, body] = bi(item.ko, item.en);
              return (
                <article key={item.id} className="rounded-2xl border border-line bg-card/40 p-5">
                  <CheckCircle2 size={18} className="text-good" aria-hidden="true" />
                  <h3 className="mt-3 font-bold text-fg">{title}</h3>
                  <p className="mt-2 text-sm leading-7 text-fg-2">{body}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section className="mt-10 grid gap-4 sm:grid-cols-2">
          <article id="crawler-section-collected" className="scroll-mt-28 rounded-2xl border border-line bg-card/40 p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-good" aria-hidden="true" />
              <h2 className="min-w-0 flex-1 font-bold text-fg">{bi("확인하는 공개 정보", "Public information we verify")}</h2>
              <LegalDocAnchor id="crawler-section-collected" label={bi("확인하는 공개 정보", "Public information we verify")} />
            </div>
            <ul className="mt-4 space-y-3 text-sm leading-6 text-fg-2">
              {visibleCollected.map((item) => <li key={item} className="flex gap-2"><span aria-hidden="true">·</span><span>{item}</span></li>)}
            </ul>
          </article>
          <article id="crawler-section-never" className="scroll-mt-28 rounded-2xl border border-danger/30 bg-danger/5 p-5">
            <div className="flex items-center gap-2">
              <Ban size={18} className="text-danger" aria-hidden="true" />
              <h2 className="min-w-0 flex-1 font-bold text-fg">{bi("수집하거나 우회하지 않는 정보", "Information we never collect or bypass for")}</h2>
              <LegalDocAnchor id="crawler-section-never" label={bi("수집하거나 우회하지 않는 정보", "Information we never collect or bypass for")} />
            </div>
            <ul className="mt-4 space-y-3 text-sm leading-6 text-fg-2">
              {visibleNever.map((item) => <li key={item} className="flex gap-2"><span aria-hidden="true">·</span><span>{item}</span></li>)}
            </ul>
          </article>
        </section>

        <section id="crawler-section-rights" className="mt-10 scroll-mt-28 space-y-4 rounded-2xl border border-line bg-panel/50 p-5 sm:p-6">
          <div className="flex items-start gap-2">
            <h2 className="min-w-0 flex-1 text-xl font-bold text-fg">{bi("접근 허용과 재사용 권리는 다릅니다", "Permission to access is not a right to reuse")}</h2>
            <LegalDocAnchor id="crawler-section-rights" label={bi("접근 허용과 재사용 권리는 다릅니다", "Permission to access is not a right to reuse")} />
          </div>
          <p className="text-sm leading-7 text-fg-2">
            {bi(
              "robots.txt가 경로 접근을 허용하더라도 이미지 캐시, 본문 저장, 수정, AI 입력, 상업 이용, 재배포까지 허용된 것으로 판단하지 않습니다. 자료마다 메타데이터 표시, 썸네일 표시, 프로젝트 가져오기, 상업 이용이 가능한지를 따로 기록하고, 확인되지 않은 권리는 기본적으로 막습니다.",
              "Even when robots.txt permits path access, we do not assume it also permits image caching, content storage, modification, AI input, commercial use or redistribution. For every source we record metadata display, thumbnail display, project import and commercial-use eligibility separately, and block unconfirmed rights by default.",
            )}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {visibleRights.map((column) => {
              const [title, body] = bi(column.ko, column.en);
              return (
                <div key={column.id} className="rounded-xl border border-line bg-canvas p-4">
                  <strong className="text-sm text-fg">{title}</strong>
                  <p className="mt-1 text-xs leading-5 text-fg-2">{body}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section id="crawler-section-requests" className="mt-10 scroll-mt-28 rounded-2xl border border-line bg-card/40 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <MailQuestion size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-2">
                <h2 className="min-w-0 flex-1 text-lg font-bold text-fg">{bi("정정, 삭제, 수집 중지 요청", "Correction, removal and opt-out requests")}</h2>
                <LegalDocAnchor id="crawler-section-requests" label={bi("정정, 삭제, 수집 중지 요청", "Correction, removal and opt-out requests")} />
              </div>
              <p className="mt-2 text-sm leading-7 text-fg-2">
                {bi(
                  "권리자나 데이터 제공자는 대상 URL과 요청 근거를 보내 정정, 노출 중지, 캐시 삭제 또는 재수집 방지를 요청할 수 있습니다. 확인 중인 자료는 우선 공개 노출을 중지하고 처리 이력을 남깁니다.",
                  "Rightsholders and data providers can request corrections, delisting, cache deletion or re-collection prevention by sending the target URL and the basis for the request. While under review, we first suspend public exposure and keep a handling record.",
                )}
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link href="/contact" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent">
                  {bi("문의하기", "Contact us")} <ExternalLink size={14} aria-hidden="true" />
                </Link>
                <Link href="/about/data" className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2 text-sm font-semibold text-fg hover:bg-raised">
                  {bi("데이터 제공처 보기", "View data sources")}
                </Link>
                <Link href="/copyright" className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2 text-sm font-semibold text-fg hover:bg-raised">
                  {bi("저작권 안내", "Copyright notice")}
                </Link>
              </div>
            </div>
          </div>
        </section>

        <LegalRelatedDocs currentHref="/about/crawler" />
      </Container>
    </DocumentToneSurface>
  );
}
