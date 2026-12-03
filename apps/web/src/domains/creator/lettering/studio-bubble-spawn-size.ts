/**
 * 말풍선 도구로 새로 넣는 말풍선의 기본 크기(px).
 *
 * 편집기 호스트의 addBubble과 말풍선 자리 추천(StudioBubbleScenePlacementDisclosure)이 이 값을 함께 쓴다. 자리 추천은
 * 이 크기로 빈 자리를 고르고, addBubble은 고른 자리의 중심에 같은 크기로 말풍선을 만든다. 두 곳의 크기가 어긋나면
 * 추천한 자리와 실제로 들어간 자리가 달라지므로 크기는 여기에서만 정한다.
 */
import type { BubbleVariant } from "../studio-assets";

export interface StudioBubbleSpawnSize {
  readonly width: number;
  readonly height: number;
}

export function studioBubbleSpawnSize(variant: BubbleVariant): StudioBubbleSpawnSize {
  switch (variant) {
    case "double":
      return { width: 280, height: 180 };
    case "system":
      return { width: 280, height: 150 };
    case "heart":
      return { width: 200, height: 180 };
    default:
      return { width: 260, height: 140 };
  }
}
