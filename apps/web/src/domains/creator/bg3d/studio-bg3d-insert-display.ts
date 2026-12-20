import { createContext } from "react";
import type { WebGLRenderer } from "three";

/** 기본 화면의 지우기와 그리기에만 쓰며, 원고 렌더 타깃에는 관여하지 않는다. */
export const StudioBg3dInsertDisplayContext = createContext<AbortSignal | null>(null);

export function isStudioBg3dWebGLDisplay(renderer: WebGLRenderer): boolean {
  return "isWebGLRenderer" in renderer && renderer.isWebGLRenderer === true;
}

export function deferStudioBg3dDisplay(signal: AbortSignal | null, renderer: WebGLRenderer): boolean {
  return signal !== null && !signal.aborted && isStudioBg3dWebGLDisplay(renderer) && renderer.getRenderTarget() === null;
}
