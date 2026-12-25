import { ArrowRight, Download, FileText, Link2, Printer, Table } from "lucide-react";
import { useEffect, useRef, useState } from "react";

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

import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  NOTEBOOKLM_ATLAS_INFOGRAPHICS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { toast } from "@/shared/lib/toast-store";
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

interface RevenueGoal { readonly year: string; readonly amount: string; readonly ratio: number }

/** 계획서 표의 "3.35억 원" 같은 목표값을 막대 높이로 바꾼다. 읽을 수 없는 줄은 그리지 않는다. */
function readRevenueGoals(table: PlanTable | undefined): readonly RevenueGoal[] {
  const rows = (table?.rows ?? []).flatMap(([year = "", amount = ""]) => {
    const value = Number.parseFloat(amount.replace(/,/gu, ""));
    return Number.isFinite(value) ? [{ year: year.replace(/\(.*\)/u, ""), amount: amount.replace(/억 원.*/u, ""), value }] : [];
  });
  const max = Math.max(...rows.map((row) => row.value), 0);
  return max > 0 ? rows.map(({ year, amount, value }) => ({ year, amount, ratio: value / max })) : [];
}

export function BusinessPlanPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const activeLang: "ko" | "en" = useI18n((state) => state.lang) === "ko" ? "ko" : "en";
  const ko = activeLang === "ko";
  const planHero = resolveAtelierUltraHeroLocale("atelier-business-blueprint", activeLang);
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
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<"pdf" | "docx" | null>(null);
  const q3Section = BUSINESS_PLAN_SECTIONS.find((section) => section.id === "q3");
  const pricingTable = q3Section?.tables.find((table) => table.caption.startsWith("가격 비교"));
  const pricingRow = pricingTable?.rows.find((row) => row[0]?.startsWith("ToonStudio"));
  const revenueTable = q3Section?.tables.find((table) => table.caption.startsWith("중장기 매출 목표"));
  const revenueGoals = readRevenueGoals(revenueTable);
  const visibleSections = filterBusinessPlanSections(BUSINESS_PLAN_SECTIONS, sectionFilter);

  function handleSelectSectionFilter(nextFilter: BusinessPlanSectionFilter) {
    setSectionFilter(nextFilter);
    writeWindowBusinessPlanSection(nextFilter);
  }

  async function handleCopyPlanLink() {
    const url = writeWindowBusinessPlanSection(sectionFilter);
    try {
      await navigator.clipboard?.writeText(url);
      toast(bi("주소를 복사했어요", "Link copied"), { tone: "success" });
    } catch {
      toast(bi("주소 표시줄에서 복사하세요", "Copy it from the address bar"), { tone: "error" });
    }
  }

  function handleExportTablesCsv() {
    const csv = buildBusinessPlanTablesCsv(visibleSections);
    downloadBusinessPlanCsv("toonstudio-business-plan-psst.csv", csv);
  }

  // 접어 둔 문항도 인쇄본에는 모두 들어가야 한다. 인쇄가 끝나면 접힌 상태로 되돌린다.
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const openAll = () => {
      opened = [...(pageRef.current?.querySelectorAll<HTMLDetailsElement>("details:not([open])") ?? [])];
      for (const details of opened) details.open = true;
    };
    const restore = () => {
      for (const details of opened) details.open = false;
      opened = [];
    };
    window.addEventListener("beforeprint", openAll);
    window.addEventListener("afterprint", restore);
    return () => {
      window.removeEventListener("beforeprint", openAll);
      window.removeEventListener("afterprint", restore);
    };
  }, []);

  async function handleDownload(kind: "pdf" | "docx"): Promise<void> {
    if (downloading !== null) return;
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
    <div ref={pageRef} className="min-h-[calc(100dvh-var(--site-header-height,4.25rem))] py-5 sm:py-8 lg:py-10">
      <Container>
        <SceneHead
          scene="seachart"
          title={bi("사업계획서", "Business plan")}
          titleId="business-plan-title"
          action={{ label: bi("PDF로 내려받기", "Download PDF"), icon: Download, onSelect: () => void handleDownload("pdf") }}
          moreLabel={bi("더보기", "More")}
          more={[
            { id: "plan-docx", label: bi("DOCX로 내려받기", "Download DOCX"), icon: FileText, disabled: downloading !== null, onSelect: () => void handleDownload("docx") },
            { id: "plan-print", label: bi("고대비 인쇄 (A4)", "High-contrast print (A4)"), icon: Printer, onSelect: () => window.print() },
            { id: "plan-csv", label: bi("PSST 표 CSV 저장", "Save PSST tables as CSV"), icon: Table, onSelect: handleExportTablesCsv },
            { id: "plan-copy", label: bi("문항 주소 복사", "Copy section link"), icon: Link2, onSelect: () => void handleCopyPlanLink() },
            { id: "plan-compare", label: bi("제작 도구 비교", "Compare production tools"), icon: ArrowRight, href: "/compare/studio" },
          ]}
          corner={<SceneSwitch
            label={bi("문항", "Section")}
            items={filterChips.map((chip) => ({
              id: chip.id,
              label: chip.label,
              active: sectionFilter === chip.id,
              onSelect: () => handleSelectSectionFilter(chip.id),
            }))}
          />}
        />
        <AtelierPageVisualHero
          {...planHero}
          testId="business-plan-visual-hero"
          actions={
            <AtelierDockedMediaDeck
              ko={ko}
              heroPreview={{ src: planHero.imageSrc, alt: planHero.imageAlt }}
              reel={FLOW_ATELIER_SHOWCASE_REELS_10[4]}
              visualCard={NOTEBOOKLM_ATLAS_INFOGRAPHICS_4[1]}
              testIdPrefix="business-plan-media"
            />
          }
        />
        <PageExtra>
          <p>{bi("기획·콘티부터 검수·연재 협업, 출고까지 한 파일·한 화면에서 잇는 방향을, 문제 인식부터 성장전략과 향후 발전방안까지 문항 순서대로 정리했다. 작성자 김희준(1인 예비창업자, 팀 없음), 멘토기관 한국핀테크지원센터.", "The submitted business plan (Korean original) for connecting planning, storyboards, art, backgrounds, colour, review and serialisation in one file and screen. Author: Heejun Kim, solo pre-founder with no team. The plan body below is the Korean submission text.")}</p>
          <p>{bi("이 페이지의 PSST 원본에서 A4(본문 12pt · 표 10pt) PDF·DOCX를 바로 만듭니다.", "PDF and DOCX files are built from this page as A4 documents (12pt body, 10pt tables).")}</p>
          <PeerBenchmarkVisualBriefHud
            locale={activeLang}
            testId="business-plan-psst-visual-hud"
            buttonTestId="business-plan-psst-audio-btn"
            className="ir-print-hide mt-2"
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
        </PageExtra>
        {downloadStatus !== null && (
          <p role="status" className="ir-print-hide mt-3 text-sm font-medium text-fg-2">{downloadStatus}</p>
        )}

        {revenueGoals.length > 0 && (
          <figure className="mt-5" aria-labelledby="business-plan-revenue-title">
            <figcaption id="business-plan-revenue-title" className="text-sm font-bold text-fg">
              {bi("매출 목표 · 억 원 (실적 아님)", "Revenue goals · KRW 100M (not results)")}
            </figcaption>
            <ul className="mt-3 flex items-end gap-3">
              {revenueGoals.map((goal) => (
                <li key={goal.year} className="grid min-w-0 flex-1 gap-1.5 text-center text-sm tabular-nums text-fg-2">
                  <strong className="text-fg">{goal.amount}</strong>
                  <span className="flex h-20 items-end" aria-hidden="true">
                    <span className="block w-full rounded-t-md bg-accent" style={{ blockSize: `${Math.max(3, goal.ratio * 100)}%` }} />
                  </span>
                  <span>{goal.year}</span>
                </li>
              ))}
            </ul>
          </figure>
        )}

        <div className="mt-6 grid gap-2">
          {visibleSections.map((section) => (
            <SiteDisclosure
              key={`${section.id}-${sectionFilter}`}
              id={section.id}
              title={section.eyebrow}
              defaultOpen={sectionFilter === section.id}
              badge={section.tables.length > 0 ? (
                <span className="text-sm tabular-nums text-fg-2">{bi(`표 ${section.tables.length}`, `${section.tables.length} tables`)}</span>
              ) : undefined}
            >
            <h2 className="break-keep text-xl font-bold text-fg">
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
            </SiteDisclosure>
          ))}
          <SiteDisclosure title={bi("요금제", "Pricing")}>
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
          </SiteDisclosure>
          <SiteDisclosure title={bi("실측 요약", "Measured facts")}>
            <IrVerifiedSnapshotStrip surface="site" lang={activeLang} />
            <p className="mt-4 break-keep text-sm leading-6 text-fg-2">
              {BUSINESS_PLAN_DOCUMENT_BASIS} · {bi("페이지 라이브 실측 기준일", "Live measurement date")} {IR_SHARED_VERIFIED_DATE} · {bi("핵심 엔진 구현 동기화", "Core-engine sync")} 2026-11-25
            </p>
          </SiteDisclosure>
          <SiteDisclosure
            title={bi("구현 기록", "Build records")}
            badge={<span className="text-sm tabular-nums text-fg-2">{WAVE_IMPLEMENTATION_MILESTONES.length}</span>}
          >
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
          </SiteDisclosure>
          <SiteDisclosure id="psst-live-proof" title={bi("직접 돌려 보기", "Run it yourself")}>
          <h2 className="break-keep text-lg font-bold text-fg">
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
          </SiteDisclosure>
          <SiteDisclosure id="psst-defense-qa" title={bi("라이선스·심사 질문", "Licences and review questions")}>
          <h2 className="break-keep text-lg font-bold text-fg">
            {bi("1인 기업 상용 준비 실측과 심사위원 5대 핵심 질문 답변", "Solo-founder commercial readiness and answers to five reviewer questions")}
          </h2>
          <div className="mt-5 grid gap-5">
            <IrSoloLicenseIntegrityCard surface="site" lang={activeLang} />
            <IrDefenseQaAccordion surface="site" lang={activeLang} />
          </div>
          </SiteDisclosure>
        </div>
      </Container>
    </div>
  );
}
