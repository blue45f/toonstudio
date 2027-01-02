import {
  useId,
  useSyncExternalStore,
  type ReactElement,
  type SVGProps,
} from "react";

import { StudioColorVisionHintPreview } from "./StudioColorVisionHintPreview";
import {
  Camera3dPreview,
  CameraActionPreview,
  Lighting3dPreview,
  Object3dPreview,
  ObjectSnapPreview,
  ObjectTransformActionPreview,
  Pose3dPreview,
} from "./tool-hint-preview/studio-tool-hint-preview-3d";
import {
  BrushSizePreview,
  BrushWorkflowPreview,
  OpacityPreview,
  PressurePreview,
  StabilizerPreview,
  SymmetryPreview,
} from "./tool-hint-preview/studio-tool-hint-preview-brush-dynamics";
import {
  ColorPalettePreview,
  FilterPreview,
} from "./tool-hint-preview/studio-tool-hint-preview-color-and-filter";
import {
  ErasePreview,
  FillPreview,
  InkPreview,
  LassoFillPreview,
  LineArtPreview,
  LiquifyPreview,
  PixelInkPreview,
  SamplePreview,
  SelectionPreview,
  SmudgePreview,
} from "./tool-hint-preview/studio-tool-hint-preview-drawing";
import {
  LassoPreview,
  PolygonLassoPreview,
  SelectionAdjustPreview,
  SelectionBoundaryPreview,
  SelectionBrushPreview,
  SelectionCombinePreview,
  SelectionContentTransformPreview,
  SelectionHistoryPreview,
  SelectionLayoutPreview,
  SelectionMarqueeTransformPreview,
} from "./tool-hint-preview/studio-tool-hint-preview-selection";
import {
  BubblePreview,
  DirectShapePreview,
  ImagePreview,
  ReferencePreview,
  ShapeFillPreview,
  ShapeKindPreview,
  TextPreview,
} from "./tool-hint-preview/studio-tool-hint-preview-shapes-and-media";
import { COLOR } from "./tool-hint-preview/studio-tool-hint-preview-shared";
import {
  AudioPreview,
  FrameActionPreview,
  FrameSequencePreview,
  KeyframePreview,
  MotionFxPreview,
  OnionSkinPreview,
  TimelinePreview,
  TimelapsePreview,
  VideoExportPreview,
} from "./tool-hint-preview/studio-tool-hint-preview-timeline";
import {
  CropPreview,
  DismissPreview,
  FlipViewPreview,
  HistoryPreview,
  HistoryStepPreview,
  LayerActionPreview,
  LayerPreview,
  LayerSelectionActionPreview,
  MarqueePreview,
  PanPreview,
  PerspectivePreview,
  RotateViewPreview,
  TransformPreview,
  ViewHudPreview,
  ZoomViewPreview,
} from "./tool-hint-preview/studio-tool-hint-preview-viewport-and-history";
import {
  BackgroundLibraryPreview,
  CharacterBuilderPreview,
  CommentInboxPreview,
  CommentPreview,
  ContinuityCheckPreview,
  DrawWorkflowPreview,
  EditWorkflowPreview,
  FileWorkflowPreview,
  InsertContentPreview,
  MannequinPoserPreview,
  PanelLayoutPreview,
  ReaderPreviewPreview,
  ReviewWorkflowPreview,
  SettingsSlidersPreview,
  StoryboardGridPreview,
  StyleLibraryPreview,
  TeamCollaborationPreview,
  VerticalPreviewPreview,
  ViewWorkflowPreview,
  WorkspaceActionPreview,
  WorkspaceFocusPreview,
} from "./tool-hint-preview/studio-tool-hint-preview-workspace";

import type {
  StudioToolHintPreviewKind,
  StudioToolHintPreviewSpec,
} from "../inspector/tool-hint-preview-kind";

/**
 * Small, semantic tool demonstrations used by the Studio's rich hints.
 *
 * Keep this list deliberately finite: every supported kind has a designed
 * preview rather than falling back to an unrelated generic animation.
 */
export type { StudioToolHintPreviewKind } from "../inspector/tool-hint-preview-kind";

export type StudioToolHintPreviewProps = Omit<
  SVGProps<SVGSVGElement>,
  "children" | "viewBox" | "kind"
> & StudioToolHintPreviewSpec & {
  /** Overrides the operating-system preference. Useful for deterministic tests. */
  reducedMotion?: boolean;
};

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function normalizePreviewVariant(value: string | undefined): string {
  return (value ?? "")
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("ko-KR")
    .replaceAll("_", "-")
    .replace(/\s+/gu, "-");
}

