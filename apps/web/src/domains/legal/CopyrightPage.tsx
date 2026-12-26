import { BUSINESS_INFO } from "@toonstudio/contracts/business";
import { ArrowRight, ChevronDown, Download, Link2, Printer, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildCopyrightSectionsCsv,
  downloadCopyrightSectionsCsv,
  parseCopyrightQueryParam,
} from "./copyright-sections-csv";
import { DocumentReadingProgress, LegalRelatedDocs } from "./LegalDocTools";
import { useLegalHashDisclosure } from "./use-legal-hash-disclosure";
import { DocumentToneSurface } from "./document-tone-surface";
import "./legal-scene.css";

// copyright.* 사전은 셸 번들에서 분리돼 이 모듈 평가 시점에 동기 등록된다.
import "./copyright-i18n";
import { copyPageAddress } from "./copy-page-address";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { GoogleVidsWalkthroughDock } from "@/shared/components/GoogleVidsWalkthroughDock";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("CopyrightPage", ko, en);

// 저작권·콘텐츠 안내(/copyright).
export function CopyrightPage() {
  const t = useT();
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseCopyrightQueryParam(searchParams.get("q")));

  useLegalHashDisclosure();
  useDocumentTitle(bi("저작권·콘텐츠 안내", "Copyright & Content Notice"));

  const sections = [
    {
      id: "copyright-section-sources",
      title: t("copyright.section1.title"),
      body: t("copyright.section1.body"),
    },
    {
      id: "copyright-section-covers",
      title: t("copyright.section2.title"),
      body: t("copyright.section2.body"),
    },
    {
      id: "copyright-section-metrics",
      title: t("copyright.section3.title"),
      body: bi(
        "네이버 웹툰의 별점은 실제로 수집한 값입니다. 조회수와 관심수는 공개 집계가 비공개로 바뀌어 추정값(≈)으로 표기합니다. 다른 플랫폼의 평점, 조회수, 완독률 같은 일부 지표도 추정값(≈)으로 표기하고, 추정값은 따로 구분해 표시합니다.",
        "Star ratings for Naver Webtoon are actually collected values; views and interest counts are shown as estimates (≈) because public aggregation was switched off. Some metrics from other platforms — ratings, views, completion rates — are also estimates (≈), always marked clearly as such.",
      ),
    },
    {
      id: "copyright-section-rights",
      title: t("copyright.section4.title"),
      body: bi(
        "작품마다 메타데이터와 표지의 권리는 해당 플랫폼과 권리자에게 있습니다. 서비스는 이를 정보 제공과 인용 목적으로 쓰며, 출처인 플랫폼 링크를 함께 제공합니다.",
        "Rights to each work's metadata and covers belong to the respective platform and rightsholders. The service uses them for informational and quotation purposes, always with a source (platform) link.",
      ),
    },
    {
      id: "copyright-section-takedown",
      title: t("copyright.section5.title"),
      body: t("copyright.section5.body"),
    },
  ];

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
  const visibleSections = normalizedQuery
    ? sections.filter((section) => `${section.title} ${section.body} ${section.id}`.toLowerCase().includes(normalizedQuery))
    : sections;

  /** 검색으로 걸러 낸 조항으로도 갈 수 있게, 바로가기를 누르면 검색을 푼다. */
  const showAllSections = () => {
    if (query) updateQuery("");
  };

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    await copyPageAddress(shareUrl);
  };

  const handleExportCsv = () => {
    const rows = (visibleSections.length > 0 ? visibleSections : sections).map((section) => ({
      id: section.id,
      title: section.title,
      body: section.body,
    }));
    downloadCopyrightSectionsCsv(
      `toonstudio-copyright-notice-${locale}.csv`,
      buildCopyrightSectionsCsv(rows, locale),
    );
  };

  const more: MoreItem[] = [
    { id: "print", label: bi("인쇄·PDF 저장", "Print / save as PDF"), icon: Printer, onSelect: () => window.print() },
    { id: "copy", label: bi("안내 주소 복사", "Copy link"), icon: Link2, onSelect: () => void handleCopyLink() },
    { id: "csv", label: bi("조항 요약 CSV", "Export notice CSV"), icon: Download, onSelect: handleExportCsv },
    ...sections.map((section) => ({ id: section.id, label: section.title, href: `#${section.id}`, onSelect: showAllSections })),
  ];

  return (
    <DocumentToneSurface kind="legal">
      <div className="legal-scene">
        <DocumentReadingProgress />
        <SceneHead scene="seal" size="strip" title={bi("저작권 안내", "Copyright")}
          action={{ label: bi("삭제·정정 요청", "Request removal"), href: "#copyright-section-takedown", icon: Trash2, onSelect: showAllSections }}
          more={more} moreLabel={bi("더보기", "More")}>
          <label className="legal-scene__search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              data-testid="copyright-section-search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder={bi("추정값, 권리, 삭제", "Search clauses")}
              aria-label={bi("저작권 안내 조항 검색", "Search copyright notice clauses")}
            />
          </label>
        </SceneHead>

        <section
          aria-labelledby="copyright-quick-takedown-heading"
          className="rounded-xl border border-line bg-panel p-4"
        >
          <h2
            id="copyright-quick-takedown-heading"
            className="text-sm font-bold text-fg [word-break:keep-all]"
          >
            {bi("권리 침해 바로 접수", "Quick rights takedown")}
          </h2>
          <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-fg-3 [word-break:keep-all]">
                {bi("저작권법 제103조 신고 이메일", "Copyright Act Art. 103 email")}
              </dt>
              <dd className="mt-1">
                <a
                  href={`mailto:${BUSINESS_INFO.email}`}
                  className="inline-flex min-h-11 items-center break-all font-semibold text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {BUSINESS_INFO.email}
                </a>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-fg-3 [word-break:keep-all]">
                {bi("1차 확인·조치", "Initial review & action")}
              </dt>
              <dd className="mt-1 inline-flex min-h-11 items-center font-semibold text-fg tabular-nums [word-break:keep-all]">
                {bi("접수 후 24~48시간 내", "Within 24–48 hours")}
              </dd>
            </div>
            <div className="flex items-end min-w-0">
              <Link
                href="/support"
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11 w-full justify-center gap-1.5 sm:w-auto",
                })}
              >
                {bi("비공개 문의 바로 열기", "Open private support")}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </dl>
        </section>

        <div className="space-y-2 text-sm leading-relaxed text-fg-2">
          {visibleSections.map((section) => (
            <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`} tabIndex={-1} className="scroll-mt-28">
              <details className="legal-fold legal-clause" open={normalizedQuery ? true : undefined}>
                <summary>
                  <h2 id={`${section.id}-heading`} className="min-w-0 text-base font-bold text-fg">{section.title}</h2>
                </summary>
                <div className="legal-doc-fold__body space-y-3">
                  <p>{section.body}</p>
                  {section.id === "copyright-section-takedown" ? (
                  <div className="space-y-3 border-t border-line pt-3 text-sm leading-relaxed text-fg-2">
                    <p className="font-semibold text-fg">
                      {bi(
                        "저작권법 제103조 복제·전송 중단 및 재개(Counter-Notice) 수령인 공지",
                        "Designated Copyright Agent (Korean Copyright Act Art. 103)",
                      )}
                    </p>
                    <ul className="list-disc space-y-1 pl-4">
                      <li>
                        {bi(
                          `수령인: ${BUSINESS_INFO.name} 저작권 담당자 ${BUSINESS_INFO.ceo}`,
                          `Designated Agent: ${BUSINESS_INFO.ceo} (Copyright Officer, ${BUSINESS_INFO.name})`,
                        )}
                      </li>
                      <li>
                        {bi(
                          `주소: ${BUSINESS_INFO.address}`,
                          `Address: ${BUSINESS_INFO.address}`,
                        )}
                      </li>
                      <li>
                        {bi(
                          `이메일(비회원 권리자 전용 접수 포함): ${BUSINESS_INFO.email}`,
                          `Email (including non-member rightsholder submissions): ${BUSINESS_INFO.email}`,
                        )}
                      </li>
                      <li>
                        {bi(
                          `전화: ${BUSINESS_INFO.phone}`,
                          `Phone: ${BUSINESS_INFO.phone}`,
                        )}
                      </li>
                      <li>
                        {bi(
                          "임시조치 및 쌍방 통보: 권리 소명자료·침해 URL·연락처 접수 후 24~48시간 이내에 지체 없이 복제·전송을 중단하고 권리주장자와 게시자 양측에 통보합니다.",
                          "Takedown & Dual Notice: Upon receiving ownership proof, infringing URL, and contact details, provisional removal is performed within 24–48 hours with notification to both claimant and uploader.",
                        )}
                      </li>
                      <li>
                        {bi(
                          "복제·전송 재개(Counter-Notice) 절차: 게시자는 저작권법 제103조 제3항 및 시행령 제42조에 따라 정당한 권리 소명자료를 첨부해 재개를 요청할 수 있으며, 수령인은 권리주장자에게 재개 예정일을 통보한 뒤 법정 절차에 따라 재개합니다.",
                          "Counter-Notice Restoration: Uploaders may request restoration with supporting rights evidence under Art. 103(3); the agent notifies the claimant of the scheduled restoration date per statutory procedure.",
                        )}
                      </li>
                    </ul>
                    <div className="pt-1">
                      <Link href="/support#support-chat" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
                        {bi("비공개 문의 열기", "Open private support")} <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                ) : null}
                  <a
                    href={`#${section.id}`}
                    className="inline-grid size-11 place-items-center rounded-lg text-fg-3 hover:bg-panel hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                    aria-label={bi(`${section.title} 섹션 링크`, `Link to section: ${section.title}`)}
                    title={bi("이 섹션으로 연결", "Link to this section")}
                  >
                    <Link2 size={14} aria-hidden="true" />
                  </a>
                </div>
              </details>
            </section>
          ))}
        </div>

        <details
          data-testid="copyright-vids-walkthrough-fold"
          className="group mt-4 rounded-2xl border border-line bg-panel/60 print:hidden [word-break:keep-all]"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold text-fg transition-colors duration-150 hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span>{bi("10초 출처·라이선스 확인 흐름 보기", "10s rights-check preview")}</span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-accent transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="border-t border-line p-4">
            <GoogleVidsWalkthroughDock videoId="vids-rights-safe-check" />
          </div>
        </details>

        <div className="print:hidden"><LegalRelatedDocs currentHref="/copyright" /></div>
      </div>
    </DocumentToneSurface>
  );
}
