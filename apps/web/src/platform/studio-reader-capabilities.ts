import { STUDIO_AUTHORING_READER_CAPABILITIES, studioAuthoringDocumentReaders } from "@toonstudio/contracts/studio-authoring-reader";
import { STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY, hasStudioPreservedDrawReaderDocument } from "@toonstudio/contracts/studio-legacy-pigment-archive";
import { STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY, STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY } from "@toonstudio/contracts/studio-bg3d-six-pass-reference";

/** 기능 입장 전에 실제 본문을 검증하는 reader만 이 capability를 선언한다. */
export const STUDIO_READER_CAPABILITIES = [STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY, STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY, STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY, ...STUDIO_AUTHORING_READER_CAPABILITIES] as const;
export const STUDIO_READER_CAPABILITY_HEADERS = { "x-studio-reader-capabilities": JSON.stringify(STUDIO_READER_CAPABILITIES) } as const;
export function withStudioReaderCapabilities<T extends object>(input: T): T & { readonly readerCapabilities: typeof STUDIO_READER_CAPABILITIES } {
  return { ...input, readerCapabilities: STUDIO_READER_CAPABILITIES };
}

/** Old create DTOs are strict. Keep ordinary initial saves wire-compatible;
 * authoring features and V8 envelopes must declare capabilities before saving. */
export function withRequiredStudioCreateReaderCapabilities<T extends { readonly doc?: Record<string, unknown> }>(input: T): T | ReturnType<typeof withStudioReaderCapabilities<T>> {
  const doc = input.doc;
  if (!doc) return input;
  const hasBundle = Array.isArray(doc.pagesList) && doc.pagesList.some(page =>
    page !== null && typeof page === "object" && Object.hasOwn(page, "bg3dLtBundles"));
  return (typeof doc.version === "number" && doc.version >= 8) || hasBundle
    || studioAuthoringDocumentReaders(doc).length > 0 || hasStudioPreservedDrawReaderDocument(doc)
    ? withStudioReaderCapabilities(input) : input;
}
