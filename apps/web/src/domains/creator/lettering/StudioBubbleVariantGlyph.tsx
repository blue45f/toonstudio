import { BUBBLE_VARIANTS, type BubbleVariant } from "../studio-assets";
import { studioBubbleBody, studioBubblePartBox, type StudioBubblePart } from "./studio-bubble-body";
import { bubbleInsertOutline } from "./studio-bubble-insert-outline";
import { studioBubbleSpawnSize } from "./studio-bubble-spawn-size";

import "./studio-bubble-variant-glyph.css";

interface StudioBubbleVariantGlyphProps {
  readonly variant: BubbleVariant;
  readonly className?: string;
  readonly sample?: readonly string[];
}

function makePreview(variant: BubbleVariant) {
  const { width, height } = studioBubbleSpawnSize(variant);
  const parts = studioBubbleBody({
    id: variant, variant, width, height, fill: "currentColor",
    customShapePoints: bubbleInsertOutline(variant, width, height),
  }, "classic");
  const boxes = parts.map(studioBubblePartBox);
  const left = Math.min(...boxes.map(box => box.x)) - 11;
  const top = Math.min(...boxes.map(box => box.y)) - 11;
  const right = Math.max(...boxes.map(box => box.x + box.width)) + 11;
  const bottom = Math.max(...boxes.map(box => box.y + box.height)) + 11;
  return { width, height, parts, viewBox: `${left} ${top} ${right - left} ${bottom - top}` };
}

// 열여섯 가지 원고 윤곽을 한 번만 구한다. 검색하거나 대사를 입력해도 곡선을 다시 펼치지 않는다.
const previews = new Map(BUBBLE_VARIANTS.map(({ id }) => [id, makePreview(id)] as const));

function BubblePart({ part }: { readonly part: StudioBubblePart }) {
  const paint = {
    fill: part.fill === "transparent" ? "none" : "var(--bubble-paper, currentColor)",
    fillOpacity: 0.2,
    stroke: "var(--bubble-line, currentColor)",
    strokeWidth: part.fill === "transparent" ? 1 : 1.9,
    strokeDasharray: part.dash ? "3 3" : undefined,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    vectorEffect: "non-scaling-stroke",
  } as const;
  switch (part.shape) {
    case "path": return <path d={part.data} {...paint} />;
    case "rect": return <rect x={part.x} y={part.y} width={part.width} height={part.height} rx={part.radius} {...paint} />;
    case "ellipse": return <ellipse cx={part.x} cy={part.y} rx={part.radiusX} ry={part.radiusY} {...paint} />;
    case "polygon": return <polygon points={part.points.join(" ")} {...paint} />;
  }
}

/** 모양과 점선은 원고에서 가져오고 색은 메뉴의 도구 분류에 맞춘다. */
export function StudioBubbleVariantGlyph({ variant, className, sample }: StudioBubbleVariantGlyphProps) {
  const { viewBox, width, height, parts } = previews.get(variant) ?? previews.get("speech")!;
  const center = height * (variant === "heart" ? 0.43 : 0.5);
  return (
    <svg className={className} viewBox={viewBox} data-bubble-glyph={variant} role="presentation" aria-hidden="true" focusable="false">
      {parts.map((part, index) => <BubblePart key={index} part={part} />)}
      {sample?.length ? (
        <text x={width / 2} y={center} dy="0.34em" textAnchor="middle" fill="var(--color-fg)" fontWeight="700"
          fontSize={Math.min(width * 0.18, height * 0.32, width * 0.52 / sample.length)}>{sample.join("")}</text>
      ) : (
        <g fill="var(--bubble-paper, currentColor)" transform={`translate(${width / 2} ${center})`}>
          {variant === "box" || variant === "system" || variant === "comic-narrative" || variant === "digital-code"
            ? <path stroke="var(--bubble-paper, currentColor)" strokeWidth="11" strokeLinecap="round" d="M-54 -13H54M-54 13H17" />
            : <><circle cx="-32" r="10" /><circle r="10" /><circle cx="32" r="10" /></>}
        </g>
      )}
    </svg>
  );
}
