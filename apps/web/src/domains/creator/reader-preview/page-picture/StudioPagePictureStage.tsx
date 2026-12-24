/**
 * 페이지 한 장을 화면 밖에서 그리는 무대.
 *
 * 편집 캔버스의 문서 층을 그대로 올리고, 배경도 캔버스와 같은 순서로 깐다. 그래서 줄바꿈, 말풍선 윤곽, 붓 질감, 필터, 마스크,
 * 클리핑이 캔버스와 내보낸 그림과 같다. 편집 중인 캔버스의 페이지나 선택은 건드리지 않는다.
 */
import { useLayoutEffect, useRef } from "react";
import { Layer, Rect, Stage } from "react-konva/lib/ReactKonvaCore";

import "../../render/studio-konva-runtime";

import { normalizeStudioPaperSurfaceSettings } from "../../brush/studio-paper-granulation-runtime";
import { studioPageCanvasWidth } from "../../canvas/studio-page-canvas-size";
import { StudioCanvasViewportDocumentLayer, type StudioCanvasViewportDocumentLayerProps } from "../../canvas/StudioCanvasViewportDocumentLayer";
import { StudioPanelPaperBackdrops } from "../../canvas/StudioPanelPaperBackdrops";
import { useStudioLayerImageSmoothing } from "../../canvas/use-studio-layer-image-smoothing";
import { StudioRasterSurfaceContext } from "../../render/studio-raster-surface";
import { normalizeAnimationTimelineDoc } from "../../timeline/anim-tracks";
import { DEFAULT_ONION_SKIN } from "../../timeline/frame-animation";
import { studioBackgroundGradientColorStops } from "../../workspace/background-gradient-color-stops";

import type { PageState } from "../../project/page-state";
import type { El } from "../../studio-element-model";
import type Konva from "konva";

export interface StudioPagePictureSource {
  /** 원고·로그인 경계. 그림 보관대에서는 다른 경계의 그림을 다시 쓰지 않는다. */
  readonly authority?: string;
  /** 공통 요소를 합치지 않은 페이지. */
  readonly page: PageState;
  /** 페이지 아래에 까는 공통 요소. */
  readonly masterElements: El[];
  readonly theme: StudioCanvasViewportDocumentLayerProps["webtoonTheme"];
  /** 독자 미리보기가 아닌 곳의 그림. 같은 페이지라도 모습과 크기가 달라서 따로 보관한다. */
  readonly use?: "export";
  /** 투명한 파일로 내보낼 때처럼 페이지의 배경과 종이 결을 뺀다. 컷의 종이는 남는다. */
  readonly isTransparent?: boolean;
  /** 그림을 놓을 자리의 폭(px). 없으면 가장 넓은 독자 미리보기에 맞춘다. */
  readonly frameWidth?: number;
}

export interface StudioPagePicturePaper {
  readonly tile: HTMLCanvasElement;
  readonly opacity: number;
}

const NO_IDS: ReadonlySet<string> = new Set();
const NO_DRAWING = { current: null };
const nothing = () => undefined;

