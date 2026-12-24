import {
  Circle as KCircle,
  Ellipse,
  Group,
  Line,
  Path,
  Rect,
  Text as KText,
} from "react-konva/lib/ReactKonvaCore";

import { studioBubbleBody, type StudioBubblePart } from "../lettering/studio-bubble-body";
import {
  computeBubbleShapeGeometry,
  hasCustomBubbleShape,
  normalizeCustomShapePoints,
} from "../lettering/studio-bubble-custom-shape";
import { measureBubbleTextBlock, resolveBubbleFontFamily } from "../lettering/studio-bubble-text-fit";
import {
  BUBBLE_TEXT_MEASURER,
  verticalTextItemGeometry,
  verticalTextLayout,
} from "../lettering/studio-bubble-text-runtime";
import {
  planDialogueVerticalRubyOverlayPlacements,
  readDialogueRubySpans,
} from "../lettering/studio-dialogue-ruby-layout";
import { layoutStudioBubbleWords, resolveStudioBubbleWords } from "../lettering/studio-bubble-words";
import { StudioKonvaLineLetters } from "../lettering/StudioKonvaLineLetters";
import { studioDoublePressProps } from "../canvas/studio-double-press";
import { turnStudioShadowWithView } from "../render/studio-view-shadow";
import { computeTextScaleTransform, readStudioTextBoxStyleFromElement } from "../lettering/studio-text-box-style";
import { konvaGradientProps } from "./gradient-engine";
import { withStudioNodeInteractionGuards } from "./node-props";
import { useStudioCanvasFontFamily } from "./studio-font-epoch";

import type { El } from "../studio-element-model";
import type Konva from "konva";

export interface StudioKonvaBubbleNodeProps {
  el: Extract<El, { type: "bubble" }>;
  theme: "classic" | "soft" | "vivid";
  customShapeDraftPoints?: number[];
  selected: boolean;
  exporting: boolean;
  effectiveScale: number;
  draggable: boolean;
  innerRef: (node: Konva.Node | null) => void;
  dragBoundFunc: (pos: Konva.Vector2d) => Konva.Vector2d;
  onSelect: () => void;
  onEdit: () => void;
  onChange: (patch: Partial<El>) => void;
  onInteractionBegin?: () => boolean;
  onInteractionEnd?: () => void;
}

function StudioKonvaBubblePart({ part, width, height }: { readonly part: StudioBubblePart; readonly width: number; readonly height: number }) {
  const paint = {
    fill: part.fill,
    ...konvaGradientProps(part.gradient, { x: 0, y: 0, width, height }),
    stroke: part.stroke,
    strokeWidth: part.strokeWidth,
    ...(part.dash ? { dash: [...part.dash] } : {}),
    ...(part.opacity === undefined ? {} : { opacity: part.opacity }),
    ...(part.shadow ? {
      ref: turnStudioShadowWithView,
      shadowColor: part.shadow.color, shadowBlur: part.shadow.blur, shadowOpacity: part.shadow.opacity,
      shadowOffsetX: part.shadow.offsetX, shadowOffsetY: part.shadow.offsetY,
    } : {}),
  };
  if (part.shape === "rect") return <Rect {...paint} x={part.x} y={part.y} width={part.width} height={part.height} cornerRadius={part.radius} />;
  if (part.shape === "ellipse") return <Ellipse {...paint} x={part.x} y={part.y} radiusX={part.radiusX} radiusY={part.radiusY} />;
  return part.shape === "path"
    ? <Path {...paint} data={part.data} lineJoin="round" lineCap="round" />
    : <Line {...paint} points={part.points} closed lineJoin="round" lineCap="round" />;
}

