import { ConflictException } from "@nestjs/common";
import { isDeepStrictEqual } from "node:util";
import { creatorWorkMediaPath, decodeCreatorWorkDataImage, isCreatorWorkMediaDigest } from "./creator-work-media";
import { hasStudioPublicDraftElements, hasStudioPublicDraftProjection, projectStudioPublicDraftSource,
  readStudioPublicDraftProjection, STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY } from "@toonstudio/contracts/studio-public-draft-projection";

type Json = Record<string, unknown>;
const object = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);
const authoring = (value: unknown) => object(value) ? { pagesList: value.pagesList, master: value.master } : {};
const error = (message: string): never => { throw new ConflictException({ code: "studio_public_draft_projection_required", message }); };
const refresh = "밑그림 공개 범위를 유지하려면 최신 편집기에서 공개할 그림을 다시 확인하고 저장해 주세요.";

/** Called under the same work/revision lock as the REST save. Only image-capturing saves may
 * change the editable public source. Metadata-only writes must not erase policy or reclassify it. */
export function assertStudioPublicDraftSaveBoundary(input: {
  readonly workId?: string;
  readonly previousDoc?: unknown;
  readonly candidateDoc: unknown;
  readonly pages: unknown;
  readonly pagesProvided: boolean;
  readonly documentProvided: boolean;
  readonly status: unknown;
  readonly previousStatus?: unknown;
  readonly readerCapabilities: readonly string[];
  readonly owner?: boolean;
  readonly historicLegacyPromotion?: boolean;
}): void {
  if (input.documentProvided && object(input.candidateDoc) && Object.hasOwn(input.candidateDoc, "publicDraftRasterOnly")) return error(refresh);
  const prior = hasStudioPublicDraftProjection(input.previousDoc), next = hasStudioPublicDraftProjection(input.candidateDoc);
  if ((prior || next) && !input.readerCapabilities.includes(STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY)) {
    throw new ConflictException({ code: "studio_authoring_reader_upgrade_required", requiredReaderCapabilities: [STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY], message: refresh });
  }
  if (prior && !next) return error(refresh);
  if (!next) {
    // Preserve the pre-existing legacy contract, including old scheduled works. A new-capability
    // public capture cannot silently omit a policy when the canonical source contains drafts.
    if (input.historicLegacyPromotion || input.status !== "published"
      || !input.readerCapabilities.includes(STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY)
      || !(input.documentProvided || input.pagesProvided || input.previousStatus !== "published")
      || !object(input.candidateDoc) || !Array.isArray(input.candidateDoc.pagesList)) return;
    if (hasStudioPublicDraftElements(input.candidateDoc)) return error(refresh);
    return;
  }
  try {
    if (!object(input.candidateDoc)) return error(refresh);
    const policy = readStudioPublicDraftProjection(input.candidateDoc)!;
    const previousPolicy = readStudioPublicDraftProjection(input.previousDoc);
    // Reject an editor switching an already chosen publication policy on behalf of the owner.
    if (input.owner === false && previousPolicy && (previousPolicy.choice !== policy.choice || previousPolicy.rasterOnly !== policy.rasterOnly)) return error(refresh);
    projectStudioPublicDraftSource(input.candidateDoc);
    const sourceChanged = !isDeepStrictEqual(authoring(input.previousDoc), authoring(input.candidateDoc))
      || !isDeepStrictEqual(previousPolicy, policy);
    if (input.previousDoc !== undefined && sourceChanged && !input.pagesProvided) return error(refresh);
    if (policy.rasterOnly && Array.isArray(input.pages)) {
      for (const [pageIndex, raw] of input.pages.entries()) {
        // Private first-create media staging deliberately contains empty placeholders.
        if (raw === "" && input.status !== "published") continue;
        if (typeof raw !== "string") return error(refresh);
        const digest = raw.split("/").at(-1);
        if (input.workId && isCreatorWorkMediaDigest(digest)
          && raw === creatorWorkMediaPath(input.workId, { kind: "page", pageIndex }, digest)) continue;
        const inline = decodeCreatorWorkDataImage(raw);
        if (!inline || !["image/png", "image/jpeg", "image/webp"].includes(inline.mediaType)) return error(refresh);
      }
    }
    if (input.status === "published" && (!Array.isArray(input.pages) || input.pages.length === 0
      || input.pages.some(page => typeof page !== "string" || !page.length)
      || (!policy.rasterOnly && input.pages.length !== policy.pages.length))) return error(refresh);
  } catch (cause) {
    if (cause instanceof ConflictException) throw cause;
    return error(cause instanceof Error ? cause.message : refresh);
  }
}
