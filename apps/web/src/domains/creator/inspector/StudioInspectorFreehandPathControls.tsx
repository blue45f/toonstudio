import { StudioNativeBrushDocumentInspectorMount } from "../brush/StudioNativeBrushDocumentInspectorMount";
import type { StudioNativeBrushDocumentPrepare } from "../brush/studio-native-brush-document-commit";
import { isPressureWidthBrush, type NodeEditTool } from "../workspace/node-edit";
import {
  StudioHokusaiNaturalMediaInspectorMount,
  type StudioHokusaiNaturalMediaReplaceHandler,
} from "../workspace/StudioHokusaiNaturalMediaInspectorMount";
import { StudioNodeEditPanel } from "../workspace/StudioNodeEditPanel";

import type { DrawEl } from "../studio-element-model";
import type { ReactElement } from "react";

interface StudioInspectorFreehandPathControlsProps {
  readonly selected: DrawEl;
  readonly nodeEditTool: NodeEditTool | null;
  readonly nodeEditHandleCount: number;
  readonly nodeSmoothStrength: number;
  readonly refinementBusy: boolean;
  readonly refinementUnavailableReason: string | null;
  readonly currentColor: string;
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly pageId: string;
  readonly masterEditMode: boolean;
  readonly locks: Readonly<{
    collaboration: boolean;
    surfaceReview: boolean;
    selectedContent: boolean;
  }>;
  readonly onToggleNodeEdit: () => void;
  readonly onNodeEditToolChange: (tool: NodeEditTool) => void;
  readonly onNodeSmoothStrengthChange: (strength: number) => void;
  readonly onRequestSelectStroke: () => void;
  readonly onRefine: (operation: "simplify" | "smooth") => void;
  /** 경로 정리 구역에 다가갈 때 정리 명령 본문을 미리 받는다. */
  readonly onRefineIntent?: () => void;
  readonly onCancelRefinement: () => void;
  readonly onReplace: StudioHokusaiNaturalMediaReplaceHandler;
  readonly onNativePrepare?: StudioNativeBrushDocumentPrepare;
}

/**
 * Keeps freehand path editing and optional natural-media conversion in one bounded leaf.
 * Document mutation, tool transitions, collaboration locks, and history stay parent-owned.
 */
export function StudioInspectorFreehandPathControls({
  selected,
  nodeEditTool,
  nodeEditHandleCount,
  nodeSmoothStrength,
  refinementBusy,
  refinementUnavailableReason,
  currentColor,
  documentWidth,
  documentHeight,
  pageId,
  masterEditMode,
  locks,
  onToggleNodeEdit,
  onNodeEditToolChange,
  onNodeSmoothStrengthChange,
  onRequestSelectStroke,
  onRefine,
  onRefineIntent,
  onCancelRefinement,
  onReplace,
  onNativePrepare,
}: StudioInspectorFreehandPathControlsProps): ReactElement {
  return (
    <>
      <div className="mt-2.5 border-t border-line/40 pt-2.5">
        <StudioNodeEditPanel
          active={nodeEditTool !== null}
          tool={nodeEditTool ?? "move"}
          handleCount={nodeEditHandleCount}
          widthModeSupported={isPressureWidthBrush(selected.brush, selected.mode)}
          smoothStrength={nodeSmoothStrength}
          refinementBusy={refinementBusy}
          refinementUnavailableReason={refinementUnavailableReason}
          onSmoothStrengthChange={onNodeSmoothStrengthChange}
          onToggle={onToggleNodeEdit}
          onToolChange={onNodeEditToolChange}
          onRequestSelectStroke={onRequestSelectStroke}
          onRefine={onRefine}
          onRefineIntent={onRefineIntent}
          onCancelRefinement={onCancelRefinement}
        />
      </div>
      <div className="mt-2.5 border-t border-line/40 pt-2.5">
        <StudioHokusaiNaturalMediaInspectorMount
          visible
          selected={selected}
          currentColor={currentColor}
          documentWidth={documentWidth}
          documentHeight={documentHeight}
          pageId={pageId}
          masterEditMode={masterEditMode}
          locks={locks}
          onReplace={onReplace}
        />
        <StudioNativeBrushDocumentInspectorMount
          selected={selected} documentWidth={documentWidth} documentHeight={documentHeight}
          pageId={pageId} masterEditMode={masterEditMode}
          disabled={locks.collaboration || locks.surfaceReview || locks.selectedContent}
          onPrepare={onNativePrepare}
        />
      </div>
    </>
  );
}