function subscribeToReducedMotion(onChange: () => void): () => void {
  if (typeof globalThis.matchMedia !== "function") return () => undefined;

  const media = globalThis.matchMedia(REDUCED_MOTION_QUERY);
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }

  // Older iPadOS WebViews expose only the legacy MediaQueryList listener API.
  media.addListener(onChange);
  return () => media.removeListener(onChange);
}

function systemPrefersReducedMotion(): boolean {
  return typeof globalThis.matchMedia === "function"
    ? globalThis.matchMedia(REDUCED_MOTION_QUERY).matches
    : true;
}

function useSystemReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeToReducedMotion,
    systemPrefersReducedMotion,
    () => true
  );
}

function renderPreview(
  kind: StudioToolHintPreviewKind,
  animate: boolean,
  id: string,
  variant: string
): ReactElement {
  switch (kind) {
    case "select":
      return <SelectionPreview animate={animate} />;
    case "transform":
      return <TransformPreview animate={animate} />;
    case "pan":
      return <PanPreview animate={animate} />;
    case "ink":
      return <InkPreview animate={animate} />;
    case "pixel-ink":
      return <PixelInkPreview animate={animate} />;
    case "erase":
      return <ErasePreview animate={animate} />;
    case "fill":
      return <FillPreview animate={animate} />;
    case "sample":
      return <SamplePreview animate={animate} />;
    case "color-palette":
      return <ColorPalettePreview animate={animate} variant={variant} />;
    case "shape":
      return <DirectShapePreview animate={animate} variant={variant} />;
    case "smart-shape":
      return <ShapeKindPreview animate={animate} kind="smart" variant={variant} />;
    case "shape-rect":
      return <ShapeKindPreview animate={animate} kind="rect" />;
    case "shape-ellipse":
      return <ShapeKindPreview animate={animate} kind="ellipse" />;
    case "shape-fill":
      return <ShapeFillPreview animate={animate} variant={variant} />;
    case "text":
      return <TextPreview animate={animate} clipId={`${id}-text-clip`} />;
    case "bubble":
      return <BubblePreview animate={animate} variant={variant} />;
    case "comment":
      return <CommentPreview animate={animate} />;
    case "image":
      return <ImagePreview animate={animate} />;
    case "reference":
      return <ReferencePreview animate={animate} />;
    case "filter":
      return <FilterPreview animate={animate} clipId={`${id}-filter-clip`} variant={variant} />;
    case "smudge":
      return <SmudgePreview animate={animate} />;
    case "liquify":
      return <LiquifyPreview animate={animate} />;
    case "lasso":
      return <LassoPreview animate={animate} />;
    case "polygon-lasso":
      return <PolygonLassoPreview animate={animate} />;
    case "selection-brush":
      return <SelectionBrushPreview animate={animate} />;
    case "selection-replace":
      return <SelectionCombinePreview animate={animate} operation="replace" />;
    case "selection-add":
      return <SelectionCombinePreview animate={animate} operation="add" />;
    case "selection-subtract":
      return <SelectionCombinePreview animate={animate} operation="subtract" />;
    case "selection-intersect":
      return <SelectionCombinePreview animate={animate} operation="intersect" />;
    case "selection-boundary":
      return <SelectionBoundaryPreview animate={animate} variant={variant} />;
    case "selection-history":
      return <SelectionHistoryPreview animate={animate} variant={variant} />;
    case "selection-marquee-transform":
      return <SelectionMarqueeTransformPreview animate={animate} variant={variant} />;
    case "selection-content-transform":
      return <SelectionContentTransformPreview animate={animate} variant={variant} />;
    case "selection-adjust":
      return <SelectionAdjustPreview animate={animate} variant={variant} />;
    case "selection-layout":
      return <SelectionLayoutPreview animate={animate} variant={variant} />;
    case "lasso-fill":
      return <LassoFillPreview animate={animate} />;
    case "marquee-rect":
      return <MarqueePreview animate={animate} ellipse={false} />;
    case "marquee-ellipse":
      return <MarqueePreview animate={animate} ellipse />;
    case "crop":
      return <CropPreview animate={animate} />;
    case "perspective":
      return <PerspectivePreview animate={animate} />;
    case "rotate-view":
      return <RotateViewPreview animate={animate} variant={variant} />;
    case "flip-view":
      return <FlipViewPreview animate={animate} variant={variant} />;
    case "brush-size":
      return <BrushSizePreview animate={animate} variant={variant} />;
    case "opacity":
      return <OpacityPreview animate={animate} patternId={`${id}-opacity-checker`} variant={variant} />;
    case "stabilizer":
      return <StabilizerPreview animate={animate} variant={variant} />;
    case "pressure":
      return <PressurePreview animate={animate} variant={variant} />;
    case "symmetry":
      return <SymmetryPreview animate={animate} variant={variant} />;
    case "zoom-view":
      return <ZoomViewPreview animate={animate} variant={variant} clipId={`${id}-zoom-fit-clip`} />;
    case "view-hud":
      return <ViewHudPreview animate={animate} variant={variant} />;
    case "color-vision":
      return <StudioColorVisionHintPreview animate={animate} variant={variant} filterId={`${id}-color-vision`} />;
    case "dismiss":
      return <DismissPreview animate={animate} />;
    case "history":
      return <HistoryPreview animate={animate} />;
    case "undo":
      return <HistoryStepPreview animate={animate} direction="undo" />;
    case "redo":
      return <HistoryStepPreview animate={animate} direction="redo" />;
    case "layer":
      return <LayerPreview animate={animate} />;
    case "layer-visibility":
      return <LayerActionPreview animate={animate} action="visibility" variant={variant} />;
    case "layer-lock":
      return <LayerActionPreview animate={animate} action="lock" variant={variant} />;
    case "layer-merge":
      return <LayerActionPreview animate={animate} action="merge" variant={variant} />;
    case "layer-actions":
      return <LayerActionPreview animate={animate} action="actions" variant={variant} />;
    case "layer-duplicate":
      return <LayerSelectionActionPreview animate={animate} action="duplicate" />;
    case "layer-reorder-front":
      return <LayerSelectionActionPreview animate={animate} action="front" />;
    case "layer-reorder-back":
      return <LayerSelectionActionPreview animate={animate} action="back" />;
    case "layer-delete":
      return <LayerSelectionActionPreview animate={animate} action="delete" />;
    case "timeline":
      return <TimelinePreview animate={animate} variant={variant} />;
    case "keyframe":
      return <KeyframePreview animate={animate} />;
    case "frame-sequence":
      return <FrameSequencePreview animate={animate} />;
    case "frame-capture":
      return <FrameActionPreview animate={animate} action="capture" variant={variant} />;
    case "frame-playback":
      return <FrameActionPreview animate={animate} action="playback" variant={variant} />;
    case "frame-reorder":
      return <FrameActionPreview animate={animate} action="reorder" variant={variant} />;
    case "frame-duplicate":
      return <FrameActionPreview animate={animate} action="duplicate" variant={variant} />;
    case "frame-delete":
      return <FrameActionPreview animate={animate} action="delete" variant={variant} />;
    case "onion-skin":
      return <OnionSkinPreview animate={animate} variant={variant} />;
    case "timelapse":
      return <TimelapsePreview animate={animate} />;
    case "motion-fx":
      return <MotionFxPreview animate={animate} />;
    case "video-export":
      return <VideoExportPreview animate={animate} />;
    case "audio":
      return <AudioPreview animate={animate} />;
    case "object-3d":
      return <Object3dPreview animate={animate} />;
    case "object-translate":
      return <ObjectTransformActionPreview animate={animate} action="translate" variant={variant} />;
    case "object-rotate":
      return <ObjectTransformActionPreview animate={animate} action="rotate" variant={variant} />;
    case "object-scale":
      return <ObjectTransformActionPreview animate={animate} action="scale" variant={variant} />;
    case "object-ground":
      return <ObjectTransformActionPreview animate={animate} action="ground" variant={variant} />;
    case "object-snap":
      return <ObjectSnapPreview animate={animate} variant={variant} />;
    case "pose-3d":
      return <Pose3dPreview animate={animate} />;
    case "camera-3d":
      return <Camera3dPreview animate={animate} />;
    case "camera-zoom":
      return <CameraActionPreview animate={animate} action="zoom" variant={variant} />;
    case "camera-reset":
      return <CameraActionPreview animate={animate} action="reset" variant={variant} />;
    case "camera-orbit":
      return <CameraActionPreview animate={animate} action="orbit" variant={variant} />;
    case "quad-view":
      return <CameraActionPreview animate={animate} action="quad" variant={variant} />;
    case "lighting-3d":
      return <Lighting3dPreview animate={animate} />;
    case "line-art":
      return <LineArtPreview animate={animate} variant={variant} />;
    case "assets":
      return <WorkspaceActionPreview animate={animate} kind="assets" />;
    case "panel-layout":
      return <PanelLayoutPreview animate={animate} variant={variant} />;
    case "character-3d":
      return <CharacterBuilderPreview animate={animate} />;
    case "mannequin-3d":
      return <MannequinPoserPreview animate={animate} />;
    case "background-library":
      return <BackgroundLibraryPreview animate={animate} />;
    case "style-library":
      return <StyleLibraryPreview animate={animate} />;
    case "storyboard-grid":
      return <StoryboardGridPreview animate={animate} />;
    case "review-workflow":
      return <ReviewWorkflowPreview animate={animate} />;
    case "team-collaboration":
      return <TeamCollaborationPreview animate={animate} />;
    case "continuity-check":
      return <ContinuityCheckPreview animate={animate} />;
    case "vertical-preview":
      return <VerticalPreviewPreview animate={animate} />;
    case "reader-preview":
      return <ReaderPreviewPreview animate={animate} />;
    case "workspace-focus":
      return <WorkspaceFocusPreview animate={animate} variant={variant} />;
    case "file-workflow":
      return <FileWorkflowPreview animate={animate} />;
    case "edit-workflow":
      return <EditWorkflowPreview animate={animate} />;
    case "insert-content":
      return <InsertContentPreview animate={animate} />;
    case "comment-inbox":
      return <CommentInboxPreview animate={animate} />;
    case "draw-workflow":
      return <DrawWorkflowPreview animate={animate} />;
    case "view-workflow":
      return <ViewWorkflowPreview animate={animate} />;
    case "export":
      return <WorkspaceActionPreview animate={animate} kind="export" />;
    case "export-options":
      return <SettingsSlidersPreview animate={animate} exportMode />;
    case "project":
      return <WorkspaceActionPreview animate={animate} kind="project" />;
    case "fullscreen":
      return <WorkspaceActionPreview animate={animate} kind="fullscreen" variant={variant} />;
    case "settings":
      return <WorkspaceActionPreview animate={animate} kind="settings" />;
    case "save":
      return <WorkspaceActionPreview animate={animate} kind="save" />;
    case "publish":
      return <WorkspaceActionPreview animate={animate} kind="publish" />;
    case "ai-assist":
      return <WorkspaceActionPreview animate={animate} kind="ai" />;
    case "brush-library":
      return <BrushWorkflowPreview animate={animate} action="library" />;
    case "brush-favorite":
      return <BrushWorkflowPreview animate={animate} action="favorite" variant={variant} />;
    case "brush-slot":
      return <BrushWorkflowPreview animate={animate} action="slot" />;
    case "brush-studio":
      return <BrushWorkflowPreview animate={animate} action="studio" />;
    case "draw-settings":
      return <SettingsSlidersPreview animate={animate} variant={variant} />;
  }

  const exhaustiveKind: never = kind;
  throw new Error(`Unsupported Studio tool hint preview: ${exhaustiveKind}`);
}

