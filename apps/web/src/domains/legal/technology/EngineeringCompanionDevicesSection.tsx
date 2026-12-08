import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Cpu,
  Monitor,
  Network,
  PenTool,
  ShieldCheck,
  Sliders,
  Smartphone,
  Wrench,
} from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import Link from "@/shared/navigation/router-link";
import { cx } from "@/shared/lib/cx";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

import {
  BROWSER_SUPPORT_LABELS,
  COMPANION_DEVICE_CATEGORIES,
  COMPANION_DEVICE_MANUALS,
  COMPANION_HUB_ROUTE,
  INFRASTRUCTURE_ARCHITECTURE_ROUTE,
  type BrowserSupportLevel,
  type CompanionDeviceCategoryId,
  type CompanionDeviceGuideId,
  type CompanionDeviceManual,
} from "./engineering-companion-devices-guide";
import { CompanionDeviceDiagram } from "./CompanionDeviceDiagrams";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringCompanionDevicesSection", ko, en);

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent forced-colors:focus-visible:outline forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[Highlight]";
const INTERACTIVE_MOTION =
  "transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100";
const PANEL_SURFACE =
  "rounded-2xl border border-line bg-panel p-4 forced-colors:border-[CanvasText] forced-colors:bg-[Canvas]";
const CARD_ITEM_SURFACE =
  "rounded-xl border border-line/75 bg-card p-3 forced-colors:border-[CanvasText] forced-colors:bg-[Canvas]";

const SUPPORT_BADGE_CLASSES: Readonly<Record<BrowserSupportLevel, string>> = {
  full: "border-good/40 bg-good/10 text-good forced-colors:border-[CanvasText] forced-colors:text-[CanvasText]",
  partial: "border-warn/40 bg-warn/10 text-warn forced-colors:border-[CanvasText] forced-colors:text-[CanvasText]",
  fallback: "border-line-strong bg-panel text-fg-2 forced-colors:border-[CanvasText] forced-colors:text-[CanvasText]",
};

function renderDeviceIcon(id: CompanionDeviceGuideId): ReactElement {
  const icons: Readonly<Record<CompanionDeviceGuideId, ReactElement>> = {
    "one-hand-dial-keypad": <Sliders size={18} aria-hidden="true" />,
    "pen-tablet-stylus": <PenTool size={18} aria-hidden="true" />,
    "mobile-companion-palette": <Smartphone size={18} aria-hidden="true" />,
    "camera-vrm-pose-capture": <Camera size={18} aria-hidden="true" />,
    "dual-monitor-popup-workspace": <Monitor size={18} aria-hidden="true" />,
    "home-gpu-remote-render-node": <Cpu size={18} aria-hidden="true" />,
  };
  return icons[id];
}

