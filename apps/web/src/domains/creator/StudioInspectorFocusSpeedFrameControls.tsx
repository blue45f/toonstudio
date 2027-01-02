/**
 * 집중선·속도선·플래시 및 만화 컷 프레임 인스펙터 컨트롤.
 *
 * 역공학 근거(REA evidence_id):
 * - ev_ddb41ced2767b5780b22fb835ba93870d61c17a55583bf40f277aef4d9b6ef68
 * - ev_4571415adae1548e2078cdaf17fdc17fc7b43d1c9bdbbb5a58461c885bbdd64d
 */
import { Columns2, Frame, Rows2, Scissors, Wind, Zap } from "lucide-react";
import { Suspense } from "react";

import { STUDIO_CUT_GUTTER_PRESETS_PX } from "./canvas/studio-frame-cut-production";
import {
  StudioComicEffectPreviewDiagram,
  StudioCutQuickAlignIcon,
} from "./comic/StudioComicPanelDiagramPrimitives";
import { StudioContinuityMetadataEditor, StudioPanelSplitPanel } from "./studio-page-lazy-ui";
import { studioServerAiProviderLabel } from "./workspace/server-ai-client";
import { SCENARIO_BEAT_TYPES, scenarioBeatName } from "./studio-story-beats";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";

import type { StudioComicEffectV2DrawerProps } from "./comic/StudioComicEffectDrawer";
import type { StudioWebtoonCutAlignMode } from "./canvas/studio-frame-cut-production";
import type { El, FocusLinesEl, FrameEl, SpeedLinesEl } from "./studio-element-model";
import type { ScenarioBeatType } from "./studio-story-beats";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const StudioComicEffectV2Drawer = lazyRetry(
  () => import("./comic/StudioComicEffectDrawer").then((m) => ({ default: m.StudioComicEffectV2Drawer })),
  "StudioComicEffectDrawer",
);

export interface StudioInspectorFocusSpeedFrameControlsProps {
  selected: FocusLinesEl | SpeedLinesEl | FrameEl;
  panelGutter: number;
  panelSplitActive: boolean;
  panelSplitHint: string | null;
  panelSplitRatio: number;
  onPanelGutterChange: (value: number) => void;
  onPanelSplitRatioChange: (value: number) => void;
  onPatch: (patch: Partial<El>) => void;
  onSplitFrame: (orientation: "horizontal" | "vertical") => void;
  onTogglePanelSplit: () => void;
  containedChildCount?: number;
  cutOutsideDrawRestricted?: boolean;
  onChangeCutOutsideDrawRestriction?: (restrict: boolean) => void;
  onQuickAlignCut?: (mode: StudioWebtoonCutAlignMode) => void;
  canUndoCutAction?: boolean;
  onUndoCutAction?: () => void;
  /** 사선 나이프로 나눈다. 나누지 못했으면 false를 준다. */
  onCommitKnifeSplit?: StudioComicEffectV2DrawerProps["onCommitKnifeSplit"];
}

