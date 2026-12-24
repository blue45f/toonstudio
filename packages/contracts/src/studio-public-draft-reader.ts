/** Reader negotiation is deliberately independent of the deferred public source projection. */
export const STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY = "studio-public-draft-projection.v1";

export function hasStudioPublicDraftProjection(document: unknown): boolean {
  return document !== null && typeof document === "object" && !Array.isArray(document)
    && Object.hasOwn(document, "publicDraftProjection");
}
