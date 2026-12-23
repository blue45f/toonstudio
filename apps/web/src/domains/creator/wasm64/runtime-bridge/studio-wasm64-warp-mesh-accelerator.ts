/** 격자 변형을 WASM으로 계산한다. 준비되지 않았으면 null을 준다. */

import { getCachedExtendedSuiteRuntimeSlot } from "./wasm64-cached-runtime-slots";

/** 꼭짓점을 핀에 맞춰 옮기는 강체 이동 최소제곱 변형. */
export function tryWasmWarpMeshRigidMls(verticesXy: Float32Array, pins5: Float32Array, alpha = 2.0): Float32Array | null {
  const suite = getCachedExtendedSuiteRuntimeSlot();
  if (!suite) return null;
  try { return suite.warpMeshRigidMls(verticesXy, pins5, alpha).verticesXy; } catch { return null; }
}
