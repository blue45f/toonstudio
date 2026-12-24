import { useLayoutEffect, useRef } from "react";
import { Group as KGroup, Rect as KRect, Text as KText, TextPath as KTextPath } from "react-konva/lib/ReactKonvaCore";

import {
  BUBBLE_TEXT_MEASURER,
  verticalBlockAlign,
  verticalTextItemGeometry,
  verticalTextLayout,
} from "./lettering/studio-bubble-text-runtime";
import {
  planDialogueVerticalRubyOverlayPlacements,
  readDialogueRubySpans,
} from "./lettering/studio-dialogue-ruby-layout";
import { studioTextLines, studioTextNeedsLines, studioTextWidth } from "./lettering/studio-element-lines";
import { StudioKonvaLineLetters } from "./lettering/StudioKonvaLineLetters";
import { studioTextRaisedPx } from "./lettering/studio-text-baseline-shift";
import { computeTextBoxBackgroundRect, computeTextScaleTransform, hasStudioTextBoxStyle, readStudioTextBoxStyleFromElement } from "./lettering/studio-text-box-style";
import { layoutTextInShape, readShapeFlowOutline, resolveStudioTextShapeFlow } from "./lettering/studio-text-shape-flow";
import {
  buildTextPathData,
  isFlatTextPath,
  normalizeTextPath,
  textPathAdvanceWidth,
} from "./lettering/studio-text-path";
import { turnStudioShadowWithView } from "./render/studio-view-shadow";
import {
  estimateTextGradientBBox,
  konvaGradientProps,
  legacyTextGradientToSpec,
} from "./workspace/gradient-engine";
import { textNodeProps } from "./workspace/node-props";
import { toKonvaSkewAttrs } from "./workspace/skew";
import { useStudioCanvasFontFamily } from "./workspace/studio-font-epoch";

import type { El } from "./studio-element-model";
import type Konva from "konva";

export interface StudioTextTransformOptions {
  minFontSize: number;
  patchWidth?: boolean;
}

interface StudioKonvaTextInteractionProps {
  draggable: boolean;
  innerRef: (node: Konva.Node | null) => void;
  onSelect: () => void;
  onEdit: (id: string) => void;
  onPatch: (id: string, patch: Partial<El>) => void;
  dragBoundFunc: (pos: Konva.Vector2d) => Konva.Vector2d;
  onInteractionBegin: () => boolean;
  onInteractionEnd: () => void;
  onCommitTransform: (
    elId: string,
    fontSize: number,
    event: Konva.KonvaEventObject<Event>,
    options: StudioTextTransformOptions,
  ) => void;
}

export interface StudioKonvaTextNodeProps extends StudioKonvaTextInteractionProps {
  el: Extract<El, { type: "text" }>;
}

/** 상자와 비율을 걷어내고 제자리(0, 0)에 똑바로 놓은 글자. */
const WORDS_ONLY = {
  x: 0, y: 0, rotation: 0, opacity: undefined, skewX: undefined, skewY: undefined, stickyNoteFill: undefined,
  textBackgroundEnabled: undefined, textHorizontalRatio: undefined, textVerticalRatio: undefined,
} as const;
const nothing = () => undefined;

const hasTextShadow = ({ shadowColor, shadowOpacity = 0 }: Extract<El, { type: "text" }>): boolean => !!shadowColor && shadowOpacity > 0;

/**
 * 배경 상자나 가로·세로 비율이 있는 글자. 글자는 안쪽 묶음에 그려 비율을 주고, 고르고 옮기는 일은 바깥 묶음이 맡는다.
 * 줄바꿈은 Konva가 글꼴을 재서 하므로, 상자는 실제로 그려진 글자의 크기를 재서 맞춘다.
 */
