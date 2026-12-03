import type { StudioLiveStrokeFoleyBridgeRuntime, StudioUiMicroFoleyKind } from "./studio-live-stroke-foley-bridge";

export const LIVE_FOLEY_BRIDGE_SYMBOL = Symbol.for("toonstudio.liveStrokeFoleyBridge");

/** 도구 선택 버튼에서만 호출한다. 첫 획 전에 이미 로드된 Foley의 오디오 장치만 준비한다. */
export function prepareStudioFoleyOnToolClick(event: Pick<Event, "isTrusted" | "type">): void {
  if (event.type !== "click" || !event.isTrusted || globalThis.navigator?.userActivation?.isActive === false) return;
  const host = globalThis as typeof globalThis & { [LIVE_FOLEY_BRIDGE_SYMBOL]?: StudioLiveStrokeFoleyBridgeRuntime };
  host[LIVE_FOLEY_BRIDGE_SYMBOL]?.studioLiveStrokeFoley.prewarmContextFromGesture();
}

/** 이미 메모리에 올라온 Foley 브리지가 있을 때만 Undo/Redo/Panel Cut/Stamp/Tool Switch 초단기 촉각음을 재생한다. */
export function triggerStudioUiMicroFoleyIfLoaded(
  kind: StudioUiMicroFoleyKind,
  options?: { readonly panNorm?: number; readonly intensity01?: number },
): void {
  const host = globalThis as typeof globalThis & { [LIVE_FOLEY_BRIDGE_SYMBOL]?: StudioLiveStrokeFoleyBridgeRuntime };
  host[LIVE_FOLEY_BRIDGE_SYMBOL]?.studioLiveStrokeFoley.triggerUiMicroFoley(kind, options);
}
