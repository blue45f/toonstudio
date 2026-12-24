import type { StudioNativeBrushDocumentPrepare } from "./brush/studio-native-brush-document-commit";
import { Suspense } from "react";

import { normalizeShapeParams, normalizeStrokeStyle } from "./brush/studio-stroke-shapes";
import { legacyTextGradientToSpec } from "./workspace/gradient-engine";
import {
  StudioGradientEnginePanel,
  StudioPatternFillPanel,
  StudioStrokeShapePanel,
} from "./studio-page-lazy-ui";
import {
  DEFAULT_STUDIO_SKETCH_STYLE,
  studioSketchStyleOfElement,
} from "./workspace/rough-shape";
import { StudioColorField } from "./color/StudioColorField";
import { StudioInspectorFreehandPathControls } from "./inspector/StudioInspectorFreehandPathControls";
import { StudioInspectorSection } from "./StudioInspectorSection";
import { StudioInspectorSelectionStrokeControls } from "./StudioInspectorSelectionStrokeControls";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";
import { preloadStudioPageVectorOps } from "./vector/studio-page-vector-ops-loader";

import type { Tool } from "./workspace/editor-tool-model";
import type { DrawEl, El, TextEl } from "./studio-element-model";
import type { NodeEditHandle, NodeEditTool } from "./workspace/node-edit";
import type { StudioHokusaiNaturalMediaReplaceHandler } from "./workspace/StudioHokusaiNaturalMediaInspectorMount";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";

interface StudioInspectorShapeSectionProps {
  selected: DrawEl;
  patchEl: (id: string, patch: Partial<El>) => void;
  nodeEditTool: NodeEditTool | null;
  nodeEditHandles: NodeEditHandle[];
  nodeSmoothStrength: number;
  paperVectorRefinementBusy: boolean;
  paperVectorRefinementUnavailableReason: string | null;
  color: string;
  canvasW: number;
  canvasH: number;
  currentPageId: string;
  masterEditMode: boolean;
  collaborationDocumentLocked: boolean;
  activeSurfaceReviewLocked: boolean;
  selectedContentMutationLocked: boolean;
  setNodeEditTool: import("react").Dispatch<import("react").SetStateAction<NodeEditTool | null>>;
  setNodeSmoothStrength: import("react").Dispatch<import("react").SetStateAction<number>>;
  setTool: import("react").Dispatch<import("react").SetStateAction<Tool>>;
  disarmAllPixelTools: () => void;
  announceDrawingShortcut: (message: string) => void;
  applyPaperVectorRefinement: (operation: "simplify" | "smooth") => void;
  cancelPaperVectorRefinement: () => void;
  replaceDrawWithHokusaiNaturalMedia: StudioHokusaiNaturalMediaReplaceHandler;
  prepareNativeBrushDocumentConversion?: StudioNativeBrushDocumentPrepare;
  recentColors: readonly string[];
  documentColors: readonly string[];
  ensureRecentColorsLoaded: () => void;
  rememberColor: (color: string) => void;
  previewColorPatch: (id: string, patch: Partial<El>, key: string) => void;
  onFinishColorPreview?: () => void;
  onRequestColorSample?: (applyColor: (color: string) => void) => void;
}

