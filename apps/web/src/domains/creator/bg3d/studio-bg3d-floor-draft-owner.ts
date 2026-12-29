import { createContext, type RefObject } from "react";

/** 장면을 교체하는 라우트에서만 호출한다. 초안과 편집기 참조는 기존 원고에 남는다. */
export interface StudioBg3dFloorDraftOwner {
  readonly key: string;
  readonly preserve: () => boolean;
}

export const StudioBg3dFloorDraftOwnerContext = createContext<RefObject<StudioBg3dFloorDraftOwner | null> | null>(null);