function StudioKonvaBoxedTextNode({
  el, draggable, innerRef, onSelect, onEdit, onPatch, dragBoundFunc, onInteractionBegin, onInteractionEnd, onCommitTransform,
}: StudioKonvaTextNodeProps) {
  const style = readStudioTextBoxStyleFromElement(el);
  const { scaleX, scaleY } = computeTextScaleTransform(style);
  const words = useRef<Konva.Group>(null);
  const box = useRef<Konva.Rect>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const drawn = words.current?.getClientRect({ skipTransform: true, skipShadow: true, skipStroke: true });
      if (!drawn) return;
      const area = { x: drawn.x * scaleX, y: drawn.y * scaleY, width: drawn.width * scaleX, height: drawn.height * scaleY };
      const { x, y, width, height } = computeTextBoxBackgroundRect(area, style) ?? area;
      box.current?.setAttrs({ x, y, width, height });
    };
    fit();
    // 캔버스에서 고치는 동안에는 글자 노드만 바뀐다. 줄이 늘면 상자도 바로 따라간다.
    const typed = words.current?.find<Konva.Text>("Text") ?? [];
    for (const node of typed) node.on("textChange.box heightChange.box", fit);
    return () => { for (const node of typed) node.off(".box"); };
  });
  return (
    <KGroup
      studioElementId={el.id}
      key={el.id}
      ref={innerRef}
      x={el.x}
      y={el.y}
      width={el.width}
      rotation={el.rotation}
      opacity={el.opacity ?? 1}
      {...toKonvaSkewAttrs(el)}
      {...textNodeProps<Partial<El>>({ id: el.id, draggable, dragBoundFunc, onSelect, onEdit, onPatch, onInteractionBegin, onInteractionEnd })}
      onTransformEnd={(event: Konva.KonvaEventObject<Event>) => onCommitTransform(el.id, el.fontSize, event, { minFontSize: 10, patchWidth: true })}
    >
      {/* 상자를 끈 글자도 이 네모로 누른 것을 받는다. */}
      <KRect
        ref={box}
        fill={style.textBackgroundEnabled ? style.textBackgroundColor : "transparent"}
        opacity={style.textBackgroundEnabled ? style.textBackgroundAlpha : 1}
        cornerRadius={style.cardCornerPx ?? 0}
      />
      <KGroup ref={words} scaleX={scaleX} scaleY={scaleY} listening={false}>
        <StudioKonvaWordsNode
          el={{ ...el, ...WORDS_ONLY, id: "" }}
          draggable={false}
          innerRef={nothing}
          onSelect={nothing}
          onEdit={nothing}
          onPatch={nothing}
          dragBoundFunc={(position) => position}
          onInteractionBegin={() => false}
          onInteractionEnd={nothing}
          onCommitTransform={nothing}
        />
      </KGroup>
    </KGroup>
  );
}

export function StudioKonvaTextNode(props: StudioKonvaTextNodeProps) {
  return hasStudioTextBoxStyle(props.el) ? <StudioKonvaBoxedTextNode {...props} /> : <StudioKonvaWordsNode {...props} />;
}

export interface StudioKonvaStickerNodeProps extends StudioKonvaTextInteractionProps {
  el: Extract<El, { type: "sticker" }>;
}