export function StudioInspectorShapeSection({
  selected,
  patchEl,
  nodeEditTool,
  nodeEditHandles,
  nodeSmoothStrength,
  paperVectorRefinementBusy,
  paperVectorRefinementUnavailableReason,
  color,
  canvasW,
  canvasH,
  currentPageId,
  masterEditMode,
  collaborationDocumentLocked,
  activeSurfaceReviewLocked,
  selectedContentMutationLocked,
  setNodeEditTool,
  setNodeSmoothStrength,
  setTool,
  disarmAllPixelTools,
  announceDrawingShortcut,
  applyPaperVectorRefinement,
  cancelPaperVectorRefinement,
  replaceDrawWithHokusaiNaturalMedia,
  prepareNativeBrushDocumentConversion,
  recentColors,
  documentColors,
  ensureRecentColorsLoaded,
  rememberColor,
  previewColorPatch,
  onFinishColorPreview,
  onRequestColorSample,
}: StudioInspectorShapeSectionProps) {
  const t = useT();
  const bt = useBilingual("studio.shapeSection");
  const evenoddLabel = t("studio.shape.fillEvenodd", "겹친 면 비우기");
  return (
    <StudioInspectorSection sectionId="element.shape-style" loadingLabel={t("studio.canvas.panelLoading.shapeStyle", "도형 스타일을 여는 중...")}>
      <div className="space-y-3">
        <StudioInspectorSelectionStrokeControls
          selected={selected}
          patchEl={patchEl}
          previewPatch={previewColorPatch}
          recentColors={recentColors}
          documentColors={documentColors}
          onEnsureRecentColorsLoaded={ensureRecentColorsLoaded}
          onRememberColor={rememberColor}
          onFinishColorPreview={onFinishColorPreview}
          onRequestColorSample={onRequestColorSample}
        />
        {(selected.kind === "rect" ||
          selected.kind === "ellipse" ||
          selected.kind === "star" ||
          selected.kind === "triangle" ||
          selected.kind === "polygon") && (
          <div className="mt-2.5 border-t border-line/40 pt-2.5 space-y-2.5">
            <p className="text-xs font-semibold text-fg-3 uppercase tracking-wider">{bt("채우기", "Fill")}</p>
            <StudioColorField
              label={bt("채우기 색상", "Fill color")}
              value={selected.fill ?? null}
              fallbackColor="#ffffff"
              purpose="fill"
              recentColors={recentColors}
              documentColors={documentColors}
              allowNone
              noneLabel={bt("채우기 없음", "No fill")}
              onChange={(color) =>
                patchEl(selected.id, { fill: color ?? undefined } as Partial<El>)
              }
              onPreview={(color) =>
                previewColorPatch(
                  selected.id,
                  { fill: color } as Partial<El>,
                  `color:${selected.id}:fill`,
                )
              }
              onUseColor={rememberColor}
              onLoadRecentColors={ensureRecentColorsLoaded}
              onInteractionEnd={onFinishColorPreview}
              onRequestCanvasEyedropper={
                onRequestColorSample
                  ? () =>
                      onRequestColorSample((color) => {
                        patchEl(selected.id, { fill: color } as Partial<El>);
                        rememberColor(color);
                      })
                  : undefined
              }
            />
            {(selected.kind === "rect" || selected.kind === "ellipse" || selected.kind === "star") && (
              <StudioGradientEnginePanel
                value={selected.gradient ?? null}
                onChange={(spec) => patchEl(selected.id, { gradient: spec ?? undefined } as Partial<El>)}
                title={bt("그라데이션 채우기", "Gradient fill")}
              />
            )}
            <div className="border-t border-line/40 pt-2.5">
              <StudioPatternFillPanel
                value={selected.pattern ?? null}
                onChange={(spec) => patchEl(selected.id, { pattern: spec ?? undefined } as Partial<El>)}
              />
            </div>
          </div>
        )}
        {/* 채운 면이 없는 선과 지운 자국에는 비울 면이 없다. 캔버스와 내보내기도 채운 획에서만 이 값을 읽는다. */}
        {(selected.kind === "freehand" || selected.kind === undefined) && selected.fill && selected.mode !== "eraser" && (
          <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
            <span>{evenoddLabel}</span>
            <input
              type="checkbox"
              checked={selected.fillRule === "evenodd"}
              aria-label={evenoddLabel}
              data-testid="shape-fill-evenodd"
              onChange={(event) => patchEl(selected.id, {
                fillRule: event.target.checked ? "evenodd" : undefined,
              } as Partial<El>)}
            />
          </label>
        )}
        {selected.kind && selected.kind !== "freehand" && (
          <div className="mt-2.5 border-t border-line/40 pt-2.5">
            <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.lineStylePanel", "선 스타일 패널을 여는 중...")} />}>
              <StudioStrokeShapePanel
                kind={selected.kind}
                strokeStyle={normalizeStrokeStyle(selected.strokeStyle)}
                shapeParams={normalizeShapeParams(selected.shapeParams)}
                sketch={studioSketchStyleOfElement(selected) ?? DEFAULT_STUDIO_SKETCH_STYLE}
                onPatchStrokeStyle={(patch) =>
                  patchEl(selected.id, {
                    strokeStyle: { ...normalizeStrokeStyle(selected.strokeStyle), ...patch },
                  } as Partial<El>)
                }
                onPatchShapeParams={(patch) =>
                  patchEl(selected.id, {
                    shapeParams: { ...normalizeShapeParams(selected.shapeParams), ...patch },
                  } as Partial<El>)
                }
                onPatchSketch={(patch) =>
                  patchEl(selected.id, {
                    sketch: {
                      ...(studioSketchStyleOfElement(selected) ?? DEFAULT_STUDIO_SKETCH_STYLE),
                      ...patch,
                    },
                  } as Partial<El>)
                }
              />
            </Suspense>
          </div>
        )}
        {(selected.kind ?? "freehand") === "freehand" && (
          <StudioInspectorFreehandPathControls
            selected={selected}
            nodeEditTool={nodeEditTool}
            nodeEditHandleCount={nodeEditHandles.length}
            nodeSmoothStrength={nodeSmoothStrength}
            refinementBusy={paperVectorRefinementBusy}
            refinementUnavailableReason={paperVectorRefinementUnavailableReason}
            currentColor={color}
            documentWidth={canvasW}
            documentHeight={canvasH}
            pageId={currentPageId}
            masterEditMode={masterEditMode}
            locks={{
              collaboration: collaborationDocumentLocked,
              surfaceReview: activeSurfaceReviewLocked,
              selectedContent: selectedContentMutationLocked,
            }}
            onToggleNodeEdit={() => {
              if (nodeEditTool) {
                setNodeEditTool(null);
                return;
              }
              disarmAllPixelTools();
              setNodeEditTool("move");
            }}
            onNodeEditToolChange={setNodeEditTool}
            onNodeSmoothStrengthChange={setNodeSmoothStrength}
            onRequestSelectStroke={() => {
              setNodeEditTool(null);
              disarmAllPixelTools();
              setTool("select");
              announceDrawingShortcut(bt("경로를 정리할 자유곡선 선화를 선택하세요 · Esc로 취소", "Select a freehand stroke to clean up · Esc cancels"));
            }}
            onRefine={applyPaperVectorRefinement}
            onRefineIntent={preloadStudioPageVectorOps}
            onCancelRefinement={cancelPaperVectorRefinement}
            onReplace={replaceDrawWithHokusaiNaturalMedia}
            onNativePrepare={prepareNativeBrushDocumentConversion}
          />
        )}
      </div>
    </StudioInspectorSection>
  );
}

