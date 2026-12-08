/**
 * 프로 웹툰 연출 킷 UI 섹션 (`StudioActionFxLabPanel` · `StudioAnimaticWorkspacePanel` 공용).
 */

import { ChevronDown, Clapperboard } from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import type { ActionFxPresetId } from "../action-fx-procedural-lab/action-fx-vector-engine";
import type { StudioAnimaticSegment } from "../studio-animatic-timeline";
import {
  DIRECTING_CHIP_ACTIVE,
  DIRECTING_CHIP_BTN,
  DirectingBreakoutTabPanel,
  DirectingHalftoneTabPanel,
  DirectingMontageTabPanel,
  DirectingSymbolsTabPanel,
} from "./StudioDirectingKitPanels";
import {
  buildAnimaticSegmentsFromMontage,
  renderCinematicMontageSvg,
} from "./cinematic-montage-adapters";
import {
  buildCinematicMontagePlan,
  type CinematicMontagePlan,
  type CinematicMontagePresetId,
} from "./cinematic-montage-presets";
import {
  buildHalftoneScreentoneSvgSpec,
  computePanelBreakoutRule,
  type HalftoneScreentonePresetId,
  type HalftoneScreentoneSvgSpec,
  type PanelBreakoutMode,
  type PanelBreakoutPlan,
} from "./comic-directing-fx";
import {
  COMIC_EMOTION_SYMBOLS,
  getComicEmotionSymbol,
  type ComicEmotionSymbolId,
  type ComicSymbolCategory,
} from "./comic-emotion-symbols";

export type DirectingKitTabId = "montage" | "breakout" | "symbols" | "halftone";

export interface StudioDirectingKitSectionProps {
  readonly variant?: "full" | "animatic";
  readonly basePageId?: string;
  readonly existingSegmentIds?: readonly string[];
  readonly selectedSymbolId?: ComicEmotionSymbolId | null;
  readonly onSelectSymbol?: (symbolId: ComicEmotionSymbolId | null) => void;
  readonly halftonePresetId?: HalftoneScreentonePresetId;
  readonly onSelectHalftone?: (
    presetId: HalftoneScreentonePresetId,
    spec: HalftoneScreentoneSvgSpec,
  ) => void;
  readonly activeBreakoutMode?: PanelBreakoutMode | null;
  readonly onBreakoutChange?: (plan: PanelBreakoutPlan | null) => void;
  readonly onSelectFxPreset?: (presetId: ActionFxPresetId) => void;
  readonly onApplyMontageToAnimatic?: (
    segments: StudioAnimaticSegment[],
    plan: CinematicMontagePlan,
  ) => void;
  readonly defaultExpanded?: boolean;
  readonly initialTab?: DirectingKitTabId;
  readonly className?: string;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";

export function StudioDirectingKitSection({
  variant = "full",
  basePageId = "page-1",
  existingSegmentIds = [],
  selectedSymbolId = null,
  onSelectSymbol,
  halftonePresetId = "color-original",
  onSelectHalftone,
  activeBreakoutMode = null,
  onBreakoutChange,
  onSelectFxPreset,
  onApplyMontageToAnimatic,
  defaultExpanded = false,
  initialTab = "montage",
  className = "",
}: StudioDirectingKitSectionProps): ReactElement {
  const headingId = useId();
  const [activeTab, setActiveTab] = useState<DirectingKitTabId>(initialTab);
  const [montagePresetId, setMontagePresetId] =
    useState<CinematicMontagePresetId>("action-charge-trio");
  const [gutterScale, setGutterScale] = useState<number>(1.0);
  const [reverseZFlow, setReverseZFlow] = useState<boolean>(false);

  const [localBreakoutMode, setLocalBreakoutMode] = useState<PanelBreakoutMode | null>(
    activeBreakoutMode,
  );
  const [breakoutProtrusionPx, setBreakoutProtrusionPx] = useState<number>(56);

  const [symbolFilter, setSymbolFilter] = useState<ComicSymbolCategory | "all">("all");
  const [localSymbolId, setLocalSymbolId] = useState<ComicEmotionSymbolId | null>(selectedSymbolId);
  const [localHalftoneId, setLocalHalftoneId] =
    useState<HalftoneScreentonePresetId>(halftonePresetId);
  const [halftoneDensity, setHalftoneDensity] = useState<number>(35);
  const [halftoneLpi, setHalftoneLpi] = useState<number>(60);
  const [statusNote, setStatusNote] = useState<string>("");

  const effectiveSymbolId = onSelectSymbol ? selectedSymbolId : localSymbolId;
  const effectiveHalftoneId = onSelectHalftone ? halftonePresetId : localHalftoneId;
  const effectiveBreakoutMode = onBreakoutChange ? activeBreakoutMode : localBreakoutMode;

  const montagePlan = useMemo(
    () => buildCinematicMontagePlan({ presetId: montagePresetId, gutterScale, reverseZFlow }),
    [montagePresetId, gutterScale, reverseZFlow],
  );
  const montageSvgString = useMemo(() => renderCinematicMontageSvg(montagePlan), [montagePlan]);

  const breakoutPlan = useMemo(
    () =>
      effectiveBreakoutMode
        ? computePanelBreakoutRule({
            frame: { x: 80, y: 120, width: 640, height: 740 },
            mode: effectiveBreakoutMode,
            protrusionPx: breakoutProtrusionPx,
            clipId: "studio-panel-breakout",
          })
        : null,
    [effectiveBreakoutMode, breakoutProtrusionPx],
  );

  const halftoneSpec = useMemo(
    () =>
      buildHalftoneScreentoneSvgSpec(effectiveHalftoneId, {
        lpi: halftoneLpi,
        densityPercent: halftoneDensity,
      }),
    [effectiveHalftoneId, halftoneLpi, halftoneDensity],
  );

  const visibleSymbols = useMemo(
    () =>
      symbolFilter === "all"
        ? COMIC_EMOTION_SYMBOLS
        : COMIC_EMOTION_SYMBOLS.filter((item) => item.category === symbolFilter),
    [symbolFilter],
  );

  const activeFeatureCount =
    (effectiveBreakoutMode ? 1 : 0)
    + (effectiveSymbolId ? 1 : 0)
    + (effectiveHalftoneId !== "color-original" ? 1 : 0);

  const copyText = (text: string, doneMessage: string): void => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setStatusNote(doneMessage);
  };

