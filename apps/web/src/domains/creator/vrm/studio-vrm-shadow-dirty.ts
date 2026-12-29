interface ShadowMapLike {
  autoUpdate: boolean;
  needsUpdate: boolean;
}

interface RendererWithShadowMapLike {
  shadowMap?: ShadowMapLike;
  domElement?: {
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
  };
}

export function readStudioVrmShadowMap(renderer: unknown): ShadowMapLike | null {
  if (!renderer || typeof renderer !== "object" || !("shadowMap" in renderer)) return null;
  const shadowMap = (renderer as RendererWithShadowMapLike).shadowMap;
  if (!shadowMap || typeof shadowMap !== "object") return null;
  return shadowMap;
}

/** 수요 기반 shadow map 모드에서 다음 렌더 1회만 그림자 맵을 다시 굽도록 표시한다. */
export function markStudioVrmShadowMapDirty(renderer: unknown): boolean {
  const shadowMap = readStudioVrmShadowMap(renderer);
  if (!shadowMap) return false;
  shadowMap.needsUpdate = true;
  return true;
}

/**
 * VRM 렌더러의 shadow map 자동 갱신을 끄고 초기 1회와 컨텍스트 복구 시에만 재베이킹하도록 연결한다.
 */
export function configureStudioVrmDemandShadows(renderer: unknown): (() => void) | null {
  const shadowMap = readStudioVrmShadowMap(renderer);
  if (!shadowMap) return null;
  shadowMap.autoUpdate = false;
  shadowMap.needsUpdate = true;
  const canvas = (renderer as RendererWithShadowMapLike).domElement;
  if (!canvas?.addEventListener || !canvas.removeEventListener) return null;
  const onContextRestored = () => {
    shadowMap.needsUpdate = true;
  };
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  return () => {
    canvas.removeEventListener?.("webglcontextrestored", onContextRestored);
  };
}