interface StudioInspectorTextFillSectionProps {
  selected: TextEl;
  patchEl: (id: string, patch: Partial<El>) => void;
}

export function StudioInspectorTextFillSection({
  selected,
  patchEl,
}: StudioInspectorTextFillSectionProps) {
  const t = useT();
  const bt = useBilingual("studio.textFill");
  return (
    <StudioInspectorSection sectionId="element.text-fill" loadingLabel={t("studio.canvas.panelLoading.textFillStyle", "글자 채우기 스타일을 여는 중...")}>
      <div className="space-y-2.5">
        <div className="flex gap-1.5 bg-card rounded-lg p-0.5 border border-line">
          {[
            { label: bt("단색 채우기", "Solid fill"), v: "solid" },
            { label: bt("그라데이션", "Gradient"), v: "gradient" },
          ].map((mode) => (
            <button
              key={mode.v}
              type="button"
              onClick={() => patchEl(selected.id, { fillType: mode.v as "solid" | "gradient" } as Partial<El>)}
              aria-pressed={(selected.fillType ?? "solid") === mode.v}
              className={cn(
                "flex-1 rounded py-1 text-xs font-semibold transition-colors",
                (selected.fillType ?? "solid") === mode.v
                  ? "bg-accent text-on-accent"
                  : "text-fg-2 hover:bg-raised"
              )}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {(selected.fillType ?? "solid") === "gradient" && (
          <div className="space-y-2 pt-1">
            <StudioGradientEnginePanel
              value={selected.gradient ?? legacyTextGradientToSpec(selected.gradientColorStart, selected.gradientColorEnd, selected.gradientDirection)}
              onChange={(spec) => patchEl(selected.id, { gradient: spec ?? undefined } as Partial<El>)}
              allowClear={false}
              title={bt("그라데이션 편집", "Edit gradient")}
            />
          </div>
        )}
      </div>
    </StudioInspectorSection>
  );
}
