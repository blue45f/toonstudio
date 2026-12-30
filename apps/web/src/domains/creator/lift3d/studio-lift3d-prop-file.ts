import type { StudioLift3dGlbFile } from "./studio-lift3d-glb";
import type { StudioLift3dRightsDeclaration } from "./studio-lift3d-library-handoff";

export function canExportStudioArtwork(status: unknown): status is "owned" | "public-domain" {
  return status === "owned" || status === "public-domain";
}

// 이름이나 GLB의 메타데이터로 반출 권리를 넘기지 않는다. 방금 만든 파일과 원화 선언을 한 쌍으로 보관한다.
const originals = new WeakMap<File, StudioLift3dRightsDeclaration>();

export function createStudioArtworkPropFile(
  glb: Pick<StudioLift3dGlbFile, "bytes" | "fileName" | "mimeType">,
  rights: StudioLift3dRightsDeclaration,
): File {
  const file = new File([glb.bytes], glb.fileName, { type: glb.mimeType });
  if (canExportStudioArtwork(rights.status)) {
    originals.set(file, { status: rights.status, commercialUse: rights.commercialUse === true });
  }
  return file;
}

export function isStudioArtworkOriginal(
  file: object | undefined,
  rights: { readonly status?: unknown; readonly commercialUse?: unknown } | undefined,
): boolean {
  if (typeof File === "undefined" || !(file instanceof File) || !rights) return false;
  const original = originals.get(file);
  return original !== undefined && original.status === rights.status && original.commercialUse === rights.commercialUse;
}
