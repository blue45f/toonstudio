import { Object3D, type Scene } from "three";

type BeforeRender = Scene["onBeforeRender"];
const backgroundHooks = new WeakSet<BeforeRender>();

/** 배경이 비어 있는 마스크 패스에서는 이미지 좌표만 갱신하는 Studio 훅을 안전하게 건너뛸 수 있다. */
export function isStudioBg3dBackgroundOnlyHook(hook: BeforeRender): boolean {
  return hook === Object3D.prototype.onBeforeRender || backgroundHooks.has(hook);
}

/** 외부 훅이 먼저 설치된 경우 그 위에 Studio 배경 이미지가 추가되어도 신뢰하지 않는다. */
export function registerStudioBg3dBackgroundHook(hook: BeforeRender, previous: BeforeRender): void {
  if (isStudioBg3dBackgroundOnlyHook(previous)) backgroundHooks.add(hook);
}
