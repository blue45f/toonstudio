import { CANVAS_W } from "../studio-assets";
import { scaleStudioLooseElement } from "../studio-page-meta";
import { uid } from "../workspace/studio-id";
import { studioTemplateHeightForWidth } from "./template-gutter-layout";

// Under `verbatimModuleSyntax` an inline-type specifier list still emits a side-effect import,
// which re-anchors the whole comipo assembly/template graph into the eager Studio chunk. A
// type-only import statement is erased instead, so these two must stay in the `import type` form.
import type { ComipoAssemblySeed } from "../workspace/quick-comic-assembly";
import type { El } from "../studio-element-model";

export function comipoSeedsToEls(seeds: ComipoAssemblySeed[]): El[] {
  return seeds.map((seed) => {
    const id = uid();
    if (seed.type === "frame") {
      return {
        id,
        type: "frame" as const,
        x: seed.x,
        y: seed.y,
        width: seed.width,
        height: seed.height,
        stroke: "stroke" in seed ? seed.stroke : undefined,
        strokeWidth: "strokeWidth" in seed ? seed.strokeWidth : undefined,
        bgColor: "bgColor" in seed ? seed.bgColor : undefined,
      };
    }
    if (seed.type === "bubble") {
      return {
        id,
        type: "bubble" as const,
        variant: seed.variant,
        text: seed.text,
        x: seed.x,
        y: seed.y,
        width: seed.width,
        height: seed.height,
        fill: seed.fill,
        textFill: seed.textFill,
        rotation: seed.rotation,
        tail: "tail" in seed ? seed.tail : undefined,
        tailDirection: "tailDirection" in seed ? seed.tailDirection : undefined,
        align: "align" in seed ? seed.align : undefined,
      };
    }
    if (seed.type === "text") {
      return {
        id,
        type: "text" as const,
        text: seed.text,
        x: seed.x,
        y: seed.y,
        width: seed.width,
        fontSize: seed.fontSize,
        fill: seed.fill,
        rotation: seed.rotation,
        font: seed.font,
        stroke: seed.stroke,
        strokeWidth: seed.strokeWidth,
        align: seed.align,
        fontStyle: seed.fontStyle,
      };
    }
    if (seed.type === "focusLines") {
      return {
        id,
        type: "focusLines" as const,
        x: seed.x,
        y: seed.y,
        width: seed.width,
        height: seed.height,
        lineCount: seed.lineCount,
        innerRadius: seed.innerRadius,
        outerRadius: seed.outerRadius,
        stroke: seed.stroke,
        strokeWidth: seed.strokeWidth,
        noise: seed.noise,
        rotation: seed.rotation,
      };
    }
    return {
      id,
      type: "speedLines" as const,
      x: seed.x,
      y: seed.y,
      width: seed.width,
      height: seed.height,
      lineCount: seed.lineCount,
      direction: seed.direction,
      stroke: seed.stroke,
      strokeWidth: seed.strokeWidth,
      rotation: seed.rotation,
    };
  });
}

/** 말풍선이 값을 적지 않으면 이 크기로 그려진다. 함께 키우려면 숫자로 적어야 한다. */
const BUBBLE_FONT_SIZE = 24;
const BUBBLE_TAIL_HEIGHT = 30;

/** 빠른 웹툰은 기본 너비로 짜인다. 페이지 너비가 다르면 컷과 글자, 꼬리, 효과선을 같은 비율로 옮긴다. */
export function comipoSeedsToPage(
  seeds: ComipoAssemblySeed[],
  canvasH: number,
  canvasWidth: number,
): { readonly elements: El[]; readonly canvasH: number } {
  const elements = comipoSeedsToEls(seeds);
  if (canvasWidth === CANVAS_W) return { elements, canvasH };
  return {
    elements: elements.map((el) => scaleStudioLooseElement(
      el.type === "bubble" ? { ...el, fontSize: el.fontSize ?? BUBBLE_FONT_SIZE, tailHeight: el.tailHeight ?? BUBBLE_TAIL_HEIGHT } : { ...el },
      canvasWidth / CANVAS_W,
    ) as unknown as El),
    canvasH: studioTemplateHeightForWidth(canvasH, canvasWidth),
  };
}
