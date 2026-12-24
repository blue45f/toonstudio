import { parseStudioBg3dSixPassBundleImageReference, parseStudioBg3dSixPassArtifactSourceUri,
  isStudioBg3dSixPassImageBlendMode } from "@toonstudio/contracts/studio-bg3d-six-pass-reference";

export const STUDIO_CRDT_BG3D_IMAGE_KEYS = ["blendMode", "src", "bg3dLtBundleReference", "bg3dLtBundleId", "bg3dLtRole", "bg3dLtRenderMode"] as const;
export function validateStudioCrdtBg3dImageReference(props: Record<string, unknown>, elementId?: string): boolean {
  if (!Object.hasOwn(props, "bg3dLtBundleReference")) {
    if (STUDIO_CRDT_BG3D_IMAGE_KEYS.some((key) => Object.hasOwn(props, key))) throw new Error("6패스 이미지 참조가 누락됐어요.");
    return false;
  }
  const ref = parseStudioBg3dSixPassBundleImageReference(props.bg3dLtBundleReference);
  if (!ref || (elementId !== undefined && ref.elementId !== elementId) || props.elementType !== "image" || props.bg3dLtBundleId !== ref.bundleId
    || props.bg3dLtRole !== ref.role || props.bg3dLtRenderMode !== "separated" || typeof props.src !== "string") {
    throw new Error("6패스 이미지의 역할·묶음 참조가 올바르지 않아요.");
  }
  const hash = ref.role === "main-line" && /^studio-opfs-cas:sha256:[a-f0-9]{64}$/u.test(props.src)
    ? props.src.slice("studio-opfs-cas:".length) : parseStudioBg3dSixPassArtifactSourceUri(props.src);
  if (!hash || (ref.role !== "main-line" && !props.src.startsWith("bg3d-lt-artifact://"))) throw new Error("6패스 이미지 본문 locator가 올바르지 않아요.");
  if (props.blendMode !== undefined && !isStudioBg3dSixPassImageBlendMode(props.blendMode)) throw new Error("6패스 합성 모드가 지원되지 않아요.");
  return true;
}

export function isStudioCrdtBg3dImageReferenceForElement(id: string, props: Record<string, unknown>): boolean {
  if (!Object.hasOwn(props, "bg3dLtBundleReference")) return false;
  try {
    return validateStudioCrdtBg3dImageReference(props, id);
  } catch {
    // 잘못된 참조는 일반 작업 에셋의 보호 표시를 유지한다.
    return false;
  }
}

/** Render-only exception for the full Canvas blend vocabulary of a bound six-pass image.
 * Actual manifest and source integrity are checked at project/CRDT admission and lease acquisition.
 */
export function isStudioNativeEraseImageReference(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const image = value as Record<string, unknown>;
  if (image.type !== "image" || typeof image.id !== "string" || typeof image.src !== "string"
    || typeof image.groupId !== "string" || !image.groupId.length
    || (image.bg3dLtRole === "main-line" && !/^studio-opfs-cas:sha256:[a-f0-9]{64}$/u.test(image.src))) return false;
  return isStudioCrdtBg3dImageReferenceForElement(image.id, {
    elementType: image.type, src: image.src, blendMode: image.blendMode,
    bg3dLtBundleReference: image.bg3dLtBundleReference, bg3dLtBundleId: image.bg3dLtBundleId,
    bg3dLtRole: image.bg3dLtRole, bg3dLtRenderMode: image.bg3dLtRenderMode,
  });
}
