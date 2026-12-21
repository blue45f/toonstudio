import { Check, Download, Link2 } from "lucide-react";
import { useState } from "react";

import "./ir-interactive-moat.css";

import {
  buildBusinessPlanTablesCsv,
  downloadBusinessPlanCsv,
  filterBusinessPlanSections,
  readWindowBusinessPlanSection,
  writeWindowBusinessPlanSection,
  type BusinessPlanSectionFilter,
} from "./business-plan-csv";
import type { PlanTable } from "./business-plan-data";
import { BUSINESS_PLAN_DOCUMENT_BASIS, BUSINESS_PLAN_SECTIONS, WAVE_IMPLEMENTATION_MILESTONES } from "./business-plan-data";
import { IR_SHARED_VERIFIED_DATE } from "./ir-bizplan-shared-facts";
import { PeerBenchmarkVisualBriefHud } from "./components/PeerBenchmarkVisualBriefHud";
import { IrInteractiveMoatShowcase } from "./IrInteractiveMoatShowcase";
import {
  IrDefenseQaAccordion,
  IrSoloLicenseIntegrityCard,
  IrVerifiedSnapshotStrip,
} from "./IrQaAndLicenseSection";

import { Container } from "@/shared/components/section";
import { HeroBlock } from "@/shared/components/layout";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("business-plan", ko, en);

