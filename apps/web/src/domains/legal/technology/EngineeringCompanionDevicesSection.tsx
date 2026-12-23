import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Monitor,
  PenTool,
  Sliders,
  Smartphone,
  Wrench,
  type LucideIcon,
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
  type BrowserSupportLevel,
  type CompanionDeviceCategoryId,
  type CompanionDeviceGuideId,
  type CompanionDeviceManual,
} from "./engineering-companion-devices-guide";
import { EngineeringFold } from "./EngineeringFold";
import { CompanionDeviceDiagram } from "./CompanionDeviceDiagrams";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringCompanionDevicesSection", ko, en);

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent forced-colors:focus-visible:outline forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[Highlight]";
const INTERACTIVE_MOTION =
  "transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100";
const PANEL_SURFACE = "min-w-0";
const CARD_ITEM_SURFACE = "border-b border-line/70 pb-2.5 last:border-b-0";

const SUPPORT_BADGE_CLASSES: Readonly<Record<BrowserSupportLevel, string>> = {
  full: "border-good/40 bg-good/10 text-good forced-colors:border-[CanvasText] forced-colors:text-[CanvasText]",
  partial: "border-warn/40 bg-warn/10 text-warn forced-colors:border-[CanvasText] forced-colors:text-[CanvasText]",
  fallback: "border-line-strong bg-panel text-fg-2 forced-colors:border-[CanvasText] forced-colors:text-[CanvasText]",
};

const DEVICE_ICONS: Readonly<Record<CompanionDeviceGuideId, LucideIcon>> = {
  "pedal-gamepad-midi": Sliders,
  "pen-tablet-stylus": PenTool,
  "webcam-vrm-tracking": Camera,
  "second-screen-windows": Monitor,
};

function CompanionDeviceManualCard({ manual }: { readonly manual: CompanionDeviceManual }): ReactElement {
  const supportCaption = formatI18nTemplate(
    String(bi("{value0} 브라우저 지원 표", "{value0} browser support table")),
    { value0: bi(manual.title.ko, manual.title.en) },
  );

  return (
    <EngineeringFold
      as="article"
      nested
      id={manual.id}
      titleId={`${manual.id}-title`}
      level={3}
      icon={DEVICE_ICONS[manual.id]}
      title={bi(manual.title.ko, manual.title.en)}
    >
      <div data-companion-manual-card={manual.id}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-bold tabular-nums text-fg-3 [word-break:keep-all]">
            {manual.number} · {bi(manual.categoryBadge.ko, manual.categoryBadge.en)}
          </p>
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
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold tabular-nums text-accent forced-colors:border forced-colors:border-[CanvasText]">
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

        <div className="mt-5">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={COMPANION_HUB_ROUTE}
              className={cx(
                "inline-flex min-h-11 items-center gap-2 rounded-lg border border-accent/50 bg-card px-4 py-2 text-xs font-bold text-accent [word-break:keep-all] hover:border-accent forced-colors:border-[ButtonText] forced-colors:bg-[ButtonFace] forced-colors:text-[ButtonText]",
                INTERACTIVE_MOTION,
                FOCUS_RING,
              )}
            >
              <span>{bi("보조 기기 페이지 열기", "Open the devices page")}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </EngineeringFold>
  );
}

/**
 * `/about/technology/guides` 페이지의 보조 기기 안내.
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
    <EngineeringFold
      id="companion-devices"
      titleId="companion-devices-title"
      title={bi("보조 기기 연결", "Companion devices")}
      badge={COMPANION_DEVICE_MANUALS.length}
      icon={Smartphone}
      bodyClassName="grid gap-4"
    >
      <p className="text-sm leading-7 text-fg-2 [word-break:keep-all]">
        {bi(
          "발판 페달과 펜 타블렛, 웹캠, 보조 모니터를 편집기와 함께 쓰는 방법과 브라우저별 지원 범위를 정리했습니다. 휴대폰이나 스마트워치로 다른 기기의 편집기를 조작하는 기능은 아직 없습니다.",
          "How to use foot pedals, pen tablets, a webcam and a second monitor with the editor, and what each browser supports. Controlling an editor on another device from a phone or smartwatch is not available yet.",
        )}
      </p>
      <div
        role="tablist"
        aria-label={bi("보조 기기 안내 분류", "Device guide categories")}
        className="flex flex-wrap gap-1.5"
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
                  ? "border-accent bg-accent-soft text-accent forced-colors:border-[ButtonText] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg forced-colors:border-[ButtonText] forced-colors:bg-[ButtonFace] forced-colors:text-[ButtonText]",
              )}
            >
              {bi(category.label.ko, category.label.en)}
            </button>
          );
        })}
      </div>

      <p className="text-xs font-semibold tabular-nums text-fg-3" role="status">
        {formatI18nTemplate(
          String(bi("전체 {value1}종 가운데 {value0}종 표시", "Showing {value0} of {value1} guides")),
          { value0: visibleManuals.length, value1: COMPANION_DEVICE_MANUALS.length },
        )}
      </p>

      <div id={panelId} role="tabpanel" aria-labelledby={activeTabId} tabIndex={0} className={cx("rounded-xl", FOCUS_RING)}>
        {visibleManuals.map((manual) => (
          <CompanionDeviceManualCard key={manual.id} manual={manual} />
        ))}
      </div>
    </EngineeringFold>
  );
}
