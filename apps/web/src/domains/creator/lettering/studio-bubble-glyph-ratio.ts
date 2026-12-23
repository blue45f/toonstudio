import { bubbleHorizontalPadding, bubbleVerticalPaddingTotal } from "./studio-bubble-text-fit";
import { computeTextScaleTransform, readStudioTextBoxStyleFromElement } from "./studio-text-box-style";

interface BubbleSize {
  readonly width: number;
  readonly height: number;
}

/**
 * 대사에 가로·세로 비율을 곱하기 전의 말풍선 크기. 이 크기에서 줄을 나누고 글자를 비율만큼 늘이거나 줄이면
 * 실제 말풍선의 안쪽 여백에 꼭 맞는다. 비율이 100%면 말풍선 크기 그대로다.
 */
export function bubbleBoxBeforeRatio(bubble: BubbleSize, fontSize: number): { boxWidth: number; boxHeight: number } {
  const { scaleX, scaleY } = computeTextScaleTransform(readStudioTextBoxStyleFromElement(bubble));
  const across = scaleX === 1 ? 0 : bubbleHorizontalPadding(fontSize) * 2;
  const down = scaleY === 1 ? 0 : bubbleVerticalPaddingTotal(fontSize);
  return { boxWidth: (bubble.width - across) / scaleX + across, boxHeight: (bubble.height - down) / scaleY + down };
}

/** 비율을 곱하기 전의 크기에서 잰 높이를 실제 말풍선의 높이로 바꾼다. */
export function bubbleHeightAfterRatio(bubble: object, fontSize: number, height: number): number {
  const { scaleY } = computeTextScaleTransform(readStudioTextBoxStyleFromElement(bubble));
  const down = scaleY === 1 ? 0 : bubbleVerticalPaddingTotal(fontSize);
  return (height - down) * scaleY + down;
}