function StudioKonvaWordsNode({
  el,
  draggable,
  innerRef,
  onSelect,
  onEdit,
  onPatch,
  dragBoundFunc,
  onInteractionBegin,
  onInteractionEnd,
  onCommitTransform,
}: StudioKonvaTextNodeProps) {
  const fontFamily = useStudioCanvasFontFamily(el.font ?? "Pretendard, sans-serif");
  const interactionProps = textNodeProps<Partial<El>>({
    id: el.id,
    draggable,
    dragBoundFunc,
    onSelect,
    onEdit,
    onPatch,
    onInteractionBegin,
    onInteractionEnd,
  });

  const hasShadow = hasTextShadow(el);
  const nodeRef = hasShadow ? (node: Konva.Shape | null) => { innerRef(node); turnStudioShadowWithView(node); } : innerRef;

  if (el.textPath && !isFlatTextPath(normalizeTextPath(el.textPath))) {
    // 경로는 요소 박스 폭이 아니라 **글자가 실제로 먹는 폭**을 담아야 한다 — Konva TextPath는
    // 경로 길이를 넘는 글자를 조용히 버린다(studio-text-path의 "경로 길이 = 글자 예산").
    const pathAdvance = textPathAdvanceWidth({
      text: el.text,
      fontSize: el.fontSize,
      fontFamily,
      fontStyle: el.fontStyle ?? "bold",
      letterSpacing: el.letterSpacing ?? 0,
    });
    return (
      <KTextPath
        studioElementId={el.id || undefined}
        key={el.id}
        ref={nodeRef}
        text={el.text}
        x={el.x}
        y={el.y - studioTextRaisedPx(el)}
        data={buildTextPathData(normalizeTextPath(el.textPath), el.width, el.fontSize, pathAdvance)}
        fontSize={el.fontSize}
        fill={el.fillType === "gradient" ? undefined : el.fill}
        {...(el.fillType === "gradient"
          ? konvaGradientProps(
              el.gradient ?? legacyTextGradientToSpec(el.gradientColorStart, el.gradientColorEnd, el.gradientDirection),
              // 곡선 텍스트 로컬 bbox 근사 — baseline(fontSize×1.4) 중심으로 위아래 글자 폭 커버.
              // 폭은 박스가 아니라 글자가 실제로 뻗는 길이 기준(경로가 박스보다 길어질 수 있다).
              { x: 0, y: 0, width: Math.max(1, el.width, pathAdvance), height: el.fontSize * 2.8 },
            )
          : {})}
        stroke={el.stroke}
        strokeWidth={el.strokeWidth ?? 0}
        fillAfterStrokeEnabled={el.paintOrder !== "fill"}
        lineJoin="round"
        rotation={el.rotation}
        opacity={el.opacity ?? 1}
        fontFamily={fontFamily}
        fontStyle={el.fontStyle ?? "bold"}
        align={el.align ?? "left"}
        letterSpacing={el.letterSpacing ?? 0}
        shadowColor={el.shadowColor}
        shadowBlur={el.shadowBlur}
        shadowOffsetX={el.shadowOffsetX}
        shadowOffsetY={el.shadowOffsetY}
        shadowOpacity={el.shadowOpacity}
        shadowEnabled={hasShadow}
        {...toKonvaSkewAttrs(el)}
        {...interactionProps}
        onTransformEnd={(event) => onCommitTransform(el.id, el.fontSize, event, { minFontSize: 10 })}
      />
    );
  }

  if (el.vertical) {
    // Vertical base and ruby share one transform group so selection/edit/resize semantics stay atomic.
    return (
      <StudioKonvaVerticalTextNode
        el={el}
        innerRef={innerRef}
        interactionProps={interactionProps}
        onCommitTransform={onCommitTransform}
      />
    );
  }

  const gradient = el.fillType === "gradient"
    ? el.gradient ?? legacyTextGradientToSpec(el.gradientColorStart, el.gradientColorEnd, el.gradientDirection)
    : null;
  const fontStyle = el.fontStyle ?? "bold";
  const letterSpacing = el.letterSpacing ?? 0;
  const lineHeight = el.lineHeight ?? 1;
  const finish = {
    stroke: el.stroke,
    strokeWidth: el.strokeWidth ?? 0,
    fillAfterStrokeEnabled: el.paintOrder !== "fill",
    lineJoin: "round" as const,
    shadowColor: el.shadowColor,
    shadowBlur: el.shadowBlur,
    shadowOffsetX: el.shadowOffsetX,
    shadowOffsetY: el.shadowOffsetY,
    shadowOpacity: el.shadowOpacity,
    shadowEnabled: hasShadow,
  };
  const rubySpans = readDialogueRubySpans(el.rubySpans);
  const shapeOutline = rubySpans ? undefined : readShapeFlowOutline(el);
  const shapeLayout = shapeOutline
    ? layoutTextInShape(el.text, shapeOutline, el.fontSize, letterSpacing, lineHeight, {
        fontFamily, fontStyle: el.fontStyle,
      })
    : null;
  if (shapeLayout) {
    return (
      <KGroup
        studioElementId={el.id || undefined}
        key={el.id}
        ref={innerRef}
        rotation={el.rotation}
        opacity={el.opacity ?? 1}
        {...toKonvaSkewAttrs(el)}
        {...interactionProps}
        draggable={draggable}
        x={shapeLayout.originX + (el.flowShiftX ?? 0)}
        y={shapeLayout.originY - studioTextRaisedPx(el) + (el.flowShiftY ?? 0)}
        onDragEnd={(event) => {
          onPatch(el.id, {
            flowShiftX: event.target.x() - shapeLayout.originX,
            flowShiftY: event.target.y() - (shapeLayout.originY - studioTextRaisedPx(el)),
          });
          onInteractionEnd();
        }}
      >
        {shapeLayout.lines.map((line, index) => {
          const x = line.x - shapeLayout.originX;
          const y = line.y - shapeLayout.originY;
          return (
            <KText
              key={`${line.y}-${index}`}
              ref={hasShadow ? turnStudioShadowWithView : undefined}
              text={line.text}
              x={x}
              y={y}
              width={Math.max(1, line.width)}
              wrap="none"
              fontSize={el.fontSize}
              fill={gradient ? undefined : el.fill}
              {...konvaGradientProps(gradient, { x: -x, y: -y, width: shapeLayout.width, height: shapeLayout.height })}
              {...finish}
              fontFamily={fontFamily}
              fontStyle={fontStyle}
              letterSpacing={letterSpacing}
            />
          );
        })}
      </KGroup>
    );
  }
  const shapeFlow = resolveStudioTextShapeFlow(el, !!rubySpans, studioTextWidth(el, fontFamily, BUBBLE_TEXT_MEASURER));
  if (!shapeFlow.inShape && studioTextNeedsLines(el)) {
    const layout = studioTextLines(el, fontFamily, BUBBLE_TEXT_MEASURER);
    return (
      <KGroup
        studioElementId={el.id || undefined}
        key={el.id}
        ref={innerRef}
        x={el.x}
        y={el.y - studioTextRaisedPx(el)}
        width={el.width}
        rotation={el.rotation}
        opacity={el.opacity ?? 1}
        {...toKonvaSkewAttrs(el)}
        {...interactionProps}
        onTransformEnd={(event: Konva.KonvaEventObject<Event>) =>
          onCommitTransform(el.id, el.fontSize, event, { minFontSize: 10, patchWidth: true })
        }
      >
        <StudioKonvaLineLetters
          layout={layout}
          fontFamily={fontFamily}
          letterSpacing={letterSpacing}
          fill={el.fill}
          gradient={gradient && { spec: gradient, width: Math.max(1, el.width), height: Math.max(el.fontSize * 1.3, layout.height) }}
          finish={finish}
        />
      </KGroup>
    );
  }
  const text = shapeFlow.inShape ? shapeFlow.text : el.text;

  return (
    <KText
      studioElementId={el.id || undefined}
      key={el.id}
      ref={nodeRef}
      text={text}
      x={el.x}
      y={el.y - studioTextRaisedPx(el)}
      width={el.width}
      fontSize={el.fontSize}
      fill={gradient ? undefined : el.fill}
      {...konvaGradientProps(gradient, estimateTextGradientBBox({ width: el.width, text, fontSize: el.fontSize, lineHeight }))}
      {...finish}
      rotation={el.rotation}
      opacity={el.opacity ?? 1}
      fontFamily={fontFamily}
      fontStyle={fontStyle}
      align={shapeFlow.align}
      letterSpacing={letterSpacing}
      lineHeight={lineHeight}
      {...toKonvaSkewAttrs(el)}
      {...interactionProps}
      onTransformEnd={(event) => onCommitTransform(el.id, el.fontSize, event, { minFontSize: 10, patchWidth: true })}
    />
  );
}

