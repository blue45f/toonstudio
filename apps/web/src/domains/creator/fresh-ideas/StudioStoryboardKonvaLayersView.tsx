import { Fragment, type ReactNode } from "react";
/**
 * StudioStoryboardKonvaLayersView.tsx
 *
 * 720px Konva 2D 웹툰 캔버스 사선 폴리곤 프레임(`FrameEl.points`) · 컷 간 무클리핑 전환 브리지(`gutter:rect`) ·
 * 실벡터 조명 분위기(`FrameEl.bgColor` + `DrawEl` 그라데이션) · 집중선/스피드선 · 말풍선 + 4개 국어 리플로우 프리뷰.
 */
import { ArrowDownUp, Crosshair, Eye, GitMerge, Globe2, Scan, Sparkles, SunMoon } from "lucide-react";

import {
  BUBBLE_REFLOW_LOCALES,
  LOCALE_TYPOGRAPHY_PROFILES,
  type BubbleReflowLocale,
} from "../lettering/multilingual-bubble-reflow-solver";
import { computeBubbleShapeGeometry } from "../lettering/studio-bubble-custom-shape";
import type { EyeFlowEvaluationReport } from "../lettering/studio-bubble-double-lobe-flow";
import type { PageLocaleReflowSnapResult } from "../lettering/studio-bubble-multitail-reflow-sync";
import {
  BURST_STAR_VARIANT_PARAMS,
  bubblePathData,
  bubblePathDataMulti,
  burstStarPathData,
  doubleBubblePathData,
  normalizeExtraTails,
  thoughtBubbleBodyPath,
  thoughtTailDots,
} from "../lettering/studio-bubble-path";
import type { SpeakerAnchorPreset } from "../lettering/studio-bubble-viewport-tail-snap";
import { getSlantPresetLabelKo } from "../lettering/studio-cut-panel-slant-gutter-seed";
import type { DialogueElementLike } from "../lettering/studio-dialogue-batch";
import type { ScriptPanelSeedBinding } from "../lettering/studio-script-to-panels-seed";
import { isSfxTextElement } from "../lettering/studio-sfx-shot-curve-seed";
import { wrapKoreanBalloonLinesOptical } from "./fresh-ideas-storyboard-scroll-preflight";
import { StudioStoryboardGutterBridgePreview } from "./StudioStoryboardGutterTransitionControl";
import { StudioStoryboardAtmosphereBackdropShape } from "./StudioStoryboardLightingLayerControl";
import {
  StudioStoryboardKineticLinesShape,
  StudioStoryboardSfxShape,
} from "./StudioStoryboardSfxLayerControl";
import { StudioStoryboardFrameClipGroup } from "./StudioStoryboardSlantGutterControl";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const SPEAKER_ANCHOR_PRESET_OPTIONS: readonly {
  readonly id: SpeakerAnchorPreset;
  readonly labelKo: string;
}[] = [
  { id: "dialogue-alternating", labelKo: "교차 대화" },
  { id: "left", labelKo: "좌측 화자" },
  { id: "center-closeup", labelKo: "중앙 클로즈업" },
  { id: "right", labelKo: "우측 응답" },
  { id: "chorus-dual", labelKo: "합창 2인 꼬리" },
];

const TAIL_DIRECTION_LABEL_KO: Readonly<Record<string, string>> = {
  bottom: "하단 꼬리",
  top: "상단 꼬리",
  left: "좌측 꼬리",
  right: "우측 꼬리",
};

const BUBBLE_VARIANT_BADGE_KO: Readonly<Record<string, string>> = {
  round: "일반 타원 말풍선",
  double: "시간차 이중 로브 말풍선",
  thought: "속마음 구름 말풍선",
  shout: "외침 가시 말풍선",
  caption: "내레이션 사각 박스",
};

