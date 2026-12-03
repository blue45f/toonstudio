/**
 * 제작·IP·안전·세계관 4대 전문 작업대 허브.
 * 4개 대형 패널을 모두 `lazyRetry` 지연 경계 뒤에 마운트해 초기 Studio 진입 그래프
 * (`check:studio-eager-graph`) 증가 없이 필요한 탭만 즉시 불러온다.
 */

import { CalendarClock, FileSpreadsheet, Film, Globe2, Loader2, ScanEye, ShieldCheck, Sparkles } from "lucide-react";
import { Suspense, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import type { StudioEcosystemWorkbenchTabId } from "./studio-ecosystem-workbench-tabs";

export type { StudioEcosystemWorkbenchTabId } from "./studio-ecosystem-workbench-tabs";

const LazyStudioDagTimelineAndCutPatchPanel = lazyRetry(
  () =>
    import("../studio-dag-timeline-and-cut-patch/StudioDagTimelineAndCutPatchPanel").then((m) => ({
      default: m.StudioDagTimelineAndCutPatchPanel,
    })),
  "StudioDagTimelineAndCutPatchPanel",
);

const LazyStudioIpDealroomStoryFandomPanel = lazyRetry(
  () =>
    import("../studio-ip-dealroom-story-and-fandom/StudioIpDealroomStoryFandomPanel").then((m) => ({
      default: m.StudioIpDealroomStoryFandomPanel,
    })),
  "StudioIpDealroomStoryFandomPanel",
);

const LazyStudioProductionSafetyAndMerchPanel = lazyRetry(
  () =>
    import("../studio-production-safety-and-merch-pipeline/StudioProductionSafetyAndMerchPanel").then((m) => ({
      default: m.StudioProductionSafetyAndMerchPanel,
    })),
  "StudioProductionSafetyAndMerchPanel",
);

const LazyStudioOrgWorldview3dPanel = lazyRetry(
  () =>
    import("../org-worldview-3d-ecosystem/StudioOrgWorldview3dPanel").then((m) => ({
      default: m.StudioOrgWorldview3dPanel,
    })),
  "StudioOrgWorldview3dPanel",
);

const LazyStudioSerializationOpsAndDeliveryPanel = lazyRetry(
  () =>
    import("./StudioSerializationOpsAndDeliveryPanel").then((m) => ({
      default: m.StudioSerializationOpsAndDeliveryPanel,
    })),
  "StudioSerializationOpsAndDeliveryPanel",
);

const LazyStudioFieldCompatibilityAndScriptPanel = lazyRetry(
  () =>
    import("./StudioFieldCompatibilityAndScriptPanel").then((m) => ({
      default: m.StudioFieldCompatibilityAndScriptPanel,
    })),
  "StudioFieldCompatibilityAndScriptPanel",
);

const LazyStudioVisualQaAndLightingWorkbenchPanel = lazyRetry(
  () =>
    import("./StudioVisualQaAndLightingWorkbenchPanel").then((m) => ({
      default: m.StudioVisualQaAndLightingWorkbenchPanel,
    })),
  "StudioVisualQaAndLightingWorkbenchPanel",
);

interface WorkbenchTabSpec {
  readonly id: StudioEcosystemWorkbenchTabId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly icon: "film" | "sparkles" | "shield" | "globe" | "calendar" | "field" | "preview";
}

const WORKBENCH_TABS: readonly WorkbenchTabSpec[] = Object.freeze([
  {
    id: "cut-timeline-patch",
    labelKo: "컷 타임라인 · 부분 패치",
    labelEn: "Cut timeline & patch",
    summaryKo: "컷 의존성 그래프, 부분 수정, 핀 리뷰, 팔레트 잠금",
    summaryEn: "Cut DAG, targeted patch, pin review, palette lock",
    icon: "film",
  },
  {
    id: "ip-dealroom-worldview",
    labelKo: "IP 딜룸 · 세계관",
    labelEn: "IP dealroom & canon",
    summaryKo: "권리 딜룸, 서사 곡선 점검, 원본 인증, 정산 원장",
    summaryEn: "Rights dealroom, story tension, authenticity, royalty ledger",
    icon: "sparkles",
  },
  {
    id: "production-safety-merch",
    labelKo: "제작 안전 · 굿즈 검수",
    labelEn: "Production safety & merch",
    summaryKo: "에셋 잠금, 대본 진단, 심의·유출 채증, 굿즈 칼선",
    summaryEn: "Asset locks, script checks, compliance, merch die-cut",
    icon: "shield",
  },
  {
    id: "org-worldview-3d",
    labelKo: "팀 3D 세계관 공유",
    labelEn: "Team 3D worldview",
    summaryKo: "조직 규모별 3D 라우팅, 다작품 파급 분석, 출고 게이트",
    summaryEn: "Org-tier 3D routing, multi-title blast radius, export gates",
    icon: "globe",
  },
  {
    id: "serialization-ops-delivery",
    labelKo: "연재·납품·이슈",
    labelEn: "Serialization & delivery",
    summaryKo: "14일 마감 병목 경보, 어시 진척 시뮬레이터, SHA-256 납품 검수",
    summaryEn: "14-day buffer alerts, assistant bottlenecks, SHA-256 delivery QA",
    icon: "calendar",
  },
  {
    id: "field-compatibility-script",
    labelKo: "현장 호환·대사표",
    labelEn: "Field compat & script CSV",
    summaryKo: "기기 성능 가드, 대사표 CSV/JSON 교환, 표준 PSD·.clip 검수, 대형 3D 분할 CLI",
    summaryEn: "Device tier guard, dialogue CSV/JSON exchange, PSD handoff QA, large 3D stream CLI",
    icon: "field",
  },
  {
    id: "visual-qa-lighting-rhythm",
    labelKo: "비교 검수 · 조명 · 리듬",
    labelEn: "Visual QA · Lighting · Rhythm",
    summaryKo: "2중 히트맵·4축 QA, 비파괴 조명 DNA 60컷 동기화, 390×844 독자 리듬·노선도",
    summaryEn: "Dual heatmap & 4-axis QA, 60-cut lighting DNA sync, 390×844 reader rhythm & subway radar",
    icon: "preview",
  },
]);

function WorkbenchTabIcon({ icon }: { readonly icon: WorkbenchTabSpec["icon"] }): ReactElement {
  switch (icon) {
    case "film":
      return <Film size={15} aria-hidden="true" />;
    case "sparkles":
      return <Sparkles size={15} aria-hidden="true" />;
    case "shield":
      return <ShieldCheck size={15} aria-hidden="true" />;
    case "globe":
      return <Globe2 size={15} aria-hidden="true" />;
    case "calendar":
      return <CalendarClock size={15} aria-hidden="true" />;
    case "field":
      return <FileSpreadsheet size={15} aria-hidden="true" />;
    case "preview":
      return <ScanEye size={15} aria-hidden="true" />;
  }
}

export interface StudioProductionEcosystemWorkbenchProps {
  readonly initialTab?: StudioEcosystemWorkbenchTabId;
}

export function StudioProductionEcosystemWorkbench({
  initialTab = "cut-timeline-patch",
}: StudioProductionEcosystemWorkbenchProps = {}): ReactElement {
  const bt = useBilingual("StudioProductionEcosystemWorkbench");
  const uid = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [activeTab, setActiveTab] = useState<StudioEcosystemWorkbenchTabId>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const currentTabSpec = WORKBENCH_TABS.find((tab) => tab.id === activeTab) ?? WORKBENCH_TABS[0];

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let nextIndex: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % WORKBENCH_TABS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + WORKBENCH_TABS.length) % WORKBENCH_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = WORKBENCH_TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextTab = WORKBENCH_TABS[nextIndex];
    if (nextTab) {
      setActiveTab(nextTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  const renderActivePanel = (): ReactElement => {
    switch (activeTab) {
      case "cut-timeline-patch":
        return <LazyStudioDagTimelineAndCutPatchPanel />;
      case "ip-dealroom-worldview":
        return <LazyStudioIpDealroomStoryFandomPanel />;
      case "production-safety-merch":
        return <LazyStudioProductionSafetyAndMerchPanel />;
      case "org-worldview-3d":
        return <LazyStudioOrgWorldview3dPanel />;
      case "serialization-ops-delivery":
        return <LazyStudioSerializationOpsAndDeliveryPanel />;
      case "field-compatibility-script":
        return <LazyStudioFieldCompatibilityAndScriptPanel />;
      case "visual-qa-lighting-rhythm":
        return <LazyStudioVisualQaAndLightingWorkbenchPanel />;
    }
  };

  return (
    <section
      aria-labelledby={`${uid}-heading`}
      data-testid="studio-production-ecosystem-workbench"
      className="space-y-4 rounded-2xl border border-line bg-panel/50 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-xs font-bold uppercase tracking-[0.15em] text-accent">
            Production &amp; IP workbenches
          </p>
          <h2
            id={`${uid}-heading`}
            className="mt-1 font-display text-xl font-bold text-fg [text-wrap:balance] [word-break:keep-all] sm:text-2xl"
          >
            {bt("제작 · IP · 팀 세계관 전문 작업대", "Production, IP & team worldview workbenches")}
          </h2>
          <p className="mt-1 text-xs leading-5 text-fg-3 [word-break:keep-all]">
            {bt(
              "선택한 작업대만 필요할 때 불러와요. 컷 패치, IP 딜룸, 제작 안전·굿즈 검수, 팀 3D 세계관 공유를 한곳에서 열어 보세요.",
              "Each workbench loads only when opened. Switch between cut patches, IP dealroom, production safety & merch, and shared team 3D worldviews.",
            )}
          </p>
        </div>
        <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">
          {bt(currentTabSpec.summaryKo, currentTabSpec.summaryEn)}
        </p>
      </div>

      <div
        role="tablist"
        aria-label={bt("전문 작업대 선택", "Select production workbench")}
        className="flex flex-wrap gap-2"
      >
        {WORKBENCH_TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(element) => { tabRefs.current[index] = element; }}
              id={`${uid}-tab-${tab.id}`}
              role="tab"
              type="button"
              data-testid={`ecosystem-workbench-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${uid}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              style={{ minHeight: "44px", minWidth: "44px" }}
              className={cn(
                "inline-flex min-h-11 min-w-11 scroll-my-24 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-bold leading-snug [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                selected
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-accent/50 hover:text-fg",
              )}
            >
              <WorkbenchTabIcon icon={tab.icon} />
              <span>{bt(tab.labelKo, tab.labelEn)}</span>
            </button>
          );
        })}
      </div>

      <div
        id={`${uid}-panel`}
        role="tabpanel"
        aria-labelledby={`${uid}-tab-${activeTab}`}
        className="min-w-0"
      >
        <Suspense
          fallback={(
            <div
              role="status"
              aria-live="polite"
              className="flex min-h-36 items-center justify-center gap-2 rounded-2xl border border-line bg-card p-6 text-xs font-semibold text-fg-2"
            >
              <Loader2 size={16} className="animate-spin text-accent motion-reduce:animate-none" aria-hidden="true" />
              <span>{bt("선택한 작업대를 불러오는 중이에요…", "Loading the selected workbench…")}</span>
            </div>
          )}
        >
          {renderActivePanel()}
        </Suspense>
      </div>
    </section>
  );
}
