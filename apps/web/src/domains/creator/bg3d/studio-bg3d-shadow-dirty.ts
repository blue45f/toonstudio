interface ShadowMapLike {
  autoUpdate: boolean;
  needsUpdate: boolean;
  enabled?: boolean;
}

interface RendererWithShadowMapLike {
  shadowMap?: ShadowMapLike;
  domElement?: {
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
  };
}

const rendererShadowGeneration = new WeakMap<object, number>();
const sceneBakedGeneration = new WeakMap<object, number>();

function readShadowMap(renderer: unknown): ShadowMapLike | null {
  if (!renderer || typeof renderer !== "object" || !("shadowMap" in renderer)) return null;
  const shadowMap = (renderer as RendererWithShadowMapLike).shadowMap;
  if (!shadowMap || typeof shadowMap !== "object") return null;
  return shadowMap;
}

function nextRendererShadowGeneration(renderer: object): number {
  const next = (rendererShadowGeneration.get(renderer) ?? 0) + 1;
  rendererShadowGeneration.set(renderer, next);
  return next;
}

/**
 * 수요 기반 shadow map 모드에서 렌더러의 그림자 변경 세대를 올리고 다음 렌더에 베이킹하도록 표시한다.
 * Quad View처럼 하나의 렌더러를 여러 `virtualScene`이 공유해도 각 장면이 새 세대를 1회씩 굽게 된다.
 */
export function markStudioBg3dShadowMapDirty(renderer: unknown): boolean {
  const shadowMap = readShadowMap(renderer);
  if (!shadowMap) return false;
  nextRendererShadowGeneration(renderer as object);
  shadowMap.needsUpdate = true;
  return true;
}

/**
 * `<View>`별 `virtualScene`을 그리기 직전에 호출한다.
 * 해당 장면이 현재 렌더러의 그림자 변경 세대를 아직 굽지 않았다면 `shadowMap.needsUpdate = true`를 세우고
 * 굽은 세대를 기록한다. 카메라만 움직인 재렌더에서는 세대가 같으므로 재베이킹을 생략한다.
 */
export function prepareStudioBg3dViewShadowMap(renderer: unknown, viewScene: unknown): boolean {
  const shadowMap = readShadowMap(renderer);
  if (!shadowMap || shadowMap.enabled === false || !viewScene || typeof viewScene !== "object") {
    return false;
  }
  const rendererKey = renderer as object;
  let currentGeneration = rendererShadowGeneration.get(rendererKey);
  if (currentGeneration === undefined) {
    currentGeneration = 1;
    rendererShadowGeneration.set(rendererKey, currentGeneration);
  }
  if (sceneBakedGeneration.get(viewScene as object) === currentGeneration) {
    return false;
  }
  shadowMap.needsUpdate = true;
  sceneBakedGeneration.set(viewScene as object, currentGeneration);
  return true;
}

/**
 * 렌더러의 shadow map 자동 갱신을 끄고 초기 1회와 컨텍스트 복구 시에만 재베이킹하도록 연결한다.
 * 카메라 회전·이동·줌·턴테이블만으로는 그림자 맵을 다시 그리지 않는다.
 */
export function configureStudioBg3dDemandShadows(renderer: unknown): (() => void) | null {
  const shadowMap = readShadowMap(renderer);
  if (!shadowMap) return null;
  shadowMap.autoUpdate = false;
  nextRendererShadowGeneration(renderer as object);
  shadowMap.needsUpdate = true;
  const canvas = (renderer as RendererWithShadowMapLike).domElement;
  if (!canvas?.addEventListener || !canvas.removeEventListener) return null;
  const handleContextRestored = () => {
    markStudioBg3dShadowMapDirty(renderer);
  };
  canvas.addEventListener("webglcontextrestored", handleContextRestored);
  return () => {
    canvas.removeEventListener?.("webglcontextrestored", handleContextRestored);
  };
}
