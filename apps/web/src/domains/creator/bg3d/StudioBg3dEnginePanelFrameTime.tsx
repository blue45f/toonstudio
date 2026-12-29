import { useSyncExternalStore } from "react";

import {
  StudioBg3dEnginePanel,
  type StudioBg3dEnginePanelProps,
} from "./StudioBg3dEnginePanel";

import type { Bg3dFrameTimeStore } from "./bg3d-frame-time-store";

const noopSubscribe = () => () => undefined;
const nullSnapshot = () => null;

/**
 * 프레임 시간(ms) 저장소를 리프 수준에서만 구독해, 2Hz 계측 갱신이 뷰포트나 편집기 루트
 * 컴포넌트 전체를 리렌더하지 않도록 격리한다.
 */
export function StudioBg3dEnginePanelFrameTime({
  store,
  frameTimeMs,
  ...rest
}: Omit<StudioBg3dEnginePanelProps, "frameTimeMs"> & {
  readonly store?: Bg3dFrameTimeStore;
  readonly frameTimeMs?: number | null;
}) {
  const storeFrameTimeMs = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getSnapshot : nullSnapshot,
    nullSnapshot,
  );
  return (
    <StudioBg3dEnginePanel
      {...rest}
      frameTimeMs={frameTimeMs !== undefined ? frameTimeMs : storeFrameTimeMs}
    />
  );
}
