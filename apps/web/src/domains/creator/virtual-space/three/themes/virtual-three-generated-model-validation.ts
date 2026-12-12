import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES } from "../../../bg3d/studio-bg3d-glb-validation";
import { validateStudioBg3dGlbOffMainThread } from "../../../bg3d/studio-bg3d-glb-validation-worker-client";
import { STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS } from "../../../bg3d/studio-bg3d-meshopt";
import { assertActive } from "./virtual-three-model-load-guard";
import type { VirtualThreeThemeModelRefGenerated } from "./virtual-three-theme-types";

async function readExactGeneratedBody(
  ref: VirtualThreeThemeModelRefGenerated,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const response = await fetch(ref.url, { credentials: "same-origin", redirect: "error", signal });
  if (!response.ok) throw new Error(`생성 3D 모델을 불러오지 못했어요 (HTTP ${response.status}).`);
  const declaredLength = response.headers.get("content-length");
  // 압축 전송의 Content-Length는 원본 길이와 다르므로 실제 해제된 스트림 길이를 검사한다.
  if (!response.headers.get("content-encoding") && declaredLength !== null
    && (!/^\d+$/u.test(declaredLength) || Number(declaredLength) !== ref.byteLength)) {
    throw new TypeError("생성 3D 모델 응답의 크기가 예상값과 달라요.");
  }
  if (!response.body) throw new TypeError("생성 3D 모델 응답 본문이 없어요.");
  const reader = response.body.getReader();
  const bytes = new Uint8Array(ref.byteLength);
  let offset = 0;
  try {
    while (true) {
      assertActive(signal);
      const result = await reader.read();
      if (result.done) break;
      if (result.value.byteLength > bytes.byteLength - offset) {
        throw new TypeError("생성 3D 모델 응답이 예상 크기를 넘어요.");
      }
      bytes.set(result.value, offset);
      offset += result.value.byteLength;
    }
    if (offset !== bytes.byteLength) throw new TypeError("생성 3D 모델 응답이 완전하지 않아요.");
    return bytes;
  } finally {
    // 완료·실패·취소 모두 reader의 소유권을 반환한다. 오류를 성공으로 바꾸지 않는다.
    try { await reader.cancel(); } finally { reader.releaseLock(); }
  }
}

/** 다운로드한 본문만 검사하고 작업자에게서 돌려받은 검증 결과를 전달한다. */
export async function verifyGeneratedModel(
  ref: VirtualThreeThemeModelRefGenerated,
  signal?: AbortSignal,
) {
  assertActive(signal);
  const bytes = await readExactGeneratedBody(ref, signal);
  return validateStudioBg3dGlbOffMainThread(bytes, {
    declared: { byteSize: ref.byteLength, sha256: ref.sha256, mimeType: "model/gltf-binary" },
    cumulative: { usedBytes: 0, maximumBytes: 64 * 1024 * 1024 },
    profile: "mobile",
    budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
    supportedRequiredExtensions: STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS,
  }, { executionBackend: "worker", signal });
}