export function StudioInspectorFocusSpeedFrameControls({
  selected,
  panelGutter,
  panelSplitActive,
  panelSplitHint,
  panelSplitRatio,
  onPanelGutterChange,
  onPanelSplitRatioChange,
  onPatch,
  onSplitFrame,
  onTogglePanelSplit,
  containedChildCount = 0,
  cutOutsideDrawRestricted = true,
  onChangeCutOutsideDrawRestriction,
  onQuickAlignCut,
  canUndoCutAction = false,
  onUndoCutAction,
  onCommitKnifeSplit,
}: StudioInspectorFocusSpeedFrameControlsProps) {
  const t = useT();
  const bt = useBilingual("StudioInspectorFocusSpeedFrameControls");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  return (
    <>
      {/* 집중선 및 속도선 선 효과 설정 */}
      {selected.type === "focusLines" && (
        <div className="mt-3 space-y-3 border-t border-line/50 pt-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-3">
            <Zap className="size-3.5 text-accent" aria-hidden="true" />
            <span>{bt("집중선 설정", "Focus line settings")}</span>
          </p>
          <StudioComicEffectPreviewDiagram
            selected={selected}
            panelGutter={panelGutter}
            panelSplitRatio={panelSplitRatio}
          />

          <div className="space-y-1 rounded-lg border border-line bg-card/45 p-2">
            <p className="text-xs font-semibold text-fg-3">{bt("집중선 프리셋", "Focus line presets")}</p>
            <div className="mt-1 grid grid-cols-2 gap-1.5">
              {[
                { label: bt("기본 집중선", "Basic focus"), config: { lineCount: 80, innerRadius: 100, outerRadius: 400, noise: 20, strokeWidth: 2.5 } },
                { label: bt("강렬한 스릴러", "Intense thriller"), config: { lineCount: 160, innerRadius: 80, outerRadius: 500, noise: 40, strokeWidth: 4.5 } },
                { label: bt("미세 집중선", "Fine focus"), config: { lineCount: 140, innerRadius: 120, outerRadius: 400, noise: 10, strokeWidth: 1.2 } },
                { label: bt("방사형 어둠", "Radial darkness"), config: { lineCount: 180, innerRadius: 155, outerRadius: 320, noise: 30, strokeWidth: 6.0 } },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => onPatch(p.config as Partial<El>)}
                  className="rounded-md border border-line bg-panel py-0.5 text-center text-xs text-fg-2 hover:bg-raised hover:text-fg font-medium transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("선 개수", "Lines")}
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={10}
                max={200}
                step={5}
                value={selected.lineCount ?? 80}
                onChange={(e) => onPatch({ lineCount: Number(e.target.value) } as Partial<El>)}
                className="w-24 accent-accent cursor-pointer"
              />
              <span className="w-8 text-right text-xs tabular-nums text-fg-3">{selected.lineCount ?? 80}</span>
            </span>
          </label>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("내부 반경", "Inner radius")}
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={300}
                step={5}
                value={selected.innerRadius ?? 100}
                onChange={(e) => onPatch({ innerRadius: Number(e.target.value) } as Partial<El>)}
                className="w-24 accent-accent cursor-pointer"
              />
              <span className="w-8 text-right text-xs tabular-nums text-fg-3">{selected.innerRadius ?? 100}px</span>
            </span>
          </label>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("외부 반경", "Outer radius")}
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={100}
                max={800}
                step={10}
                value={selected.outerRadius ?? 400}
                onChange={(e) => onPatch({ outerRadius: Number(e.target.value) } as Partial<El>)}
                className="w-24 accent-accent cursor-pointer"
              />
              <span className="w-8 text-right text-xs tabular-nums text-fg-3">{selected.outerRadius ?? 400}px</span>
            </span>
          </label>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("지터 노이즈", "Jitter")}
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={selected.noise ?? 20}
                onChange={(e) => onPatch({ noise: Number(e.target.value) } as Partial<El>)}
                className="w-24 accent-accent cursor-pointer"
              />
              <span className="w-8 text-right text-xs tabular-nums text-fg-3">{selected.noise ?? 20}</span>
            </span>
          </label>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("선 색상", "Line color")}
            <input
              type="color"
              value={selected.stroke ?? "#000000"}
              onChange={(e) => onPatch({ stroke: e.target.value } as Partial<El>)}
              className="h-7 w-7 cursor-pointer rounded border border-line bg-transparent"
            />
          </label>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("선 두께", "Line width")}
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={0.5}
                max={10}
                step={0.5}
                value={selected.strokeWidth ?? 2.5}
                onChange={(e) => onPatch({ strokeWidth: Number(e.target.value) } as Partial<El>)}
                className="w-24 accent-accent cursor-pointer"
              />
              <span className="w-8 text-right text-xs tabular-nums text-fg-3">{(selected.strokeWidth ?? 2.5).toFixed(1)}</span>
            </span>
          </label>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("초점 가로 위치", "Focus X")}
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selected.centerXRatio ?? 0.5}
                onChange={(e) => onPatch({ centerXRatio: Number(e.target.value) } as Partial<El>)}
                className="w-24 accent-accent cursor-pointer"
              />
              <span className="w-8 text-right text-xs tabular-nums text-fg-3">{Math.round((selected.centerXRatio ?? 0.5) * 100)}%</span>
            </span>
          </label>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("초점 세로 위치", "Focus Y")}
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selected.centerYRatio ?? 0.5}
                onChange={(e) => onPatch({ centerYRatio: Number(e.target.value) } as Partial<El>)}
                className="w-24 accent-accent cursor-pointer"
              />
              <span className="w-8 text-right text-xs tabular-nums text-fg-3">{Math.round((selected.centerYRatio ?? 0.5) * 100)}%</span>
            </span>
          </label>

          <Suspense fallback={<p role="status" className="px-2 py-2 text-xs text-fg-3">{bt("고급 효과 설정을 불러오는 중이에요.", "Loading advanced effect settings.")}</p>}>
            <StudioComicEffectV2Drawer
              selected={selected}
              panelGutter={panelGutter}
              panelSplitRatio={panelSplitRatio}
              onPatch={onPatch}
            />
          </Suspense>
        </div>
      )}

      {selected.type === "speedLines" && (
        <div className="mt-3 space-y-3 border-t border-line/50 pt-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-3">
            <Wind className="size-3.5 text-cool" aria-hidden="true" />
            <span>{bt("속도선 설정", "Speed line settings")}</span>
          </p>
          <StudioComicEffectPreviewDiagram
            selected={selected}
            panelGutter={panelGutter}
            panelSplitRatio={panelSplitRatio}
          />

          <div className="space-y-1 rounded-lg border border-line bg-card/45 p-2">
            <p className="text-xs font-semibold text-fg-3">{bt("속도선 프리셋", "Speed line presets")}</p>
            <div className="mt-1 grid grid-cols-2 gap-1.5">
              {[
                { label: bt("가로 질주", "Horizontal dash"), config: { direction: "horizontal", lineCount: 50, strokeWidth: 2.5 } },
                { label: bt("세로 낙하", "Vertical fall"), config: { direction: "vertical", lineCount: 60, strokeWidth: 3.5 } },
                { label: bt("미세 속도선", "Fine speed"), config: { lineCount: 100, strokeWidth: 1.2 } },
                { label: bt("강한 폭발선", "Strong burst"), config: { lineCount: 35, strokeWidth: 6.0 } },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => onPatch(p.config as Partial<El>)}
                  className="rounded-md border border-line bg-panel py-0.5 text-center text-xs text-fg-2 hover:bg-raised hover:text-fg font-medium transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("방향", "Direction")}
            <div className="flex gap-1">
              {[
                { label: bt("가로", "Horizontal"), v: "horizontal" },
                { label: bt("세로", "Vertical"), v: "vertical" },
              ].map((d) => (
                <button
                  key={d.v}
                  type="button"
                  onClick={() => onPatch({ direction: d.v } as Partial<El>)}
                  className={cn(
                    "rounded-md border px-2.5 py-0.5 text-xs",
                    (selected.direction ?? "horizontal") === d.v
                      ? "border-accent/60 bg-accent-soft/50 text-fg"
                      : "border-line text-fg-2 hover:bg-raised"
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("선 개수", "Lines")}
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={10}
                max={150}
                step={5}
                value={selected.lineCount ?? 50}
                onChange={(e) => onPatch({ lineCount: Number(e.target.value) } as Partial<El>)}
                className="w-24 accent-accent cursor-pointer"
              />
              <span className="w-8 text-right text-xs tabular-nums text-fg-3">{selected.lineCount ?? 50}</span>
            </span>
          </label>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("선 색상", "Line color")}
            <input
              type="color"
              value={selected.stroke ?? "#000000"}
              onChange={(e) => onPatch({ stroke: e.target.value } as Partial<El>)}
              className="h-7 w-7 cursor-pointer rounded border border-line bg-transparent"
            />
          </label>

          <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
            {bt("선 두께", "Line width")}
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={0.5}
                max={10}
                step={0.5}
                value={selected.strokeWidth ?? 2.5}
                onChange={(e) => onPatch({ strokeWidth: Number(e.target.value) } as Partial<El>)}
                className="w-24 accent-accent cursor-pointer"
              />
              <span className="w-8 text-right text-xs tabular-nums text-fg-3">{(selected.strokeWidth ?? 2.5).toFixed(1)}</span>
            </span>
          </label>

          <Suspense fallback={<p role="status" className="px-2 py-2 text-xs text-fg-3">{bt("고급 효과 설정을 불러오는 중이에요.", "Loading advanced effect settings.")}</p>}>
            <StudioComicEffectV2Drawer
              selected={selected}
              panelGutter={panelGutter}
              panelSplitRatio={panelSplitRatio}
              onPatch={onPatch}
            />
          </Suspense>
        </div>
      )}

      {selected.type === "frame" && (
        <div className="mt-3 space-y-3 border-t border-line/50 pt-3">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-fg-3">{bt("이야기 비트·연속성", "Story beat · continuity")}</p>
              {selected.storyBeat ? (
                <button
                  type="button"
                  onClick={() => onPatch({ storyBeat: undefined } as Partial<El>)}
                  className="text-xs font-semibold text-fg-3 hover:text-bad"
                >
                  {bt("메타 제거", "Remove notes")}
                </button>
              ) : null}
            </div>
            {selected.storyBeat ? (
              <>
                <div className="grid gap-2 sm:grid-cols-[7rem_minmax(0,1fr)]">
                  <label className="text-xs font-semibold text-fg-3">
                    {bt("서사 역할", "Story role")}
                    <select
                      value={selected.storyBeat.type}
                      onChange={(event) =>
                        onPatch({
                          storyBeat: {
                            ...selected.storyBeat!,
                            type: event.target.value as ScenarioBeatType,
                          },
                        } as Partial<El>)
                      }
                      className="mt-1 w-full rounded-lg border border-line bg-card px-2 py-1.5 text-xs text-fg focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                    >
                      {SCENARIO_BEAT_TYPES.map((beatType) => (
                        <option key={beatType} value={beatType}>{scenarioBeatName(bt, beatType)}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-fg-3">
                    {bt("장면 변화 요약", "What changes in this scene")}
                    <textarea
                      value={selected.storyBeat.summary}
                      onChange={(event) =>
                        onPatch({
                          storyBeat: {
                            ...selected.storyBeat!,
                            summary: event.target.value.slice(0, 240),
                          },
                        } as Partial<El>)
                      }
                      rows={2}
                      className="mt-1 w-full resize-y rounded-lg border border-line bg-card px-2 py-1.5 text-xs leading-relaxed text-fg focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                    />
                  </label>
                </div>
                {selected.storyBeat.textAiProvenance ? (
                  <div className="rounded-lg border border-line bg-card/60 px-2.5 py-2 text-xs leading-relaxed text-fg-3">
                    <span className="font-semibold text-fg-2">{bt("텍스트 생성 이력", "Text generation history")}</span>
                    <span className="mt-0.5 block break-all">
                      {selected.storyBeat.textAiProvenance.provider} / {selected.storyBeat.textAiProvenance.model}
                      {` · ${bt("프롬프트", "prompt")} v${selected.storyBeat.textAiProvenance.promptVersion}`}
                      {selected.storyBeat.textAiProvenance.usage?.totalTokens !== undefined
                        ? ` · ${selected.storyBeat.textAiProvenance.usage.totalTokens.toLocaleString("ko-KR")} tokens`
                        : ""}
                    </span>
                    {selected.storyBeat.textAiProvenance.failover ? (
                      <span className="mt-1 block rounded-md border border-warn/35 bg-warn/10 px-2 py-1 text-warn">
                        {say("{from} 무료 한도·요청 제한으로 {to}에 자동 전환", "Switched from {from} to {to} because of its free quota or rate limit", {
                          from: studioServerAiProviderLabel(selected.storyBeat.textAiProvenance.failover.attemptedProvider, bt),
                          to: studioServerAiProviderLabel(selected.storyBeat.textAiProvenance.failover.actualProvider, bt),
                        })}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.continuityMetaEditor", "연속성 메타 편집기를 여는 중...")} />}>
                  <StudioContinuityMetadataEditor
                    value={selected.storyBeat.continuity ?? {}}
                    onChange={(continuity) =>
                      onPatch({
                        storyBeat: { ...selected.storyBeat!, continuity },
                      } as Partial<El>)
                    }
                    compact
                  />
                </Suspense>
              </>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onPatch({
                    storyBeat: { type: "transition", summary: "" },
                  } as Partial<El>)
                }
                className={cn(buttonClass({ size: "sm", variant: "quiet" }), "w-full justify-center text-xs")}
              >
                {bt("이 컷에 이야기 메모 추가", "Add story notes to this cut")}
              </button>
            )}
          </div>
          <div className="border-t border-line/40" />
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-3">
              <Scissors className="size-3.5 text-accent" aria-hidden="true" />
              <span>{bt("패널 컷 분할", "Split cut")}</span>
            </p>
            {onUndoCutAction ? (
              <button
                type="button"
                data-studio-cut-undo="true"
                disabled={!canUndoCutAction}
                onClick={onUndoCutAction}
                className="rounded border border-line bg-card px-2 py-0.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-45"
              >
                {bt("컷 실행 취소", "Undo cut change")}
              </button>
            ) : null}
          </div>
          <StudioComicEffectPreviewDiagram
            selected={selected}
            panelGutter={panelGutter}
            panelSplitRatio={panelSplitRatio}
          />
          <label className="block">
            <span className="flex items-center justify-between text-xs text-fg-2 mb-1">
              <span>{bt("컷 간격", "Gutter")}</span>
              <span className="numeral text-fg-3">{panelGutter}px</span>
            </span>
            <input
              type="range"
              aria-label={bt("컷 간격", "Gutter")}
              min={0}
              max={120}
              step={2}
              className="w-full accent-accent cursor-pointer"
              value={panelGutter}
              onChange={(e) => onPanelGutterChange(Number(e.target.value))}
            />
          </label>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={bt("컷 간격 빠른 프리셋", "Gutter presets")}>
            {STUDIO_CUT_GUTTER_PRESETS_PX.map((px) => (
              <button
                key={px}
                type="button"
                aria-pressed={panelGutter === px}
                onClick={() => onPanelGutterChange(px)}
                className={cn(
                  "rounded border px-2 py-0.5 text-xs font-semibold transition-colors",
                  panelGutter === px
                    ? "border-accent bg-accent/12 text-accent"
                    : "border-line bg-card text-fg-3 hover:text-fg",
                )}
              >
                {px}px
              </button>
            ))}
          </div>
          <label className="block">
            <span className="flex items-center justify-between text-xs text-fg-2 mb-1.5">
              <span>{bt("분할 비율", "Split ratio")}</span>
              <span className="numeral text-fg-3">{panelSplitRatio}% / {100 - panelSplitRatio}%</span>
            </span>
            <input
              type="range"
              aria-label={bt("분할 비율", "Split ratio")}
              min={20}
              max={80}
              step={5}
              className="w-full accent-accent cursor-pointer"
              value={panelSplitRatio}
              onChange={(e) => onPanelSplitRatioChange(Number(e.target.value))}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSplitFrame("vertical")}
              className={cn(buttonClass({ size: "sm", variant: "solid" }), "min-h-9 w-full justify-center gap-1.5 text-xs")}
            >
              <Columns2 className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{bt("세로로 분할", "Split left/right")}</span>
            </button>
            <button
              type="button"
              onClick={() => onSplitFrame("horizontal")}
              className={cn(buttonClass({ size: "sm", variant: "solid" }), "min-h-9 w-full justify-center gap-1.5 text-xs")}
            >
              <Rows2 className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{bt("가로로 분할", "Split top/bottom")}</span>
            </button>
          </div>

          {onQuickAlignCut ? (
            <div className="space-y-1.5 rounded-lg border border-line/70 bg-card/45 p-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-3">
                <Frame className="size-3.5 text-accent" aria-hidden="true" />
                <span>{bt("컷 정렬 (페이지 여백 기준)", "Align cut (to page margins)")}</span>
              </p>
              <div className="grid grid-cols-4 gap-1">
                {([
                  { id: "left", label: bt("좌측", "Left") },
                  { id: "center", label: bt("중앙", "Center") },
                  { id: "right", label: bt("우측", "Right") },
                  { id: "full-width", label: bt("전폭", "Full") },
                ] as const).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onQuickAlignCut(item.id)}
                    className="inline-flex items-center justify-center gap-1 rounded border border-line bg-panel py-1 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/40 hover:text-fg"
                  >
                    <StudioCutQuickAlignIcon mode={item.id} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {onChangeCutOutsideDrawRestriction ? (
            <label
              data-studio-cut-outside-clip="true"
              className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-line/75 bg-card/55 px-2.5 py-2 text-xs text-fg-2"
            >
              <span className="min-w-0">
                <span className="block font-semibold text-fg">{bt("컷 밖 그리기 제한", "Hide drawing outside the cut")}</span>
                <span className="mt-0.5 block text-xs text-fg-3">
                  {say("컷 안의 요소 {count}개가 프레임 경계 안쪽에서만 보이게 가려요", "Items in this cut ({count}) show only inside its frame", { count: containedChildCount })}
                </span>
              </span>
              <input
                type="checkbox"
                checked={cutOutsideDrawRestricted}
                aria-label={bt("컷 밖 그리기 제한", "Hide drawing outside the cut")}
                onChange={(e) => onChangeCutOutsideDrawRestriction(e.currentTarget.checked)}
                className="size-4 shrink-0 cursor-pointer accent-accent"
              />
            </label>
          ) : null}

          <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.panelSplitTool", "컷 분할 도구를 여는 중...")} />}>
            <StudioPanelSplitPanel
              active={panelSplitActive}
              gutterPx={panelGutter}
              hint={panelSplitHint}
              onToggle={onTogglePanelSplit}
              onGutterChange={onPanelGutterChange}
            />
          </Suspense>

          <div className="mt-3.5 border-t border-line/40 pt-2.5 space-y-2.5">
            <p className="text-xs font-semibold text-fg-3">{bt("패널 배경 및 테두리", "Cut background and border")}</p>

            <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
              {bt("배경색", "Background color")}
              <input
                type="color"
                value={selected.bgColor || "#ffffff"}
                onChange={(e) => onPatch({ bgColor: e.target.value } as Partial<El>)}
                className="h-7 w-7 cursor-pointer rounded border border-line bg-transparent"
              />
            </label>

            <div className="flex items-center justify-between gap-2 text-sm text-fg-2">
              {bt("테두리 직접 설정", "Custom border")}
              <input
                type="checkbox"
                checked={!!selected.stroke}
                aria-label={bt("패널 테두리 직접 설정", "Custom border for this cut")}
                onChange={(e) => {
                  const hasStroke = e.target.checked;
                  onPatch({
                    stroke: hasStroke ? (selected.stroke || "#16100c") : undefined,
                    strokeWidth: hasStroke ? (selected.strokeWidth || 3) : undefined,
                  } as Partial<El>);
                }}
                className="size-4 accent-accent cursor-pointer"
              />
            </div>

            {!!selected.stroke && (
              <>
                <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
                  {bt("테두리 색상", "Border color")}
                  <input
                    type="color"
                    value={selected.stroke || "#16100c"}
                    onChange={(e) => onPatch({ stroke: e.target.value } as Partial<El>)}
                    className="h-7 w-7 cursor-pointer rounded border border-line bg-transparent"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
                  {bt("테두리 두께", "Border width")}
                  <span className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={16}
                      step={0.5}
                      value={selected.strokeWidth ?? 3}
                      onChange={(e) => onPatch({ strokeWidth: Number(e.target.value) } as Partial<El>)}
                      className="w-24 accent-accent cursor-pointer sm:w-28 h-2"
                    />
                    <span className="w-8 text-right text-xs tabular-nums text-fg-3">{(selected.strokeWidth ?? 3).toFixed(1)}px</span>
                  </span>
                </label>

                <div className="flex items-center justify-between gap-2 text-sm text-fg-2">
                  <span>{bt("테두리 스타일", "Border style")}</span>
                  <div className="flex gap-1 bg-card rounded-lg p-0.5 border border-line w-28">
                    {[
                      { label: bt("실선", "Solid"), v: "solid" },
                      { label: bt("점선", "Dashed"), v: "dashed" }
                    ].map((style) => (
                      <button
                        key={style.v}
                        type="button"
                        onClick={() => onPatch({ dashStyle: style.v as "solid" | "dashed" } as Partial<El>)}
                        className={cn(
                          "flex-1 rounded py-0.5 text-xs font-semibold transition-colors",
                          (selected.dashStyle ?? "solid") === style.v
                            ? "bg-accent text-on-accent"
                            : "text-fg-2 hover:bg-raised"
                        )}
                      >
                        {style.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <Suspense fallback={<p role="status" className="px-2 py-2 text-xs text-fg-3">{bt("고급 효과 설정을 불러오는 중이에요.", "Loading advanced effect settings.")}</p>}>
              <StudioComicEffectV2Drawer
                selected={selected}
                panelGutter={panelGutter}
                panelSplitRatio={panelSplitRatio}
                onPatch={onPatch}
                onCommitKnifeSplit={onCommitKnifeSplit}
              />
            </Suspense>
          </div>
        </div>
      )}
    </>
  );
}