  const handleApplyMontage = (): void => {
    const segments = buildAnimaticSegmentsFromMontage(montagePlan, {
      basePageId,
      existingSegmentIds,
    });
    onApplyMontageToAnimatic?.(segments, montagePlan);
    setStatusNote(
      `${montagePlan.preset.titleKo} ${segments.length}컷을 애니매틱 타임라인에 추가했어요.`,
    );
  };

  const handleToggleBreakout = (mode: PanelBreakoutMode | null): void => {
    if (!onBreakoutChange) setLocalBreakoutMode(mode);
    const nextPlan = mode
      ? computePanelBreakoutRule({
          frame: { x: 80, y: 120, width: 640, height: 740 },
          mode,
          protrusionPx: breakoutProtrusionPx,
          clipId: "studio-panel-breakout",
        })
      : null;
    onBreakoutChange?.(nextPlan);
    setStatusNote(
      nextPlan ? `컷 돌출 규칙(${nextPlan.mode})을 적용했어요.` : "컷 돌출 오버레이를 껐어요.",
    );
  };

  const handleToggleSymbol = (id: ComicEmotionSymbolId | null): void => {
    if (!onSelectSymbol) setLocalSymbolId(id);
    onSelectSymbol?.(id);
    setStatusNote(
      id ? `${getComicEmotionSymbol(id).labelKo} 기호를 배치했어요.` : "만화 감정 기호를 비웠어요.",
    );
  };

  const handleSelectHalftone = (id: HalftoneScreentonePresetId): void => {
    const presetSpec = buildHalftoneScreentoneSvgSpec(id);
    setHalftoneLpi(presetSpec.preset.lpi);
    setHalftoneDensity(presetSpec.preset.densityPercent || 35);
    if (!onSelectHalftone) setLocalHalftoneId(id);
    onSelectHalftone?.(id, presetSpec);
    setStatusNote(`${presetSpec.preset.labelKo} 톤 모드로 전환했어요.`);
  };

  const tabs: readonly { readonly id: DirectingKitTabId; readonly labelKo: string }[] =
    variant === "animatic"
      ? [
          { id: "montage", labelKo: "3컷 몽타주" },
          { id: "breakout", labelKo: "컷 돌출" },
        ]
      : [
          { id: "montage", labelKo: "3컷 몽타주" },
          { id: "breakout", labelKo: "컷 돌출" },
          { id: "symbols", labelKo: "감정 기호 12종" },
          { id: "halftone", labelKo: "출판 망점" },
        ];

