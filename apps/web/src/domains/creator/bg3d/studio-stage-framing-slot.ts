import { createContext } from "react";

/** 원고에 넣을 실제 영역과 같은 크기의 DOM이다. 캔버스·촬영 버퍼와 분리한다. */
export interface StageFramingSlot {
  readonly element: HTMLDivElement;
  readonly width: number;
  readonly height: number;
  readonly aspectRatio: number;
  readonly followsViewport: boolean;
}

export const ActiveFrame = createContext<StageFramingSlot | null>(null);

/** 비교 프레임이 그대로인 채 렌더러가 교체되거나 선화 모드로 바뀌어도 원래 컷을 유지한다. */
export const ActiveColorCanvas = createContext<HTMLCanvasElement | null>(null);