export interface StudioStoryboardKonvaLayersViewProps {
  readonly disabled: boolean;
  readonly firstPageCanvasH: number;
  readonly frameElements: readonly DialogueElementLike[];
  readonly atmosphereElements?: readonly DialogueElementLike[];
  readonly kineticElements?: readonly DialogueElementLike[];
  readonly gutterTransitionElements?: readonly DialogueElementLike[];
  readonly dialogueElements: readonly DialogueElementLike[];
  readonly bindings: readonly ScriptPanelSeedBinding[];
  readonly renderCutExtra?: (
    cutNumber: number,
    elements: readonly DialogueElementLike[],
  ) => ReactNode;
  readonly previewLocale: BubbleReflowLocale;
  readonly onChangePreviewLocale: (locale: BubbleReflowLocale) => void;
  readonly localizedPreviewResult: PageLocaleReflowSnapResult | null;
  readonly speakerPresetByCut: Readonly<Record<number, SpeakerAnchorPreset>>;
  readonly onSelectSpeakerPreset: (cutNumber: number, preset: SpeakerAnchorPreset) => void;
  readonly autoDoubleLobe: boolean;
  readonly onToggleAutoDoubleLobe: () => void;
  readonly staggerEyeFlow: boolean;
  readonly onToggleStaggerEyeFlow: () => void;
  readonly autoKineticLines?: boolean;
  readonly onToggleAutoKineticLines?: () => void;
  readonly autoLightingAtmosphere?: boolean;
  readonly onToggleAutoLightingAtmosphere?: () => void;
  readonly autoPanelSlantGutter?: boolean;
  readonly onToggleAutoPanelSlantGutter?: () => void;
  readonly autoGutterTransition?: boolean;
  readonly onToggleAutoGutterTransition?: () => void;
  readonly canvasEyeFlow: EyeFlowEvaluationReport;
}