  return (
    <details
      open={defaultExpanded}
      data-testid="directing-kit-disclosure"
      className={`rounded-2xl border border-line bg-panel text-fg ${className}`.trim()}
    >
      <summary
        aria-labelledby={headingId}
        className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-sm font-semibold hover:bg-raised ${FOCUS_RING} [word-break:keep-all]`}
      >
        <span id={headingId} className="flex min-w-0 items-center gap-2">
          <Clapperboard className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>프로 웹툰 연출 킷 · 3컷 몽타주 · 컷 돌출 · 감정 기호 · 망점</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
            활성 {activeFeatureCount}건
          </span>
          <ChevronDown className="h-4 w-4 text-fg-2" aria-hidden="true" />
        </span>
      </summary>

      <div className="space-y-4 border-t border-line p-4">
        <div role="tablist" aria-label="프로 연출 도구 전환" className="flex flex-wrap gap-1.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              data-testid={`directing-kit-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={activeTab === tab.id ? DIRECTING_CHIP_ACTIVE : DIRECTING_CHIP_BTN}
            >
              {tab.labelKo}
            </button>
          ))}
        </div>

        {activeTab === "montage" ? (
          <DirectingMontageTabPanel
            montagePresetId={montagePresetId}
            onSelectPresetId={setMontagePresetId}
            gutterScale={gutterScale}
            onChangeGutterScale={setGutterScale}
            reverseZFlow={reverseZFlow}
            onToggleReverseZ={() => setReverseZFlow((prev) => !prev)}
            montagePlan={montagePlan}
            montageSvgString={montageSvgString}
            hasAnimaticApply={Boolean(onApplyMontageToAnimatic)}
            onApplyMontage={handleApplyMontage}
            onSelectFxPreset={onSelectFxPreset}
            onCopyText={copyText}
            onStatus={setStatusNote}
          />
        ) : null}

        {activeTab === "breakout" ? (
          <DirectingBreakoutTabPanel
            effectiveBreakoutMode={effectiveBreakoutMode}
            breakoutProtrusionPx={breakoutProtrusionPx}
            breakoutPlan={breakoutPlan}
            onToggleBreakout={handleToggleBreakout}
            onChangeProtrusion={(nextVal) => {
              setBreakoutProtrusionPx(nextVal);
              if (effectiveBreakoutMode && onBreakoutChange) {
                onBreakoutChange(
                  computePanelBreakoutRule({
                    frame: { x: 80, y: 120, width: 640, height: 740 },
                    mode: effectiveBreakoutMode,
                    protrusionPx: nextVal,
                    clipId: "studio-panel-breakout",
                  }),
                );
              }
            }}
            onCopyText={copyText}
          />
        ) : null}

        {activeTab === "symbols" ? (
          <DirectingSymbolsTabPanel
            symbolFilter={symbolFilter}
            onChangeFilter={setSymbolFilter}
            visibleSymbols={visibleSymbols}
            effectiveSymbolId={effectiveSymbolId}
            onToggleSymbol={handleToggleSymbol}
            onCopyText={copyText}
          />
        ) : null}

        {activeTab === "halftone" ? (
          <DirectingHalftoneTabPanel
            effectiveHalftoneId={effectiveHalftoneId}
            halftoneLpi={halftoneLpi}
            halftoneDensity={halftoneDensity}
            halftoneSpec={halftoneSpec}
            onSelectHalftone={handleSelectHalftone}
            onChangeLpi={(nextLpi) => {
              setHalftoneLpi(nextLpi);
              onSelectHalftone?.(
                effectiveHalftoneId,
                buildHalftoneScreentoneSvgSpec(effectiveHalftoneId, {
                  lpi: nextLpi,
                  densityPercent: halftoneDensity,
                }),
              );
            }}
            onChangeDensity={(nextDensity) => {
              setHalftoneDensity(nextDensity);
              onSelectHalftone?.(
                effectiveHalftoneId,
                buildHalftoneScreentoneSvgSpec(effectiveHalftoneId, {
                  lpi: halftoneLpi,
                  densityPercent: nextDensity,
                }),
              );
            }}
          />
        ) : null}

        {statusNote ? (
          <p
            role="status"
            aria-live="polite"
            data-testid="directing-kit-status"
            className="rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium text-fg-2 [word-break:keep-all]"
          >
            {statusNote}
          </p>
        ) : null}
      </div>
    </details>
  );
}
