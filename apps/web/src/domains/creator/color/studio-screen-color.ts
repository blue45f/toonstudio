import { isWebPlatformCapabilitySupported } from "@/shared/lib/web-platform-capabilities";
import type { EyeDropperConstructorLike } from "../browser-creation-tools/browser-creation-capabilities";
import { normalizeHexColor } from "./color-utils";

type ScreenColorResult =
  | { readonly status: "picked"; readonly color: string }
  | { readonly status: "cancelled" | "failed" };

export function supportsStudioScreenColor(): boolean {
  return typeof window !== "undefined" && window.isSecureContext === true
    && typeof AbortController === "function" && isWebPlatformCapabilitySupported("eye-dropper");
}

/** 사용자 클릭 안에서 바로 열고, 브라우저가 돌려준 단일 픽셀의 sRGB 값만 받는다. */
export async function pickStudioScreenColor(signal: AbortSignal): Promise<ScreenColorResult> {
  if (signal.aborted || !supportsStudioScreenColor() || document.visibilityState === "hidden") {
    return { status: "cancelled" };
  }
  try {
    const host: Window & { readonly EyeDropper?: EyeDropperConstructorLike } = window;
    const Picker = host.EyeDropper;
    if (!Picker || navigator.userActivation?.isActive === false) return { status: "failed" };
    const { sRGBHex } = await new Picker().open({ signal });
    if (signal.aborted) return { status: "cancelled" };
    const color = typeof sRGBHex === "string" && sRGBHex.length === 7 ? normalizeHexColor(sRGBHex) : null;
    return color ? { status: "picked", color } : { status: "failed" };
  } catch (error) {
    const cancelled = signal.aborted || (typeof error === "object" && error !== null
      && "name" in error && error.name === "AbortError");
    return { status: cancelled ? "cancelled" : "failed" };
  }
}