function HomeNodeDetailBlocks({ manual }: { readonly manual: CompanionDeviceManual }): ReactElement | null {
  if (!manual.modeComparison && !manual.pairingStages && !manual.fallbackTiers) return null;
  const comparisonCaption = String(bi("홈 GPU 원격 렌더 노드 실행 방식 비교", "Comparison of home GPU remote render node modes"));

  return (
    <div className="mt-5 grid gap-4">
      {manual.modeComparison ? (
        <div className={PANEL_SURFACE}>
          <h4 className="text-sm font-bold text-fg [word-break:keep-all]">
            {bi("무설치 브라우저 탭 vs 선택형 1클릭 경량 동반 앱 비교", "Zero-install browser tab vs optional 1-click companion app")}
          </h4>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘치는 비교 표를 키보드만으로 스크롤할 수 있어야 한다(WCAG 2.1.1). */}
          <div tabIndex={0} role="region" aria-label={comparisonCaption} className={cx("mt-3 overflow-x-auto rounded-lg", FOCUS_RING)}>
            <table className="w-full min-w-[32rem] border-collapse text-left text-xs leading-6">
              <caption className="sr-only">{comparisonCaption}</caption>
              <thead>
                <tr className="border-b border-line text-fg-3">
                  <th scope="col" className="py-2 pr-3 font-bold [word-break:keep-all]">{bi("비교 항목", "Criterion")}</th>
                  <th scope="col" className="px-3 py-2 font-bold [word-break:keep-all]">{bi("무설치 브라우저 탭", "Zero-install browser tab")}</th>
                  <th scope="col" className="py-2 pl-3 font-bold [word-break:keep-all]">{bi("선택형 1클릭 경량 동반 앱", "Optional 1-click lightweight companion app")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {manual.modeComparison.map((row) => (
                  <tr key={row.criterion.ko}>
                    <th scope="row" className="py-2.5 pr-3 align-top font-bold text-fg [word-break:keep-all]">{bi(row.criterion.ko, row.criterion.en)}</th>
                    <td className="px-3 py-2.5 align-top text-fg-2 [word-break:keep-all]">{bi(row.browserTabMode.ko, row.browserTabMode.en)}</td>
                    <td className="py-2.5 pl-3 align-top text-fg-2 [word-break:keep-all]">{bi(row.companionAppMode.ko, row.companionAppMode.en)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {manual.pairingStages ? (
          <div className={PANEL_SURFACE}>
            <h4 className="text-sm font-bold text-fg [word-break:keep-all]">
              {bi("3단계 무마찰 페어링", "3-stage frictionless pairing")}
            </h4>
            <ol className="mt-3 grid gap-2.5">
              {manual.pairingStages.map((stage) => (
                <li key={stage.order} className={CARD_ITEM_SURFACE}>
                  <p className="flex items-center gap-2 text-xs font-bold tabular-nums text-fg [word-break:keep-all]">
                    <span className="inline-flex rounded-md border border-accent/30 bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent forced-colors:border-[CanvasText] forced-colors:text-[CanvasText]">
                      {formatI18nTemplate(String(bi("{value0}단계", "Stage {value0}")), { value0: stage.order })}
                    </span>
                    <span>{bi(stage.title.ko, stage.title.en)}</span>
                  </p>
                  <p className="mt-1.5 text-xs leading-6 text-fg-2 [word-break:keep-all]">
                    {bi(stage.detail.ko, stage.detail.en)}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {manual.fallbackTiers ? (
          <div className={PANEL_SURFACE}>
            <h4 className="flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
              <ShieldCheck size={15} className="shrink-0 text-accent" aria-hidden="true" />
              {bi("오프라인 · 절전 시 안전핀 자동 전환", "Offline & sleep safety-pin fallback")}
            </h4>
            <ol className="mt-3 grid gap-2.5">
              {manual.fallbackTiers.map((tier) => (
                <li key={tier.tier} className={CARD_ITEM_SURFACE}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-bold tabular-nums text-fg [word-break:keep-all]">
                      <span className="inline-flex rounded-md border border-accent/30 bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent forced-colors:border-[CanvasText] forced-colors:text-[CanvasText]">
                        {formatI18nTemplate(String(bi("{value0}순위", "Tier {value0}")), { value0: tier.tier })}
                      </span>
                      <span>{bi(tier.label.ko, tier.label.en)}</span>
                    </span>
                    <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
                      {bi(tier.condition.ko, tier.condition.en)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-6 text-fg-2 [word-break:keep-all]">
                    {bi(tier.behavior.ko, tier.behavior.en)}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function CompanionDeviceManualCard({ manual }: { readonly manual: CompanionDeviceManual }): ReactElement {
  const supportCaption = formatI18nTemplate(
    String(bi("{value0} 브라우저 지원 표", "{value0} browser support table")),
    { value0: bi(manual.title.ko, manual.title.en) },
  );

  return (
    <article
      id={manual.id}
      data-companion-manual-card={manual.id}
      className="scroll-mt-32 rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6 forced-colors:border-[CanvasText] forced-colors:bg-[Canvas]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-accent/25 bg-accent-soft text-accent forced-colors:border-[CanvasText]">
            {renderDeviceIcon(manual.id)}
          </span>
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-fg-3">
              <span>{manual.number}</span>
              <span aria-hidden="true">·</span>
              <span className="[word-break:keep-all]">{bi(manual.categoryBadge.ko, manual.categoryBadge.en)}</span>
            </span>
            <h3 className="mt-0.5 text-balance text-xl font-bold tracking-tight text-fg [word-break:keep-all]">
              {bi(manual.title.ko, manual.title.en)}
            </h3>
          </div>
        </div>
        <CompanionDeviceDiagram id={manual.id} />
      </div>

      <p className="mt-3 max-w-4xl text-sm leading-7 text-fg-2 [word-break:keep-all]">
        {bi(manual.subtitle.ko, manual.subtitle.en)}
      </p>

      <details className="mt-3 rounded-xl border border-line/70 bg-panel px-3.5 py-2 text-xs text-fg-2">
        <summary className="cursor-pointer font-semibold text-fg-2 hover:text-fg">
          {bi("연결 규격·브라우저 기술 상세", "Technical protocol & API details")}
        </summary>
        <p className="mt-2 leading-6 text-fg-3 [word-break:keep-all]">
          {bi(manual.protocolSummary.ko, manual.protocolSummary.en)}
        </p>
      </details>

      <ul className="mt-4 flex flex-wrap gap-2" aria-label={bi("지원 기능 요약", "Supported capabilities summary")}>
        {manual.capabilities.map((capability) => (
          <li
            key={capability.ko}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg [word-break:keep-all] forced-colors:border-[CanvasText]"
          >
            <CheckCircle2 size={13} className="shrink-0 text-good" aria-hidden="true" />
            <span>{bi(capability.ko, capability.en)}</span>
          </li>
        ))}
      </ul>

      <div className="mt-5 grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <section aria-labelledby={`${manual.id}-setup-heading`} className={PANEL_SURFACE}>
          <h4 id={`${manual.id}-setup-heading`} className="flex items-center gap-2 text-sm font-bold text-fg [word-break:keep-all]">
            <Wrench size={15} className="shrink-0 text-accent" aria-hidden="true" />
            {bi("구체적 설정 방법", "Step-by-step setup")}
          </h4>
          <ol className="mt-3 grid gap-2.5">
            {manual.setupSteps.map((step, index) => (
              <li key={step.ko} className={cx("flex items-start gap-3", CARD_ITEM_SURFACE)}>
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold tabular-nums text-on-accent forced-colors:border forced-colors:border-[CanvasText]">
                  {index + 1}
                </span>
                <span className="pt-0.5 text-xs leading-6 text-fg-2 [word-break:keep-all]">
                  {bi(step.ko, step.en)}
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby={`${manual.id}-cautions-heading`} className={PANEL_SURFACE}>
          <h4 id={`${manual.id}-cautions-heading`} className="flex items-center gap-2 text-sm font-bold text-fg [word-break:keep-all]">
            <AlertTriangle size={15} className="shrink-0 text-warn" aria-hidden="true" />
            {bi("주의사항 및 문제 해결", "Precautions & troubleshooting")}
          </h4>
          <ul className="mt-3 grid gap-2.5">
            {manual.precautions.map((caution) => (
              <li key={caution.ko} className={cx("text-xs leading-6 text-fg-2 [word-break:keep-all]", CARD_ITEM_SURFACE)}>
                {bi(caution.ko, caution.en)}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className={cx("mt-4", PANEL_SURFACE)}>
        <h4 className="text-sm font-bold text-fg [word-break:keep-all]">
          {bi("브라우저별 지원 현황", "Browser support matrix")}
        </h4>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘치는 브라우저 지원 표를 키보드만으로 스크롤할 수 있어야 한다(WCAG 2.1.1). */}
        <div tabIndex={0} role="region" aria-label={supportCaption} className={cx("mt-3 overflow-x-auto rounded-lg", FOCUS_RING)}>
          <table className="w-full min-w-[30rem] border-collapse text-left text-xs leading-6">
            <caption className="sr-only">{supportCaption}</caption>
            <thead>
              <tr className="border-b border-line text-fg-3">
                <th scope="col" className="py-2 pr-3 font-bold [word-break:keep-all]">{bi("브라우저 · 환경", "Browser & environment")}</th>
                <th scope="col" className="px-3 py-2 font-bold [word-break:keep-all]">{bi("지원 수준", "Support level")}</th>
                <th scope="col" className="py-2 pl-3 font-bold [word-break:keep-all]">{bi("세부 동작 · 대체 경로", "Details & fallback")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {manual.browserSupport.map((entry) => {
                const levelLabel = BROWSER_SUPPORT_LABELS[entry.level];
                return (
                  <tr key={entry.browser.ko}>
                    <th scope="row" className="py-2.5 pr-3 align-top font-bold text-fg [word-break:keep-all]">
                      {bi(entry.browser.ko, entry.browser.en)}
                    </th>
                    <td className="px-3 py-2.5 align-top">
                      <span className={cx("inline-flex whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-bold", SUPPORT_BADGE_CLASSES[entry.level])}>
                        {bi(levelLabel.ko, levelLabel.en)}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 align-top text-fg-2 [word-break:keep-all]">
                      {bi(entry.note.ko, entry.note.en)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <HomeNodeDetailBlocks manual={manual} />

      <div className="mt-5 rounded-2xl border border-line bg-panel p-2 forced-colors:border-[CanvasText] forced-colors:bg-[Canvas]">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={COMPANION_HUB_ROUTE}
            className={cx(
              "inline-flex min-h-11 items-center gap-2 rounded-lg border border-transparent bg-accent px-4 py-2 text-xs font-bold text-on-accent [word-break:keep-all] hover:opacity-95 forced-colors:border-[ButtonText] forced-colors:bg-[ButtonFace] forced-colors:text-[ButtonText]",
              INTERACTIVE_MOTION,
              FOCUS_RING,
            )}
          >
            <span>{bi("멀티기기 연결 허브 열기", "Open multi-device hub")}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <Link
            href={INFRASTRUCTURE_ARCHITECTURE_ROUTE}
            className={cx(
              "inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong bg-card px-4 py-2 text-xs font-bold text-fg [word-break:keep-all] hover:border-accent/50 hover:text-accent forced-colors:border-[ButtonText] forced-colors:bg-[ButtonFace] forced-colors:text-[ButtonText]",
              INTERACTIVE_MOTION,
              FOCUS_RING,
            )}
          >
            <Network size={14} aria-hidden="true" />
            <span>{bi("분산 인프라 구성도 보기", "View distributed infrastructure diagram")}</span>
          </Link>
        </div>
      </div>
    </article>
  );
}

/**
 * `/about/technology/guides` 페이지에 통합되는 보조 디바이스 6대 연동 기술 매뉴얼 섹션.
 * - WAI-ARIA 탭 목록(수정키 가드 포함 좌우/Home/End 탐색)과 동심원 Calm Atelier 표면 계층을 적용한다.
 */
export function EngineeringCompanionDevicesSection(): ReactElement {
  useBilingualI18nRevision();
  const uid = useId();
  const [selectedCategory, setSelectedCategory] = useState<CompanionDeviceCategoryId>("all");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const visibleManuals = selectedCategory === "all"
    ? COMPANION_DEVICE_MANUALS
    : COMPANION_DEVICE_MANUALS.filter((manual) => manual.category === selectedCategory);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const total = COMPANION_DEVICE_CATEGORIES.length;
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % total;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + total) % total;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = total - 1;
    if (nextIndex < 0) return;

    event.preventDefault();
    const nextCategory = COMPANION_DEVICE_CATEGORIES[nextIndex];
    if (!nextCategory) return;
    setSelectedCategory(nextCategory.id);
    tabRefs.current[nextIndex]?.focus();
  };

  const activeTabId = `${uid}-tab-${selectedCategory}`;
  const panelId = `${uid}-panel`;

  return (
    <section
      id="companion-devices"
      data-companion-devices-section=""
      aria-labelledby="companion-devices-title"
      className="scroll-mt-32 grid gap-6 rounded-2xl border border-line bg-panel/75 p-5 shadow-sm sm:p-7 forced-colors:border-[CanvasText] forced-colors:bg-[Canvas]"
    >
      <header className="grid gap-3">
        <p className="eyebrow text-accent">{bi("보조 디바이스 연동 매뉴얼", "COMPANION DEVICES MANUAL")}</p>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid gap-2">
            <h2
              id="companion-devices-title"
              className="max-w-4xl text-balance text-2xl font-bold tracking-tight text-fg [word-break:keep-all] sm:text-3xl"
            >
              {bi("보조 디바이스 6대 연동 기술 매뉴얼", "Technical manual for 6 companion device integrations")}
            </h2>
            <p className="max-w-3xl text-sm leading-7 text-fg-2 [word-break:keep-all]">
              {bi(
                "왼손 다이얼과 펜 타블렛부터 스마트폰 QR 팔레트, 온디바이스 VRM 트래킹, 듀얼 팝업 워크스페이스, 내 집 데스크톱 홈 GPU 원격 렌더 노드까지 실제 설정 절차와 브라우저 지원 범위를 한곳에 정리했습니다.",
                "Practical setup steps, browser support tables, and precautions for one-hand dials, pen displays, QR companion remotes, on-device VRM tracking, dual popup monitors, and home GPU remote render nodes.",
              )}
            </p>
          </div>

          <div
            role="tablist"
            aria-label={bi("보조 디바이스 매뉴얼 분류", "Companion device manual categories")}
            className="flex flex-wrap gap-1.5 rounded-2xl border border-line bg-card p-2 forced-colors:border-[CanvasText] forced-colors:bg-[Canvas]"
          >
            {COMPANION_DEVICE_CATEGORIES.map((category, index) => {
              const selected = selectedCategory === category.id;
              return (
                <button
                  key={category.id}
                  ref={(node) => {
                    tabRefs.current[index] = node;
                  }}
                  id={`${uid}-tab-${category.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={panelId}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setSelectedCategory(category.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={cx(
                    "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3.5 py-2 text-xs font-bold tabular-nums [word-break:keep-all]",
                    INTERACTIVE_MOTION,
                    FOCUS_RING,
                    selected
                      ? "border-accent bg-accent text-on-accent forced-colors:border-[ButtonText] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]"
                      : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg forced-colors:border-[ButtonText] forced-colors:bg-[ButtonFace] forced-colors:text-[ButtonText]",
                  )}
                >
                  {bi(category.label.ko, category.label.en)}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <p className="text-xs font-semibold tabular-nums text-fg-3" role="status">
        {formatI18nTemplate(
          String(bi("{value0}종 표시 중 / 전체 {value1}대 보조 디바이스 매뉴얼", "Showing {value0} of {value1} companion device manuals")),
          { value0: visibleManuals.length, value1: COMPANION_DEVICE_MANUALS.length },
        )}
      </p>

      <div id={panelId} role="tabpanel" aria-labelledby={activeTabId} tabIndex={0} className={cx("grid gap-5 rounded-xl", FOCUS_RING)}>
        {visibleManuals.map((manual) => (
          <CompanionDeviceManualCard key={manual.id} manual={manual} />
        ))}
      </div>
    </section>
  );
}