export function StudioStoryboardKonvaLayersView({
  disabled,
  firstPageCanvasH,
  frameElements,
  atmosphereElements = [],
  kineticElements = [],
  gutterTransitionElements = [],
  dialogueElements,
  bindings,
  renderCutExtra,
  previewLocale,
  onChangePreviewLocale,
  localizedPreviewResult,
  speakerPresetByCut,
  onSelectSpeakerPreset,
  autoDoubleLobe,
  onToggleAutoDoubleLobe,
  staggerEyeFlow,
  onToggleStaggerEyeFlow,
  autoKineticLines = false,
  onToggleAutoKineticLines,
  autoLightingAtmosphere = false,
  onToggleAutoLightingAtmosphere,
  autoPanelSlantGutter = false,
  onToggleAutoPanelSlantGutter,
  autoGutterTransition = false,
  onToggleAutoGutterTransition,
  canvasEyeFlow,
}: StudioStoryboardKonvaLayersViewProps) {
  return (
    <div
      data-testid="fresh-ideas-canvas-balloon-preview"
      className="grid grid-cols-1 gap-3 lg:grid-cols-12"
    >
      <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums text-fg-3">
          <span className="font-medium text-fg">
            720 × {firstPageCanvasH}px Konva 2D 사선 프레임·여백 브리지·조명·말풍선 와이어프레임
          </span>
          <span
            data-testid="fresh-ideas-canvas-eyeflow-score"
            className={canvasEyeFlow.passed ? "text-good" : "text-warn"}
          >
            {canvasEyeFlow.summaryKo}
          </span>
        </div>

        <div
          role="group"
          aria-label="720px 이중 로브·시선 스태거·연출선·조명 분위기·사선 프레임·전환 브리지·다국어 리플로우 제어"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5"
        >
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={disabled}
              aria-pressed={autoDoubleLobe}
              data-testid="fresh-ideas-canvas-double-lobe-toggle"
              onClick={onToggleAutoDoubleLobe}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs ${
                autoDoubleLobe
                  ? "border-accent bg-raised font-semibold text-fg"
                  : "border-line bg-panel text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              <GitMerge size={12} className="text-accent" aria-hidden />
              <span>연속 대사 이중말풍선 병합</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              aria-pressed={staggerEyeFlow}
              data-testid="fresh-ideas-canvas-eyeflow-stagger-toggle"
              onClick={onToggleStaggerEyeFlow}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs ${
                staggerEyeFlow
                  ? "border-accent bg-raised font-semibold text-fg"
                  : "border-line bg-panel text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              <Eye size={12} className="text-accent" aria-hidden />
              <span>S-커브 시선 스태거</span>
            </button>
            {onToggleAutoKineticLines ? (
              <button
                type="button"
                disabled={disabled}
                aria-pressed={autoKineticLines}
                data-testid="fresh-ideas-canvas-kinetic-toggle"
                onClick={onToggleAutoKineticLines}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs ${
                  autoKineticLines
                    ? "border-accent bg-raised font-semibold text-fg"
                    : "border-line bg-panel text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                <Sparkles size={12} className="text-accent" aria-hidden />
                <span>추천 집중선·스피드선 자동 배치</span>
              </button>
            ) : null}
            {onToggleAutoLightingAtmosphere ? (
              <button
                type="button"
                disabled={disabled}
                aria-pressed={autoLightingAtmosphere}
                data-testid="fresh-ideas-canvas-lighting-toggle"
                onClick={onToggleAutoLightingAtmosphere}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs ${
                  autoLightingAtmosphere
                    ? "border-accent bg-raised font-semibold text-fg"
                    : "border-line bg-panel text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                <SunMoon size={12} className="text-accent" aria-hidden />
                <span>추천 조명 분위기·비네팅 자동 배치</span>
              </button>
            ) : null}
            {onToggleAutoPanelSlantGutter ? (
              <button
                type="button"
                disabled={disabled}
                aria-pressed={autoPanelSlantGutter}
                data-testid="fresh-ideas-canvas-slant-toggle"
                onClick={onToggleAutoPanelSlantGutter}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs ${
                  autoPanelSlantGutter
                    ? "border-accent bg-raised font-semibold text-fg"
                    : "border-line bg-panel text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                <Scan size={12} className="text-accent" aria-hidden />
                <span>추천 사선 프레임·여백 리듬 자동 배치</span>
              </button>
            ) : null}
            {onToggleAutoGutterTransition ? (
              <button
                type="button"
                disabled={disabled}
                aria-pressed={autoGutterTransition}
                data-testid="fresh-ideas-canvas-transition-toggle"
                onClick={onToggleAutoGutterTransition}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs ${
                  autoGutterTransition
                    ? "border-accent bg-raised font-semibold text-fg"
                    : "border-line bg-panel text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                <ArrowDownUp size={12} className="text-accent" aria-hidden />
                <span>추천 컷 간 전환 브리지 자동 배치</span>
              </button>
            ) : null}
            <span className="inline-flex items-center gap-1 pl-1 pr-1 font-mono text-xs text-fg-2">
              <Globe2 size={12} className="text-accent" aria-hidden />
              리플로우:
            </span>
            {BUBBLE_REFLOW_LOCALES.map((loc) => (
              <button
                key={loc}
                type="button"
                disabled={disabled}
                aria-pressed={previewLocale === loc}
                data-testid={`fresh-ideas-canvas-locale-${loc}`}
                onClick={() => onChangePreviewLocale(loc)}
                className={`min-h-11 rounded-lg border px-2.5 text-xs ${
                  previewLocale === loc
                    ? "border-accent bg-raised font-semibold text-fg"
                    : "border-line bg-panel text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                {LOCALE_TYPOGRAPHY_PROFILES[loc].labelKo}
                {loc === "ja" ? "(세로)" : ""}
              </button>
            ))}
          </div>
          {localizedPreviewResult ? (
            <span
              data-testid="fresh-ideas-canvas-locale-summary"
              className="font-mono text-xs tabular-nums text-accent"
            >
              크기 자동 확장 {localizedPreviewResult.resizedBubbleCount}건 · 합창 꼬리 재스냅{" "}
              {localizedPreviewResult.multiTailResnappedCount}건
            </span>
          ) : null}
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-line bg-card p-3">
          {frameElements.map((frame, fIdx) => {
            const cutNumber = frame.order ?? fIdx + 1;
            const activePreset = speakerPresetByCut[cutNumber] ?? "dialogue-alternating";
            const childAtmosphere = atmosphereElements.find((el) => el.frameId === frame.id);
            const childKinetics = kineticElements.filter((el) => el.frameId === frame.id);
            const childBridge = gutterTransitionElements.find(
              (el) => el.gutterSourceFrameId === frame.id,
            );
            const childDialogues = dialogueElements.filter((el) => el.frameId === frame.id);
            const fx = frame.x ?? 48;
            const fy = frame.y ?? 120;
            const fw = frame.width ?? 624;
            const fh = frame.height ?? 600;

            return (
              <Fragment key={frame.id}>
                <div
                  data-testid={`fresh-ideas-canvas-frame-${fIdx + 1}`}
                  className="flex flex-col gap-2 rounded-lg border-2 border-fg/25 bg-panel p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-xs tabular-nums text-fg-3">
                    <span className="font-medium text-fg">{frame.name}</span>
                    <span>
                      ({fx}, {fy}) · {fw}×{fh}px
                      {frame.gutterAfterPx ? ` · 하단여백 ${frame.gutterAfterPx}px` : ""}
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label={`컷 ${cutNumber} 화자 꼬리 앵커 프리셋`}
                    className="flex flex-wrap items-center gap-1"
                  >
                    <span className="inline-flex items-center gap-1 pr-1 font-mono text-xs text-fg-3">
                      <Crosshair size={12} className="text-accent" aria-hidden />
                      화자 스냅:
                    </span>
                    {SPEAKER_ANCHOR_PRESET_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={disabled}
                        aria-pressed={activePreset === opt.id}
                        data-testid={`fresh-ideas-cut-${cutNumber}-anchor-${opt.id}`}
                        onClick={() => onSelectSpeakerPreset(cutNumber, opt.id)}
                        className={`min-h-11 rounded-lg border px-2.5 text-xs ${
                          activePreset === opt.id
                            ? "border-accent bg-raised font-semibold text-fg"
                            : "border-line bg-card text-fg-3 hover:bg-raised"
                        } ${MOTION_BTN}`}
                      >
                        {opt.labelKo}
                      </button>
                    ))}
                  </div>

                  {renderCutExtra?.(cutNumber, childDialogues)}

                  <svg
                    viewBox={`0 0 ${fw} ${fh}`}
                    role="img"
                    aria-label={`컷 ${cutNumber} Konva 말풍선 꼬리 벡터 프리뷰`}
                    data-testid={`fresh-ideas-konva-svg-stage-${cutNumber}`}
                    className="h-auto max-h-48 w-full overflow-hidden rounded-md border border-line bg-card"
                  >
                    <StudioStoryboardFrameClipGroup
                      cutNumber={cutNumber}
                      frame={frame}
                      frameWidth={fw}
                      frameHeight={fh}
                    >
                      <StudioStoryboardAtmosphereBackdropShape
                        frameBgColor={frame.bgColor}
                        element={childAtmosphere}
                        frameWidth={fw}
                        frameHeight={fh}
                      />
                      {childKinetics.map((kin) => (
                        <StudioStoryboardKineticLinesShape
                          key={kin.id}
                          element={kin}
                          frameX={fx}
                          frameY={fy}
                        />
                      ))}
                      {childDialogues.map((dlg) => {
                        if (dlg.type !== "bubble") {
                          if (isSfxTextElement(dlg)) {
                            return (
                              <StudioStoryboardSfxShape
                                key={dlg.id}
                                element={dlg}
                                frameX={fx}
                                frameY={fy}
                              />
                            );
                          }
                          const nx = (dlg.x ?? fx + 28) - fx;
                          const ny = (dlg.y ?? fy + 36) - fy;
                          return (
                            <text
                              key={dlg.id}
                              data-testid={`fresh-ideas-konva-caption-text-${dlg.id}`}
                              x={nx + 12}
                              y={ny + 36}
                              fontSize={22}
                              fontWeight={600}
                              fill={dlg.textFill ?? dlg.fill ?? "var(--color-fg)"}
                              stroke={dlg.stroke}
                              strokeWidth={dlg.strokeWidth ?? 0}
                              paintOrder="stroke"
                            >
                              {(dlg.text ?? "").slice(0, 26)}
                            </text>
                          );
                        }
                        const bx = (dlg.x ?? fx + 28) - fx;
                        const by = (dlg.y ?? fy + 32) - fy;
                        const bw = dlg.width ?? 320;
                        const bh = dlg.height ?? 96;
                        const anchorPt = dlg.tailAnchorPoint;
                        const ax = anchorPt ? anchorPt.x - fx : bx + bw * 0.5;
                        const ay = anchorPt ? anchorPt.y - fy : by + bh + 48;
                        const extraTails = normalizeExtraTails(dlg.extraTails);
                        const geom = computeBubbleShapeGeometry({
                          width: bw,
                          height: bh,
                          theme: "classic",
                          tail: dlg.tail ?? "left",
                          tailDirection: dlg.tailDirection ?? "bottom",
                          tailXRatio: dlg.tailXRatio ?? 0.35,
                          tailHeight: dlg.tailHeight ?? 30,
                          extraTails,
                        });
                        const pathD =
                          dlg.variant === "double"
                            ? doubleBubblePathData(bw, bh, geom.tailSpec)
                            : dlg.variant === "shout"
                              ? burstStarPathData(
                                  bw,
                                  bh,
                                  BURST_STAR_VARIANT_PARAMS.shout.points,
                                  36,
                                  68,
                                )
                              : dlg.variant === "thought"
                                ? thoughtBubbleBodyPath(bw, bh)
                                : geom.extraTails.length > 0
                                  ? bubblePathDataMulti(bw, bh, geom.radius, [
                                      ...(geom.tailSpec ? [geom.tailSpec] : []),
                                      ...geom.extraTails,
                                    ])
                                  : bubblePathData(bw, bh, geom.radius, geom.tailSpec);
                        const thoughtDots =
                          dlg.variant === "thought"
                            ? thoughtTailDots({
                                width: bw,
                                height: bh,
                                direction: dlg.tailDirection ?? "bottom",
                                mirror: dlg.tail === "right" ? "right" : "left",
                                ratio: dlg.tailXRatio,
                                length: dlg.tailHeight,
                              })
                            : [];
                        return (
                          <g key={`vec-${dlg.id}`}>
                            <line
                              x1={bx + bw * 0.5}
                              y1={by + bh * 0.5}
                              x2={ax}
                              y2={ay}
                              stroke="currentColor"
                              strokeOpacity={0.32}
                              strokeWidth={2}
                              strokeDasharray="6 5"
                            />
                            <circle
                              cx={ax}
                              cy={ay}
                              r={8}
                              fill="var(--color-accent)"
                              opacity={0.85}
                            />
                            {(dlg.extraTailAnchorPoints ?? []).map((ept, eIdx) => {
                              const eax = ept.x - fx;
                              const eay = ept.y - fy;
                              return (
                                <g
                                  key={`extra-ray-${eIdx}`}
                                  data-testid={`fresh-ideas-konva-extra-tail-ray-${cutNumber}-${eIdx + 1}`}
                                >
                                  <line
                                    x1={bx + bw * 0.5}
                                    y1={by + bh * 0.5}
                                    x2={eax}
                                    y2={eay}
                                    stroke="currentColor"
                                    strokeOpacity={0.28}
                                    strokeWidth={2}
                                    strokeDasharray="4 4"
                                  />
                                  <circle
                                    cx={eax}
                                    cy={eay}
                                    r={7}
                                    fill="var(--color-accent)"
                                    opacity={0.75}
                                  />
                                </g>
                              );
                            })}
                            <g transform={`translate(${bx}, ${by})`}>
                              <path
                                d={pathD}
                                data-variant={dlg.variant ?? "round"}
                                fill="var(--color-raised)"
                                stroke="var(--color-fg)"
                                strokeWidth={3}
                                strokeLinejoin="round"
                              />
                              {thoughtDots.map((dot, dotIdx) => (
                                <ellipse
                                  key={dotIdx}
                                  cx={dot.x}
                                  cy={dot.y}
                                  rx={dot.rx}
                                  ry={dot.ry}
                                  fill="var(--color-raised)"
                                  stroke="var(--color-fg)"
                                  strokeWidth={2.4}
                                />
                              ))}
                            </g>
                          </g>
                        );
                      })}
                    </StudioStoryboardFrameClipGroup>
                  </svg>

                  <div className="flex flex-col gap-2 py-1">
                    {childDialogues.map((dlg, dIdx) => {
                      const alignRight =
                        dlg.tail === "right" || (!dlg.tail && (dlg.x ?? 0) > 220);
                      const variantKey = dlg.variant ?? "caption";
                      const variantLabel = BUBBLE_VARIANT_BADGE_KO[variantKey] ?? "식자 레이어";
                      const lines = wrapKoreanBalloonLinesOptical(dlg.text ?? "", 15);
                      const extraCount = dlg.extraTails?.length ?? 0;
                      const tailInfoKo =
                        dlg.type === "bubble" && dlg.tailDirection
                          ? ` · ${TAIL_DIRECTION_LABEL_KO[dlg.tailDirection] ?? dlg.tailDirection}(비율 ${dlg.tailXRatio ?? 0.35}, ${dlg.tailHeight ?? 30}px${extraCount > 0 ? `, 합창 ${1 + extraCount}갈래` : ""})`
                          : "";
                      const sizeInfoKo =
                        dlg.width && dlg.height
                          ? ` · ${dlg.width}×${dlg.height}px${dlg.vertical ? "·세로쓰기" : ""}`
                          : "";
                      return (
                        <div
                          key={dlg.id}
                          data-testid={`fresh-ideas-canvas-balloon-${fIdx + 1}-${dIdx + 1}`}
                          className={`flex max-w-[82%] flex-col gap-1 px-3 py-2 text-xs text-fg ${
                            alignRight ? "self-end" : "self-start"
                          } ${
                            variantKey === "caption"
                              ? "rounded-md border border-line bg-card"
                              : variantKey === "thought"
                                ? "rounded-2xl border border-dashed border-accent bg-raised"
                                : variantKey === "shout"
                                  ? "rounded-lg border-2 border-accent bg-raised font-medium"
                                  : "rounded-2xl border border-accent/60 bg-raised"
                          }`}
                        >
                          <span
                            data-testid={`fresh-ideas-canvas-tail-meta-${fIdx + 1}-${dIdx + 1}`}
                            className="font-mono text-xs tabular-nums text-fg-3"
                          >
                            {dlg.name} · {variantLabel} ({dlg.x},{dlg.y}){sizeInfoKo}
                            {tailInfoKo}
                          </span>
                          <div className="whitespace-pre-line leading-4">{lines.join("\n")}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <StudioStoryboardGutterBridgePreview cutNumber={cutNumber} element={childBridge} />
              </Fragment>
            );
          })}
        </div>
      </div>

      <div
        data-testid="fresh-ideas-canvas-layer-tree"
        className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 lg:col-span-5"
      >
        <span className="text-xs font-medium text-fg">
          비파괴 Konva 캔버스 레이어 트리 &amp; 사선 프레임·전환 브리지·명도비 바인딩
        </span>
        <p className="text-xs leading-4 text-fg-3">
          스토리 에디터 주입 시 <code>FrameEl.points</code> 4점 사선 폴리곤, 컷 간 무클리핑{" "}
          <code>DrawEl(gutter·gradient)</code> 전환 브리지, 조명 분위기 및 WCAG AA 대비율이 함께 보존돼요.
        </p>
        <ul className="space-y-1.5 font-mono text-xs tabular-nums">
          {bindings.map((binding) => {
            const cutFrame = frameElements.find((el) => el.id === binding.frameElementId);
            const cutAtmo = atmosphereElements.find(
              (el) => el.frameId === binding.frameElementId,
            );
            const cutKinetics = kineticElements.filter(
              (el) => el.frameId === binding.frameElementId,
            );
            const cutBridge = gutterTransitionElements.find(
              (el) => el.gutterSourceFrameId === binding.frameElementId,
            );
            const slantNote =
              cutFrame?.slantPresetId && cutFrame.slantPresetId !== "rect"
                ? ` · ${getSlantPresetLabelKo(cutFrame.slantPresetId)}`
                : "";
            const gutterNote = cutFrame?.gutterAfterPx
              ? ` · 여백 ${cutFrame.gutterAfterPx}px`
              : "";
            return (
              <li
                key={binding.frameElementId}
                className="rounded-lg border border-line bg-card px-2.5 py-2 text-fg-2"
              >
                <div className="font-medium text-fg">
                  [Frame] 컷 {binding.cutNumber} ({binding.frameElementId}){slantNote}
                  {gutterNote}
                </div>
                {cutAtmo ? (
                  <div className="mt-1 pl-2 text-good">
                    ↳ [draw:rect] {cutAtmo.name} ({cutAtmo.gradient?.type ?? "linear"})
                  </div>
                ) : null}
                {cutKinetics.map((kin) => (
                  <div key={kin.id} className="mt-1 pl-2 text-accent">
                    ↳ [{kin.type}] {kin.name} · {kin.lineCount}선
                    {kin.type === "focusLines" ? ` (내경 ${kin.innerRadius}px)` : ` (${kin.direction})`}
                  </div>
                ))}
                {binding.dialogueBindings.map((db) => (
                  <div key={db.elementId} className="mt-1 pl-2 text-fg-3">
                    ↳ [{db.seededVariant === "double" ? "double" : db.kind}] {db.speaker ?? "내레이션"} ·{" "}
                    {db.elementId}
                    {db.seededTailDirection
                      ? ` (${db.seededTailDirection} r=${db.seededTailXRatio} h=${db.seededTailHeight}px${db.seededExtraTailCount ? ` +합창 ${db.seededExtraTailCount}갈래` : ""})`
                      : ""}
                  </div>
                ))}
                {cutBridge ? (
                  <div className="mt-1 pl-2 text-accent">
                    ↳ [gutter:rect] {cutBridge.name} (무클리핑 {cutBridge.height}px)
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