/**
 * 세로쓰기(縦組み) 텍스트 노드 — studio-vertical-text.ts 코어가 계산한 열/런 배치를 Konva 노드로
 * 옮긴다. 한 줄짜리 KText로는 표현할 수 없는 것들(라틴/숫자 런의 90° 회전, 、。의 우상단 이동,
 * 열 단위 줄바꿈)이 있어 Group + 런별 노드로 그린다. 연속 직립 글자는 코어가 하나의 런으로 합쳐
 * 주므로 보통 열마다 노드 1개면 끝난다.
 *
 * 상자 대응(CSS 논리 속성 규약): 세로쓰기에서 줄바꿈을 결정하는 축은 **열 길이(세로)** 이므로
 * `el.width`(요소가 가진 유일한 상자 치수 = inline size)를 열 길이 예산으로 읽는다. CSS의
 * `writing-mode: vertical-rl`에서 inline-size가 물리적 높이에 대응하는 것과 같은 매핑이다.
 * 블록의 좌상단을 (el.x, el.y)에 두는 것은 다른 모든 요소와 동일하며, 레거시
 * `formatVerticalText` 근사가 만들던 배치(마지막 열이 x=0에서 시작)와도 같은 방향이다.
 */
function StudioKonvaVerticalTextNode({
  el,
  innerRef,
  interactionProps,
  onCommitTransform,
}: {
  el: Extract<El, { type: "text" }>;
  innerRef: (node: Konva.Node | null) => void;
  interactionProps: Record<string, unknown>;
  onCommitTransform: StudioKonvaTextInteractionProps["onCommitTransform"];
}) {
  const fontFamily = useStudioCanvasFontFamily(el.font ?? "Pretendard, sans-serif");
  const fontStyle = el.fontStyle ?? "bold";
  const lineHeight = el.lineHeight ?? 1.4;
  const letterSpacing = el.letterSpacing ?? 0;
  const layout = verticalTextLayout({
    text: el.text,
    fontSize: el.fontSize,
    // 세로쓰기 기본 행간은 1.4 — 가로쓰기 기본값 1은 열이 서로 맞닿아 읽을 수 없다(말풍선의
    // 세로쓰기 기본값 `el.vertical ? 1.4 : …`와 같은 값을 쓴다).
    lineHeight,
    letterSpacing,
    fontFamily,
    fontStyle,
    maxColumnLength: el.width,
    blockAlign: verticalBlockAlign(el.align),
  });
  const rubySpans = readDialogueRubySpans(el.rubySpans);
  const verticalRuby = planDialogueVerticalRubyOverlayPlacements(
    el.text,
    rubySpans,
    layout,
    { fontSize: el.fontSize, lineHeight, letterSpacing },
  );
  const gradientSpec =
    el.fillType === "gradient"
      ? (el.gradient ?? legacyTextGradientToSpec(el.gradientColorStart, el.gradientColorEnd, el.gradientDirection))
      : null;

  return (
    <KGroup
      studioElementId={el.id || undefined}
      key={el.id}
      ref={innerRef}
      x={el.x}
      y={el.y - studioTextRaisedPx(el)}
      // Group의 width/height는 렌더에 쓰이지 않지만 StudioPage commitTextTransformEnd가
      // node.width()로 새 el.width를 계산하므로 가로쓰기와 같은 의미(inline size)를 유지한다.
      width={el.width}
      height={layout.height}
      rotation={el.rotation}
      opacity={el.opacity ?? 1}
      {...toKonvaSkewAttrs(el)}
      {...interactionProps}
      onTransformEnd={(event: Konva.KonvaEventObject<Event>) =>
        onCommitTransform(el.id, el.fontSize, event, { minFontSize: 10, patchWidth: true })
      }
    >
      {layout.columns.flatMap((column) =>
        column.items.map((item, itemIndex) => {
          const { boxWidth, lineHeight: itemLineHeight, scaleX } = verticalTextItemGeometry(
            item,
            el.fontSize,
          );
          return (
            <KText
              key={`${column.index}-${itemIndex}`}
              ref={hasTextShadow(el) ? turnStudioShadowWithView : undefined}
              text={item.text}
              x={item.x}
              y={item.y}
              rotation={item.rotation}
              scaleX={scaleX}
              {...(item.rotation === 0
                ? // 열 폭(1em) 상자에 글자를 가운데로. wrap="none" — 이 상자는 이미 열 코어가
                  // 정한 조판 결과라 Konva가 다시 줄바꿈하면 안 된다(폭이 1em보다 넓은 이모지 등).
                  { width: boxWidth, align: "center" as const, wrap: "none" as const }
                : {})}
              fontSize={el.fontSize}
              fontFamily={fontFamily}
              fontStyle={fontStyle}
              lineHeight={itemLineHeight}
              letterSpacing={item.rotation === 90 ? letterSpacing : 0}
              fill={gradientSpec ? undefined : el.fill}
              {...(gradientSpec
                ? konvaGradientProps(gradientSpec, {
                    // 그라데이션은 블록 전체 기준 — 자식 로컬 좌표로 원점을 옮겨 이어붙인다.
                    x: -item.x,
                    y: -item.y,
                    width: Math.max(1, layout.width),
                    height: Math.max(1, layout.height),
                  })
                : {})}
              stroke={el.stroke}
              strokeWidth={el.strokeWidth ?? 0}
              fillAfterStrokeEnabled={el.paintOrder !== "fill"}
              lineJoin="round"
              shadowColor={el.shadowColor}
              shadowBlur={el.shadowBlur}
              shadowOffsetX={el.shadowOffsetX}
              shadowOffsetY={el.shadowOffsetY}
              shadowOpacity={el.shadowOpacity}
              shadowEnabled={hasTextShadow(el)}
            />
          );
        }),
      )}
      {verticalRuby.placements.map((placement) => (
        <KText
          key={`vertical-ruby-${placement.spanIndex}-${placement.fragmentIndex}`}
          name="studio-vertical-ruby"
          text={[...placement.ruby].join("\n")}
          x={placement.x}
          y={placement.y}
          width={placement.width}
          height={placement.height}
          align="center"
          wrap="none"
          rotation={0}
          fontSize={placement.rubyFontSize}
          fontFamily={fontFamily}
          fontStyle={fontStyle}
          lineHeight={placement.rubyGlyphAdvance / placement.rubyFontSize}
          fill={el.fill}
          listening={false}
        />
      ))}
    </KGroup>
  );
}

export function StudioKonvaStickerNode({
  el,
  draggable,
  innerRef,
  onSelect,
  onEdit,
  onPatch,
  dragBoundFunc,
  onInteractionBegin,
  onInteractionEnd,
  onCommitTransform,
}: StudioKonvaStickerNodeProps) {
  return (
    <KText
      studioElementId={el.id}
      key={el.id}
      ref={innerRef}
      text={el.text}
      x={el.x}
      y={el.y - studioTextRaisedPx(el)}
      fontSize={el.fontSize}
      rotation={el.rotation}
      opacity={el.opacity ?? 1}
      {...toKonvaSkewAttrs(el)}
      {...textNodeProps<Partial<El>>({
        id: el.id,
        draggable,
        dragBoundFunc,
        onSelect,
        onEdit,
        onPatch,
        onInteractionBegin,
        onInteractionEnd,
      })}
      onTransformEnd={(event) => onCommitTransform(el.id, el.fontSize, event, { minFontSize: 16 })}
    />
  );
}