function PlanTableBlock({ table }: { table: PlanTable }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 표의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장
    <div tabIndex={0} role="region" aria-label={bi("사업계획서 표", "Business plan table")} className="overflow-x-auto rounded-xl border border-line bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
      <table className="w-full min-w-[36rem] border-collapse text-left text-sm text-fg">
        <caption className="border-b border-line bg-panel px-4 py-3 text-left font-bold text-fg">
          {table.caption}
        </caption>
        <thead>
          <tr className="bg-panel/60">
            {table.headers.map((header) => (
              <th key={header} scope="col" className="border-b border-line px-4 py-2.5 align-top font-semibold text-fg">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-line/70 last:border-b-0">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="break-keep px-4 py-2.5 align-top leading-6 text-fg-2">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BusinessPlanPage() {
  const activeLang: "ko" | "en" = useI18n((state) => state.lang) === "ko" ? "ko" : "en";
  useDocumentTitle(bi("툰스튜디오 사업계획서 · 웹툰 제작 협업 업무툴", "ToonStudio business plan · webtoon production collaboration tool"));
  useMetaDescription(
    bi(
      "툰스튜디오 사업계획서: 문제 인식, 실현 가능성, 성장전략, 향후 발전방안(PSST)과 2026-11-22 실측 근거, 2026-11-25 핵심 엔진 구현 마일스톤, 7밴드 KM 분광·₩0 인프라 라이브 검증을 한 페이지에 정리했다.",
      "The ToonStudio business plan: problem, feasibility, growth strategy and future plans (PSST), with measurements dated 2026-11-22 and core-engine milestones dated 2026-11-25. The plan body is the Korean submission text.",
    ),
  );
  const [sectionFilter, setSectionFilter] = useState<BusinessPlanSectionFilter>(() =>
    readWindowBusinessPlanSection(),
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<"pdf" | "docx" | null>(null);
  const q3Section = BUSINESS_PLAN_SECTIONS.find((section) => section.id === "q3");
  const pricingTable = q3Section?.tables.find((table) => table.caption.startsWith("가격 비교"));
  const pricingRow = pricingTable?.rows.find((row) => row[0]?.startsWith("ToonStudio"));
  const revenueTable = q3Section?.tables.find((table) => table.caption.startsWith("중장기 매출 목표"));
  const visibleSections = filterBusinessPlanSections(BUSINESS_PLAN_SECTIONS, sectionFilter);

  function handleSelectSectionFilter(nextFilter: BusinessPlanSectionFilter) {
    setSectionFilter(nextFilter);
    writeWindowBusinessPlanSection(nextFilter);
  }

  async function handleCopyPlanLink() {
    const url = writeWindowBusinessPlanSection(sectionFilter);
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  }

  function handleExportTablesCsv() {
    const csv = buildBusinessPlanTablesCsv(visibleSections);
    downloadBusinessPlanCsv("toonstudio-business-plan-psst.csv", csv);
  }

  async function handleDownload(kind: "pdf" | "docx"): Promise<void> {
    setDownloading(kind);
    setDownloadStatus(kind === "pdf" ? bi("PDF를 만들고 있습니다…", "Building the PDF…") : bi("DOCX를 만들고 있습니다…", "Building the DOCX…"));
    try {
      const downloads = await import("./business-plan-download");
      const filename =
        kind === "pdf"
          ? await downloads.downloadBusinessPlanPdf()
          : await downloads.downloadBusinessPlanDocx();
      setDownloadStatus(bi(`${filename} 내려받기를 시작했습니다.`, `Started downloading ${filename}.`));
    } catch {
      setDownloadStatus(bi("파일을 만들지 못했습니다. 다시 시도해 주세요.", "Could not build the file. Please try again."));
    } finally {
      setDownloading(null);
    }
  }

  const filterChips: readonly { id: BusinessPlanSectionFilter; label: string }[] = [
    { id: "all", label: bi("전체 문항", "All sections") },
    ...BUSINESS_PLAN_SECTIONS.map((s) => ({
      id: s.id as BusinessPlanSectionFilter,
      label: s.eyebrow,
    })),
  ];

  return (
    <div className="min-h-[calc(100dvh-var(--site-header-height,4.25rem))] py-5 sm:py-8 lg:py-10">
      <Container>
        <HeroBlock
          eyebrow="TOONSTUDIO BUSINESS PLAN · PSST"
          title={
            bi(
              <>
                웹툰 제작 전 과정의
                <br />
                협업 업무툴, 툰스튜디오.
              </>,
              <>
                ToonStudio, a collaboration tool
                <br />
                for the whole webtoon workflow.
              </>,
            )
          }
          lede={bi("기획·콘티부터 검수·연재 협업, 출고까지 한 파일·한 화면에서 잇는 방향을, 문제 인식부터 성장전략과 향후 발전방안까지 문항 순서대로 정리했다. 작성자 김희준(1인 예비창업자, 팀 없음), 멘토기관 한국핀테크지원센터.", "The submitted business plan (Korean original) for connecting planning, storyboards, art, backgrounds, colour, review and serialisation in one file and screen. Author: Heejun Kim, solo pre-founder with no team. The plan body below is the Korean submission text.")}
        />

        <p className="mt-3 text-sm text-fg-2">
          {BUSINESS_PLAN_DOCUMENT_BASIS} · {bi("페이지 라이브 실측 기준일", "Live measurement date")} {IR_SHARED_VERIFIED_DATE} · {bi("핵심 엔진 구현 동기화", "Core-engine sync")} 2026-11-25
        </p>

        <section
          aria-labelledby="business-plan-pricing-summary-title"
          className="mt-6 rounded-2xl border border-accent/50 bg-card p-5 sm:p-6"
        >
          <h2 id="business-plan-pricing-summary-title" className="text-base font-bold text-fg">
            {bi("요금제와 중장기 매출 목표 — 최종 제출본 기준", "Pricing and mid-to-long-term revenue goals — as submitted")}
          </h2>
          <p className="mt-1.5 break-keep text-sm leading-6 text-fg-2">
            {bi("요금은 부가세 별도이며 과금은 2027년 6월부터 시작합니다. 매출 목표는 목표이며 실적이 아닙니다.", "Prices exclude VAT; billing starts June 2027. Revenue figures are goals, not results.")}
          </p>
          {pricingRow != null && (
            <p className="mt-3 break-keep text-sm leading-7 text-fg">
              <strong>{bi("요금제 · ", "Pricing · ")}</strong>
              {pricingRow[1]}
              <br />
              <span className="text-fg-2">{pricingRow[2]}</span>
            </p>
          )}
          {revenueTable != null && (
            <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
              {revenueTable.rows.map((row) => (
                <li key={row[0]} className="break-keep text-sm leading-6 text-fg-2">
                  <strong className="text-fg">{row[0]} · {row[1]}</strong> — {row[2]}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="business-plan-download-title"
          className="ir-print-hide mt-6 rounded-2xl border border-line bg-card p-5 sm:p-6"
        >
          <h2 id="business-plan-download-title" className="text-base font-bold text-fg">
            {bi("사업계획서 내려받기 · A4 출력", "Download the plan · A4 print")}
          </h2>
          <p className="mt-1.5 break-keep text-sm leading-6 text-fg-2">
            이 페이지의 PSST 원본에서 A4(본문 12pt · 표 10pt) PDF·DOCX를 즉시 생성합니다.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleDownload("pdf")}
              disabled={downloading !== null}
              className="inline-flex min-h-11 items-center rounded-xl border border-accent bg-accent-soft px-4 py-2 text-sm font-bold text-accent transition-colors hover:border-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
            >
              {bi("PDF로 내려받기", "Download PDF")}
            </button>
            <button
              type="button"
              onClick={() => void handleDownload("docx")}
              disabled={downloading !== null}
              className="inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-4 py-2 text-sm font-semibold text-fg transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
            >
              {bi("DOCX로 내려받기", "Download DOCX")}
            </button>
            <button
              type="button"
              data-testid="business-plan-export-csv"
              onClick={handleExportTablesCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-4 py-2 text-sm font-semibold text-fg transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download className="size-4" aria-hidden="true" />
              {bi("PSST 표 CSV 저장", "Save PSST tables as CSV")}
            </button>
            <button
              type="button"
              data-testid="business-plan-copy-link"
              onClick={() => void handleCopyPlanLink()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-4 py-2 text-sm font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {copiedLink ? <Check className="size-4 text-good" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
              {copiedLink ? bi("문항 주소 복사됨", "Section link copied") : bi("문항 주소 복사", "Copy section link")}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-4 py-2 text-sm font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {bi("고대비 인쇄 (A4)", "High-contrast print (A4)")}
            </button>
          </div>
          {downloadStatus !== null && (
            <p aria-live="polite" className="mt-2.5 text-sm font-medium text-fg-2">
              {downloadStatus}
            </p>
          )}
        </section>

        <nav
          aria-label={bi("사업계획서 문항 바로가기", "Business plan section shortcuts")}
          className="ir-print-hide mt-5 flex flex-wrap gap-2"
        >
          {BUSINESS_PLAN_SECTIONS.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {section.eyebrow}
            </a>
          ))}
          <a
            href="#psst-wave-milestones"
            className="inline-flex min-h-11 items-center rounded-xl border border-accent/50 bg-accent-soft px-3.5 py-2 text-sm font-bold text-accent transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bi("2026-11-25 구현 마일스톤", "2026-11-25 milestones")}
          </a>
          <a
            href="#psst-live-proof"
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bi("실측 위젯 · 분광·₩0 원가", "Live widgets · spectral & ₩0 cost")}
          </a>
          <a
            href="#psst-defense-qa"
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bi("상용 라이선스 · 심사 Q&A", "Commercial licences · review Q&A")}
          </a>
          <a
            href="/compare/studio"
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3.5 py-2 text-sm font-semibold text-fg transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bi("제작 도구 비교 자료", "Production-tool comparison")}
          </a>
        </nav>

        <div
          role="group"
          aria-label={bi("문항 집중 보기 필터", "Section focus filter")}
          data-testid="business-plan-section-filter-bar"
          className="ir-print-hide mt-3 flex flex-wrap gap-1.5"
        >
          {filterChips.map((chip) => {
            const active = sectionFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                data-testid={`business-plan-filter-${chip.id}`}
                onClick={() => handleSelectSectionFilter(chip.id)}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  active
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <PeerBenchmarkVisualBriefHud
          locale={activeLang}
          testId="business-plan-psst-visual-hud"
          buttonTestId="business-plan-psst-audio-btn"
          className="ir-print-hide mt-4"
          title={
            bi(
              `PSST 표시 문항 ${visibleSections.length}/${BUSINESS_PLAN_SECTIONS.length} · 실측 표·마일스톤 분포`,
              `PSST sections ${visibleSections.length}/${BUSINESS_PLAN_SECTIONS.length} · Tables & milestones`,
            )
          }
          segments={[
            { id: "sections", label: bi("표시 문항", "Shown sections"), count: visibleSections.length, tone: "accent" },
            { id: "tables", label: bi("근거 표", "Data tables"), count: visibleSections.reduce((sum, s) => sum + s.tables.length, 0), tone: "good" },
            { id: "milestones", label: bi("구현 마일스톤", "Engine milestones"), count: WAVE_IMPLEMENTATION_MILESTONES.length, tone: "warn" },
          ]}
        />

        <div className="mt-6 grid gap-5">
          <IrVerifiedSnapshotStrip surface="site" lang={activeLang} />

          <section
            id="psst-wave-milestones"
            aria-labelledby="psst-wave-milestones-title"
            className="ir-moat-scope ir-moat-card grid gap-4 scroll-mt-24"
            data-surface="site"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="ir-moat-pill" data-tone="current">
                  {bi("현재 구현 마일스톤 (2026-11-25 · 핵심 엔진)", "Current milestones (2026-11-25 · core engine)")}
                </span>
                <span className="ir-moat-pill" data-tone="target">
                  {bi("운영 매출·고객 검증 목표와 별개", "Separate from revenue and customer-validation goals")}
                </span>
              </div>
              <a
                href="/compare/studio"
                className="ir-moat-btn inline-flex min-h-11 items-center ir-print-hide"
              >
                {bi("제작 도구 비교 자료 (/compare/studio)", "Production-tool comparison (/compare/studio)")}
              </a>
            </div>
            <h2
              id="psst-wave-milestones-title"
              className="break-keep text-lg font-bold text-fg sm:text-xl"
            >
              {bi("소스·계산 예제 기록과 남은 검증", "Source and calculation records, and remaining verification")}
            </h2>
            <ul className="grid gap-3 md:grid-cols-2">
              {WAVE_IMPLEMENTATION_MILESTONES.map((item) => { const milestone = bi(item.ko, item.en); return (
                <li key={item.id} className="ir-moat-subpanel grid content-start gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="break-keep text-sm text-fg">{milestone.title}</strong>
                    <span className="ir-moat-pill" data-tone="current">
                      {milestone.tag}
                    </span>
                  </div>
                  <p className="break-keep text-xs leading-5 text-fg-2">
                    {milestone.detail}
                  </p>
                </li>
              ); })}
            </ul>
            <p className="break-keep border-t border-line/70 pt-3 text-xs leading-5 text-fg-2">
              위 항목은 소스·계산 예제 기록입니다. 실제 장면 적용·저장·권한·기기·운영 GPU·보안 검증과 운영 배포를 뜻하지 않습니다. 베타 사용자 수·유료 전환율·매출은 기존 Q3·붙임 표의 가정 및 미달성 목표로 유지합니다.
            </p>
          </section>
        </div>

        {visibleSections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-title`}
            className="mt-10 scroll-mt-24 border-t border-line/70 pt-8"
          >
            <p className="text-xs font-bold tracking-wider text-accent">{section.eyebrow}</p>
            <h2 id={`${section.id}-title`} className="mt-1.5 break-keep text-2xl font-bold text-fg">
              {section.title}
            </h2>
            <p className="mt-2.5 max-w-4xl break-keep text-base font-semibold leading-7 text-fg">
              {section.lead}
            </p>
            {section.paragraphs.map((paragraph, index) => (
              <p key={index} className="mt-3 max-w-4xl break-keep text-sm leading-7 text-fg-2">
                {paragraph}
              </p>
            ))}
            {section.bullets.length > 0 && (
              <ul className="mt-3 max-w-4xl list-disc space-y-1.5 pl-5 text-sm leading-6 text-fg-2">
                {section.bullets.map((bullet) => (
                  <li key={bullet} className="break-keep">
                    {bullet}
                  </li>
                ))}
              </ul>
            )}
            {section.tables.map((table) => (
              <div key={table.caption} className="mt-6">
                <PlanTableBlock table={table} />
              </div>
            ))}
            {section.note != null && (
              <p className="mt-4 max-w-4xl break-keep rounded-r-xl border-l-2 border-warn bg-panel/60 px-4 py-3 text-sm leading-6 text-fg-2">
                <strong className="text-fg">주의 · </strong>
                {section.note}
              </p>
            )}
          </section>
        ))}

        <section
          id="psst-live-proof"
          aria-labelledby="psst-live-proof-title"
          className="mt-12 scroll-mt-24 border-t border-line/70 pt-8"
        >
          <p className="text-xs font-bold tracking-wider text-accent">
            {bi("PSST 실현가능성 · 성장전략 라이브 검증", "PSST feasibility · growth-strategy live verification")}
          </p>
          <h2 id="psst-live-proof-title" className="mt-1.5 break-keep text-2xl font-bold text-fg">
            {bi("말로만 적지 않고, 브라우저에서 직접 돌려 보는 기술·원가 근거", "Technology and cost evidence you can run in the browser")}
          </h2>
          <p className="mt-2 max-w-4xl break-keep text-sm leading-7 text-fg-2">
            Q2(실현가능성)의 자체 WebGPU 7밴드 KM 분광 안료 물리 엔진과 Q3(성장전략)의 브라우저 로컬
            분산·₩0 베타 인프라 원가 구조를 이 화면에서 직접 조작해 확인할 수 있다. 실측값과 가정
            시뮬레이션은 라벨로 엄격히 분리한다.
          </p>
          <div className="mt-5">
            <IrInteractiveMoatShowcase mode="full" surface="site" lang={activeLang} />
          </div>
        </section>

        <section
          id="psst-defense-qa"
          aria-labelledby="psst-defense-qa-title"
          className="mt-12 scroll-mt-24 border-t border-line/70 pt-8"
        >
          <p className="text-xs font-bold tracking-wider text-accent">
            {bi("PSST · VC 심사 방어 & 상용 라이선스 무결성", "PSST · VC review defence & commercial licence integrity")}
          </p>
          <h2 id="psst-defense-qa-title" className="mt-1.5 break-keep text-2xl font-bold text-fg">
            {bi("1인 기업 상용 준비 실측과 심사위원 5대 핵심 질문 답변", "Solo-founder commercial readiness and answers to five reviewer questions")}
          </h2>
          <div className="mt-5 grid gap-5">
            <IrSoloLicenseIntegrityCard surface="site" lang={activeLang} />
            <IrDefenseQaAccordion surface="site" lang={activeLang} />
          </div>
        </section>
      </Container>
    </div>
  );
}
