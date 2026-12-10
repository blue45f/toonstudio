import type * as THREE from "three";
import { beginStudioBg3dOutputObjectScope } from "./studio-bg3d-output-object-scope";
import type { StudioBg3dShadowUpdateOwner } from "./studio-bg3d-output-scope-shadows";
import type { StudioBg3dTiledCaptureSession } from "./studio-bg3d-tiled-session";
import type { StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dRasterWindow } from "./studio-bg3d-tile-plan";

/** GPU fence가 끝나기 전에는 선택 범위의 그림자 target을 해제하지 않는다. */
export async function withStudioBg3dOutputObjectScope<Value>(scene: THREE.Scene, renderer: StudioBg3dShadowUpdateOwner,
  execute: () => Promise<Value>): Promise<Value> {
  const scope = beginStudioBg3dOutputObjectScope(scene, renderer);
  try { const result = await execute(); scope.assertCurrent(); return result; }
  finally { scope.dispose(); }
}

export function createStudioBg3dScopedTiledCapture(scene: THREE.Scene, renderer: StudioBg3dShadowUpdateOwner,
  create: () => StudioBg3dTiledCaptureSession): StudioBg3dTiledCaptureSession {
  const scope = beginStudioBg3dOutputObjectScope(scene, renderer);
  let session: StudioBg3dTiledCaptureSession;
  try { session = create(); } catch (error) { scope.dispose(); throw error; }
  let closed = false, busy = false;
  return Object.freeze({ profile: session.profile,
    async capture(request: StudioBg3dCaptureRequest, window: StudioBg3dRasterWindow) {
      if (closed || busy) throw new Error("타일 객체 범위가 종료됐거나 이미 출력 중이에요.");
      busy = true;
      try { scope.assertCurrent(); const result = await session.capture(request, window); scope.assertCurrent(); return result; }
      catch (error) { closed = true; session.dispose(); throw error; }
      finally { busy = false; if (closed) scope.dispose(); }
    },
    dispose() { closed = true; try { session.dispose(); } finally { if (!busy) scope.dispose(); } },
  });
}