export function StudioKonvaBubbleNode({
  el,
  theme,
  customShapeDraftPoints,
  selected,
  exporting,
  effectiveScale,
  draggable,
  innerRef,
  dragBoundFunc,
  onSelect,
  onEdit,
  onChange,
  onInteractionBegin,
  onInteractionEnd,
}: StudioKonvaBubbleNodeProps) {
  const tXRatio = el.tailXRatio ?? 0.35;
  const tHeight = el.tailHeight ?? 30;
  const tailDir = el.tail ?? "left";
  const tailDirection = el.tailDirection ?? "bottom";
  const showTail = tailDir !== "none";

  // 실제 렌더와 커스텀 외곽선 전환이 같은 기하 소스를 사용해야 전환 순간 모양이 튀지 않는다.
  const bTailLen = computeBubbleShapeGeometry({
    width: el.width,
    height: el.height,
    theme,
    tail: tailDir,
    tailDirection,
    tailXRatio: tXRatio,
    tailHeight: tHeight,
  }).tailSpec?.length ?? 0;
  // 드래그 중이면 미확정 draft를(커밋 전 실시간 미리보기), 아니면 저장된 값을 정규화해 쓴다 —
  // StudioDrawNode의 nodeEditDraft 병합과 동일한 관례. 저장 문서에서 불러온 값은 짝수 길이·유한수가
  // 아니면 쓰지 않는다(커스텀 모양 미적용 취급).
  const liveCustomShapePoints = customShapeDraftPoints ?? normalizeCustomShapePoints(el.customShapePoints);
  const showCustomShape = hasCustomBubbleShape(liveCustomShapePoints);
  const body = studioBubbleBody({ ...el, customShapePoints: liveCustomShapePoints }, theme);
  // 글자 크기·행간·자간·여백은 커밋 측정·높이 맞춤·벡터 내보내기와 같은 곳에서 정한다.
  // 경로마다 기본값이 달랐을 때 대사가 잘려 나갔다.
  const typeset = resolveStudioBubbleWords(el, theme, BUBBLE_TEXT_MEASURER, useStudioCanvasFontFamily(resolveBubbleFontFamily(el.font)));
  const { fontFamily: bubbleFontFamily, fontStyle: bubbleFontStyle, lineHeight: bubbleLineHeight, letterSpacing: bubbleLetterSpacingPx, fontSize: bFs } = typeset;
  const { left: bHPad, top: bVPadTop, textWidth: textBoxWidth, textHeight: textBoxHeight, align: bubbleAlign } = typeset;
  // 대사의 가로·세로 비율. 줄은 비율로 나눈 상자에서 나누고, 다 놓은 글자를 비율만큼 늘이거나 줄인다.
  const wordScale = computeTextScaleTransform(readStudioTextBoxStyleFromElement(el));

  let lx = el.width * tXRatio;
  let ly = el.height + bTailLen;

  if (tailDirection === "bottom") {
    const ratio = tailDir === "right" ? 1 - tXRatio : tXRatio;
    lx = el.width * ratio;
    ly = el.height + bTailLen;
  } else if (tailDirection === "top") {
    const ratio = tailDir === "right" ? 1 - tXRatio : tXRatio;
    lx = el.width * ratio;
    ly = -bTailLen;
  } else if (tailDirection === "left") {
    lx = -bTailLen;
    ly = el.height * tXRatio;
  } else if (tailDirection === "right") {
    lx = el.width + bTailLen;
    ly = el.height * tXRatio;
  }

  const tailHandle = selected && showTail && !exporting && !showCustomShape && (
    <KCircle
      x={lx}
      y={ly}
      radius={6 / effectiveScale}
      fill="#ffcc00"
      stroke="#1f1a16"
      strokeWidth={1.5 / effectiveScale}
      draggable
      onDragStart={(e) => {
        e.cancelBubble = true;
        if (onInteractionBegin && !onInteractionBegin()) {
          e.target.stopDrag();
        }
      }}
      onDragMove={(e) => {
        e.cancelBubble = true;
        const node = e.target;
        const dx = node.x();
        const dy = node.y();

        const dTop = Math.abs(dy);
        const dBot = Math.abs(dy - el.height);
        const dLeft = Math.abs(dx);
        const dRight = Math.abs(dx - el.width);
        const minDist = Math.min(dTop, dBot, dLeft, dRight);

        let newDir: "bottom" | "top" | "left" | "right" = "bottom";
        let ratio = tXRatio;
        let len = tHeight;

        if (minDist === dBot) {
          newDir = "bottom";
          const rawRatio = dx / el.width;
          ratio = Math.max(0.15, Math.min(0.85, rawRatio));
          len = Math.max(8, Math.min(150, dy - el.height));
        } else if (minDist === dTop) {
          newDir = "top";
          const rawRatio = dx / el.width;
          ratio = Math.max(0.15, Math.min(0.85, rawRatio));
          len = Math.max(8, Math.min(150, -dy));
        } else if (minDist === dLeft) {
          newDir = "left";
          const rawRatio = dy / el.height;
          ratio = Math.max(0.15, Math.min(0.85, rawRatio));
          len = Math.max(8, Math.min(150, -dx));
        } else if (minDist === dRight) {
          newDir = "right";
          const rawRatio = dy / el.height;
          ratio = Math.max(0.15, Math.min(0.85, rawRatio));
          len = Math.max(8, Math.min(150, dx - el.width));
        }

        if (tailDir === "right" && (newDir === "bottom" || newDir === "top")) {
          ratio = 1 - ratio;
        }

        onChange({
          tailDirection: newDir,
          tailXRatio: Math.round(ratio * 100) / 100,
          tailHeight: Math.round(len),
          ...(el.tailAnchorId !== undefined ? { tailAnchorId: undefined } : {}),
          ...(el.tailAnchorPoint !== undefined ? { tailAnchorPoint: undefined } : {}),
        });
      }}
      onDragEnd={(e) => {
        e.cancelBubble = true;
        try {
          e.target.x(lx);
          e.target.y(ly);
          e.target.getLayer()?.batchDraw();
        } finally {
          onInteractionEnd?.();
        }
      }}
    />
  );

  const bubbleInteractionProps = withStudioNodeInteractionGuards(
    {
      onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => {
        onChange({ x: e.target.x(), y: e.target.y() });
      },
      onTransformEnd: (e: Konva.KonvaEventObject<Event>) => {
        const node: Konva.Node = e.target;
        // 직접 만든 윤곽은 상자와 같은 비율로 바뀐다. 상자의 한 변만 한도에 걸리면 그림이 늘어나므로 손잡이의 한도만 따른다.
        // 그 밖에 이미 더 작은 말풍선은 돌리기만 해도 커지지 않게 지금 크기를 아래 한도로 쓴다.
        const [minWidth, minHeight] = showCustomShape ? [1, 1] : [60, 50];
        const w = Math.max(Math.min(minWidth, el.width), el.width * node.scaleX());
        const h = Math.max(Math.min(minHeight, el.height), el.height * node.scaleY());
        node.scaleX(1);
        node.scaleY(1);
        onChange({
          x: node.x(),
          y: node.y(),
          width: w,
          height: h,
          rotation: node.rotation(),
        });
      },
    },
    { onInteractionBegin, onInteractionEnd }
  );

  // 세로쓰기는 studio-vertical-text 코어로 조판한다. 레거시 formatVerticalText 는 "가로 문자열을
  // 전치해 가로 렌더러에 먹이는" 근사라, 상자 높이를 넘는 열이 Konva 의 무음 절단에 그대로
  // 걸렸다(측정: "안녕하세요" 5자 중 3자만 렌더 / 103자 대사는 103줄 필요 · 6줄 표시).
  const verticalLayout = el.vertical
    ? verticalTextLayout({
        text: el.text,
        fontSize: bFs,
        lineHeight: bubbleLineHeight,
        letterSpacing: bubbleLetterSpacingPx,
        fontFamily: bubbleFontFamily,
        fontStyle: bubbleFontStyle,
        maxColumnLength: textBoxHeight,
        blockAlign: typeset.blockAlign,
      })
    : null;
  // 루비와 구간 서식은 글자를 나눠 그린다. 줄이 넘쳐도 버리지 않으므로 아래의 절단 방어는 필요 없다.
  const marked = typeset.marked ? layoutStudioBubbleWords(el.text, typeset, BUBBLE_TEXT_MEASURER) : null;
  // 가로쓰기 무음 절단 방어: Konva.Text 는 height 가 고정이면 넘치는 줄을 경고 없이 버린다.
  // 실제로 필요한 블록 높이를 재서 그보다 작지 않은 페인트 상자를 주고, 그만큼 y 를 위로
  // 되돌려 시각 중심(verticalAlign:"middle")을 상자 중심에 그대로 유지한다 — 텍스트가 들어가는
  // 보통의 경우 결과 픽셀은 예전과 완전히 동일하고, 넘칠 때만 잘리는 대신 밖으로 흘러넘친다.
  // autoShrinkText("크기 고정")는 사용자가 상자를 못 넘게 하겠다고 명시한 모드라 제외한다
  // (그 모드는 인스펙터가 overflow 경고를 따로 띄운다).
  // 줄 수는 아무리 좁아도 "글자 수 + 1"을 넘을 수 없다(빈 문단 포함). 그 상한으로도 상자 안이면
  // 절단이 원리적으로 불가능하므로 측정 자체를 건너뛴다 — 짧은 대사(대부분의 말풍선)는 렌더마다
  // 캔버스 measureText 를 한 번도 부르지 않는다.
  const cannotOverflow =
    ([...el.text].length + 1) * bFs * bubbleLineHeight <= textBoxHeight;
  const horizontalBlockHeight =
    verticalLayout || marked || el.autoShrinkText || cannotOverflow
      ? 0
      : measureBubbleTextBlock(
          {
            text: el.text,
            boxWidth: typeset.boxWidth,
            fontSize: bFs,
            fontFamily: bubbleFontFamily,
            fontStyle: bubbleFontStyle,
            lineHeight: bubbleLineHeight,
            letterSpacing: bubbleLetterSpacingPx,
          },
          BUBBLE_TEXT_MEASURER,
        ).blockHeight;
  const textPaintHeight = Math.max(textBoxHeight, Math.ceil(horizontalBlockHeight));
  const textPaintY = bVPadTop - (textPaintHeight - textBoxHeight) / 2;
  const verticalRuby = verticalLayout
    ? planDialogueVerticalRubyOverlayPlacements(el.text, readDialogueRubySpans(el.rubySpans), verticalLayout, {
        fontSize: bFs,
        lineHeight: bubbleLineHeight,
        letterSpacing: bubbleLetterSpacingPx,
      })
    : null;
  const words = (
    <>
      {verticalLayout ? (
        <Group
          x={bHPad + Math.max(0, (textBoxWidth - verticalLayout.width) / 2)}
          y={bVPadTop + Math.max(0, (textBoxHeight - verticalLayout.height) / 2)}
        >
          {verticalLayout.columns.flatMap((column) =>
            column.items.map((item, itemIndex) => {
              const { boxWidth, lineHeight: itemLineHeight, scaleX } = verticalTextItemGeometry(
                item,
                bFs,
              );
              return (
                <KText
                  key={`bubble-vcol-${column.index}-${itemIndex}`}
                  text={item.text}
                  x={item.x}
                  y={item.y}
                  rotation={item.rotation}
                  scaleX={scaleX}
                  {...(item.rotation === 0
                    ? { width: boxWidth, align: "center" as const, wrap: "none" as const }
                    : {})}
                  fontSize={bFs}
                  fontFamily={bubbleFontFamily}
                  fontStyle={bubbleFontStyle}
                  fill={el.textFill}
                  lineHeight={itemLineHeight}
                  letterSpacing={item.rotation === 90 ? bubbleLetterSpacingPx : 0}
                />
              );
            }),
          )}
          {verticalRuby?.placements.map((placement) => (
            <KText
              key={`bubble-vertical-ruby-${placement.spanIndex}-${placement.fragmentIndex}`}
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
              fontFamily={bubbleFontFamily}
              fontStyle={bubbleFontStyle}
              fill={el.textFill}
              lineHeight={placement.rubyGlyphAdvance / placement.rubyFontSize}
              listening={false}
            />
          ))}
        </Group>
      ) : marked ? (
        <Group x={bHPad} y={bVPadTop + marked.lift}>
          <StudioKonvaLineLetters layout={marked.layout} fontFamily={bubbleFontFamily} letterSpacing={bubbleLetterSpacingPx} fill={el.textFill} />
        </Group>
      ) : (
        <KText
          text={el.text}
          width={textBoxWidth}
          height={textPaintHeight}
          x={bHPad}
          y={textPaintY}
          fontSize={bFs}
          fontFamily={bubbleFontFamily}
          fontStyle={bubbleFontStyle}
          fill={el.textFill}
          align={bubbleAlign}
          verticalAlign="middle"
          lineHeight={bubbleLineHeight}
          letterSpacing={bubbleLetterSpacingPx}
        />
      )}
    </>
  );

  return (
    <Group
      studioElementId={el.id}
      key={el.id}
      ref={innerRef}
      x={el.x}
      y={el.y}
      rotation={el.rotation}
      opacity={el.opacity ?? 1}
      // 따로 묶지 않으면 도형마다 옅어져 몸 아래의 그림자와 글자 뒤의 몸이 비친다. 다 그린 뒤 한 번만 옅게 한다.
      isolated={(el.opacity ?? 1) < 1}
      draggable={draggable}
      dragBoundFunc={dragBoundFunc}
      onMouseDown={onSelect}
      {...studioDoublePressProps(el.id, onSelect, onEdit)}
      {...bubbleInteractionProps}
    >
      {body.map((part, index) => (
        <StudioKonvaBubblePart key={`${part.shape}-${index}`} part={part} width={el.width} height={el.height} />
      ))}
      {wordScale.scaleX === 1 && wordScale.scaleY === 1 ? words : (
        <Group
          x={bHPad * (1 - wordScale.scaleX)}
          y={bVPadTop * (1 - wordScale.scaleY)}
          scaleX={wordScale.scaleX}
          scaleY={wordScale.scaleY}
        >
          {words}
        </Group>
      )}
      {tailHandle}
    </Group>
  );
}
