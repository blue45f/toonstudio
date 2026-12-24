/** 재단 안내선을 페이지 좌표에 그린다. 굵기와 점선의 길이는 화면의 화소로 정해, 확대하거나 줄여도 같게 보인다. */
import type { StudioPrintFrame, StudioPrintFrameBox } from "@toonstudio/contracts/studio-print-frame";

export type StudioPrintFramePath = Pick<CanvasRenderingContext2D, "lineWidth" | "strokeStyle" | "setLineDash" | "strokeRect">;

/** 재단선만 실선이고, 도련선은 긴 점선, 기본 틀은 짧은 점선이다. */
const TRIM_LINE = { thickness: 1.5, dash: [] as readonly number[] };
const BLEED_LINE = { thickness: 1, dash: [8, 4] as readonly number[] };
const INNER_LINE = { thickness: 1, dash: [2, 3] as readonly number[] };

/** 선의 양쪽에 까는 흰 테. 어두운 그림 위에서도 선이 보인다. */
const HALO_COLOR = "rgba(255, 255, 255, 0.8)";
const HALO_THICKNESS = 1;

const right = (box: StudioPrintFrameBox): number => box.x + box.width;
const bottom = (box: StudioPrintFrameBox): number => box.y + box.height;

/** 도련선의 상자. 두 쪽의 도련이 책등에서 겹치면 그 사이는 자르지 않으므로 둘을 합친 둘레만 그린다. */
function bleedBoxes(frames: readonly StudioPrintFrame[]): readonly StudioPrintFrameBox[] {
  const boxes = frames
    .filter(({ bleed }) => bleed > 0)
    .map(({ trim, bleed }) => ({ x: trim.x - bleed, y: trim.y - bleed, width: trim.width + 2 * bleed, height: trim.height + 2 * bleed }))
    .sort((a, b) => a.x - b.x);
  const [first, second] = boxes;
  if (first === undefined || second === undefined || second.x > right(first)) return boxes;
  const y = Math.min(first.y, second.y);
  return [{ x: first.x, y, width: Math.max(right(first), right(second)) - first.x, height: Math.max(bottom(first), bottom(second)) - y }];
}

export function drawStudioPrintFrames(
  context: StudioPrintFramePath,
  frames: readonly StudioPrintFrame[],
  { color, scale }: { readonly color: string; readonly scale: number },
): void {
  const lines = [
    { ...BLEED_LINE, boxes: bleedBoxes(frames) },
    { ...INNER_LINE, boxes: frames.flatMap(({ inner }) => (inner === null ? [] : [inner])) },
    { ...TRIM_LINE, boxes: frames.map(({ trim }) => trim) },
  ];
  // 흰 테를 먼저 모두 깐다. 그래야 맞닿은 두 쪽의 선을 서로 덮지 않는다.
  for (const pass of [{ color: HALO_COLOR, halo: 2 * HALO_THICKNESS }, { color, halo: 0 }]) {
    context.strokeStyle = pass.color;
    for (const { thickness, dash, boxes } of lines) {
      context.lineWidth = (thickness + pass.halo) / scale;
      context.setLineDash(dash.map((length) => length / scale));
      for (const { x, y, width, height } of boxes) context.strokeRect(x, y, width, height);
    }
  }
}