/**
 * Warm-ink, asset-free micro demonstration for a Studio tool hint.
 *
 * The preview is decorative by default. Pass `aria-label` (or
 * `aria-labelledby`) when it conveys information not already present in the
 * tooltip copy. Motion follows the OS preference unless `reducedMotion` is
 * supplied explicitly.
 */
export function StudioToolHintPreview({
  kind,
  variant,
  reducedMotion,
  className,
  role,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-hidden": ariaHidden,
  ...svgProps
}: StudioToolHintPreviewProps): ReactElement {
  const systemReducedMotion = useSystemReducedMotion();
  const animate = !(reducedMotion ?? systemReducedMotion);
  const id = `studio-tool-preview-${useId().replaceAll(":", "")}`;
  const hasAccessibleName = Boolean(ariaLabel || ariaLabelledBy);
  const normalizedVariant = normalizePreviewVariant(variant ?? kind);

  return (
    <svg
      {...svgProps}
      data-studio-tool-hint-preview={kind}
      data-preview-kind={kind}
      data-preview-variant={normalizedVariant}
      data-motion={animate ? "animated" : "reduced"}
      viewBox="0 0 216 104"
      preserveAspectRatio="xMidYMid meet"
      className={["block h-auto w-full", className].filter(Boolean).join(" ")}
      focusable="false"
      role={hasAccessibleName ? role ?? "img" : role}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-hidden={hasAccessibleName ? ariaHidden : true}
    >
      <defs>
        <pattern id={`${id}-ledger`} width="16" height="16" patternUnits="userSpaceOnUse">
          <path d="M16 0H0v16" fill="none" stroke={COLOR.line} strokeWidth=".7" opacity=".28" />
        </pattern>
      </defs>
      <rect x=".5" y=".5" width="215" height="103" rx="7.5" fill={COLOR.card} stroke={COLOR.line} />
      <rect x="1" y="1" width="214" height="102" rx="7" fill={`url(#${id}-ledger)`} />
      <path d="M16 88h184" stroke={COLOR.lineStrong} strokeWidth=".8" opacity=".42" />
      <circle cx="16" cy="88" r="2" fill={COLOR.accent} opacity=".72" />
      {renderPreview(kind, animate, id, normalizedVariant)}
    </svg>
  );
}
