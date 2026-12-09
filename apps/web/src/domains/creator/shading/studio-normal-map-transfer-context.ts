import { createContext } from "react";

import type { StudioImageDataLike } from "../studio-filters";

export interface StudioNormalMapTransferImage {
  readonly image: StudioImageDataLike;
  readonly src: string;
  readonly convention: "opengl";
}
export interface StudioNormalMapTransfer {
  readonly id: symbol;
  readonly generation: symbol;
  readonly map: StudioNormalMapTransferImage;
}
export interface StudioNormalMapTransferChannel {
  readonly generation: symbol;
  readonly pending: StudioNormalMapTransfer | null;
  readonly publish: (generation: symbol, map: StudioNormalMapTransferImage) => boolean;
  readonly consume: (id: symbol) => void;
  readonly invalidate: () => void;
}

/** 같은 보정 패널 안에서만 쓰는 일회성 초안 전달. 문서·자동 저장·전역 이벤트에 픽셀을 남기지 않는다. */
export const StudioNormalMapTransferContext = createContext<StudioNormalMapTransferChannel | null>(null);
