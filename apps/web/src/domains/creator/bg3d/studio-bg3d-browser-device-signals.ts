import type { StudioBg3dDeviceSignals } from "./studio-bg3d-device-quality";

export type BrowserNavigatorCapabilities = Navigator & {
  readonly connection?: {
    readonly saveData?: boolean;
    addEventListener?: (type: "change", listener: () => void) => void;
    removeEventListener?: (type: "change", listener: () => void) => void;
  };
  readonly deviceMemory?: number;
};

export function collectDeviceSignals(host?: HTMLElement | null): StudioBg3dDeviceSignals {
  if (typeof window === "undefined" || typeof navigator === "undefined") return {};
  const browserNavigator = navigator as BrowserNavigatorCapabilities;
  const rect = host?.getBoundingClientRect();
  const cssWidth = rect && rect.width >= 1 ? rect.width : window.innerWidth;
  const cssHeight = rect && rect.height >= 1 ? rect.height : window.innerHeight;
  let pointer: StudioBg3dDeviceSignals["pointer"] = "none";
  if (typeof window.matchMedia === "function") {
    if (window.matchMedia("(pointer: coarse)").matches) pointer = "coarse";
    else if (window.matchMedia("(pointer: fine)").matches) pointer = "fine";
  }
  // Safari와 Firefox가 기기 메모리를 보고하지 않을 때 넓은 데스크톱 화면에 모바일 한도를 적용하지 않는다.
  const deviceMemoryGb =
    typeof browserNavigator.deviceMemory === "number"
      ? browserNavigator.deviceMemory
      : pointer === "fine" && cssWidth > 767
        ? 8
        : undefined;
  return {
    cssWidth,
    cssHeight,
    devicePixelRatio: window.devicePixelRatio,
    pointer,
    saveData: browserNavigator.connection?.saveData ?? false,
    deviceMemoryGb,
    hardwareConcurrency: browserNavigator.hardwareConcurrency,
  };
}