/** 보기만 하는 문서 층. 고른 것, 고치는 중이던 미리보기, 재생 위치는 편집 중인 페이지의 것이라 넣지 않는다. */
function documentLayerProps({ page, masterElements, theme }: StudioPagePictureSource, scale: number): StudioCanvasViewportDocumentLayerProps {
  return {
    activePage: page, groups: page.groups ?? [], masterRenderEls: masterElements, webtoonTheme: theme, effScale: scale,
    animTimeline: normalizeAnimationTimelineDoc(page.animTimeline),
    paperSurfaceForPreview: normalizeStudioPaperSurfaceSettings(page.paperSurface),
    studioLiveGesturePreviewRenderPlan: {
      elements: page.elements, previewElementIds: NO_IDS, authoritativeHandoffIds: [], previewSequenceByElementId: new Map(), authoritativeHandoffToken: "",
    },
    studioWorkAssetRenderProjection: { elements: page.elements, placeholders: [] },
    studioWorkAssetRenderPlaceholders: [],
    isExporting: true, canvasInteractionBlocked: true, masterEditMode: false, tool: "draw", drawingRef: NO_DRAWING, pagesHi: 0,
    activeGroupId: null, selectedId: null, marqueeIds: [], selectionLockState: "unlocked", groupMovementBlockedIds: NO_IDS,
    localHiddenElementIds: NO_IDS, studioRasterHiddenOperationIds: NO_IDS, canonicalDryMediaHiddenElementId: null,
    advancedFillPreview: null, bubbleShapeDraft: null, nodeEditDraft: null,
    studioBlendPreview: null, studioFilterPreview: null, studioFilterPageComposite: null,
    frameAnimOpen: false, frameAnimTargetId: null, onionSkin: DEFAULT_ONION_SKIN,
    timelineOpen: false, timelinePlaying: false, timelinePlayhead: 0, timelinePreviewFrame: 0, timelapseCapturing: false,
    activeSurfaceReviewLocked: false, advancedFillArmed: false, autoColorScribbleCanvasArmed: false, bubbleShapeArmed: false,
    canvasPickArmed: false, commentPinArmed: false, cropArmed: false, dodgeBurnArmed: false, eyedropperActive: false,
    filterMaskPaintArmed: false, healCloneArmed: false, historyBrushArmed: false, layerMaskPaintArmed: false, liquifyArmed: false,
    nodeEditArmed: false, panelSplitArmed: false, pixelToolArmed: false, puppetWarpArmed: false, quickMaskArmed: false,
    smudgeArmed: false, wetMixArmed: false,
    commitTextTransformEnd: nothing, endLiveResourceEdit: nothing, isCanvasGroupDragActive: () => false, nodeInteractionBegin: () => false,
    onHokusaiCanonicalImageReady: nothing, onLivingInkCanonicalImageReady: nothing, patchEl: nothing, patchElementAfterDragRestore: nothing,
    selectElementFromCanvas: nothing, setElementNodeRef: nothing, snapBoundFunc: (position) => position, startEditText: nothing,
  };
}

export function StudioPagePictureStage({ surface, source, scale, paper, onMount }: {
  /** 이 무대의 이름. 여기 놓인 그림을 편집 캔버스의 같은 그림과 가린다. 시험이 편집 캔버스를 대신할 때만 비운다. */
  readonly surface: string | undefined;
  readonly source: StudioPagePictureSource;
  readonly scale: number;
  readonly paper: StudioPagePicturePaper | null;
  /** 무대가 붙은 뒤 한 번 부른다. */
  readonly onMount: (stage: Konva.Stage) => void;
}) {
  const stage = useRef<Konva.Stage>(null);
  const ground = useRef<Konva.Layer>(null);
  const drawing = useRef<Konva.Layer>(null);
  const { page, masterElements, isTransparent } = source;
  useStudioLayerImageSmoothing(ground, scale, page.canvasH);
  useStudioLayerImageSmoothing(drawing, scale, page.canvasH);
  useLayoutEffect(() => {
    if (!stage.current) return;
    // 배율에 이미 화소 밀도를 넣었다. 화면 배율을 또 곱하면 메모리만 네 배로 든다.
    for (const layer of stage.current.getLayers()) layer.getCanvas().setPixelRatio(1);
    onMount(stage.current);
  }, [onMount]);
  const { bg, bgGrad, canvasH: height } = page;
  const width = studioPageCanvasWidth(page);
  return (
    <Stage ref={stage} width={width * scale} height={height * scale} scaleX={scale} scaleY={scale} listening={false}>
      <Layer ref={ground} listening={false}>
        {isTransparent ? null : (
          <Rect
            name="bg"
            width={width}
            height={height}
            fill={bgGrad ? undefined : bg}
            fillLinearGradientStartPoint={bgGrad ? { x: 0, y: 0 } : undefined}
            fillLinearGradientEndPoint={bgGrad ? { x: 0, y: height } : undefined}
            fillLinearGradientColorStops={bgGrad ? (studioBackgroundGradientColorStops(bgGrad) as (string | number)[]) : undefined}
          />
        )}
        <StudioPanelPaperBackdrops
          elements={page.elements}
          masterElements={page.hideMaster ? undefined : masterElements}
          groups={page.groups ?? []}
          activeEraserTool={false}
        />
        {paper ? (
          <Rect
            name="paper-grain"
            width={width}
            height={height}
            perfectDrawEnabled={false}
            // Konva는 캔버스 타일도 받지만 React-Konva의 타입은 그림 요소만 적는다.
            fillPatternImage={paper.tile as unknown as HTMLImageElement}
            fillPatternRepeat="repeat"
            opacity={paper.opacity}
            globalCompositeOperation="multiply"
          />
        ) : null}
      </Layer>
      <Layer ref={drawing} listening={false}>
        <StudioRasterSurfaceContext.Provider value={surface}>
          <StudioCanvasViewportDocumentLayer {...documentLayerProps(source, scale)} />
        </StudioRasterSurfaceContext.Provider>
      </Layer>
    </Stage>
  );
}
