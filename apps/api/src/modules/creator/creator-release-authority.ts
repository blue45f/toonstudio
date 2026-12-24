import { eq } from "drizzle-orm";
import { createDefaultCreatorPublicationDirective, readCreatorPublicationDirective, writeCreatorPublicationDirective, type CreatorPublicationVisibility } from "@toonstudio/contracts/creator-publication-contract";
import { creatorWorkPublications } from "../../platform/database";
import type { CreatorCommunityTransaction } from "./shared";

function releaseVisibility(visibility: string): CreatorPublicationVisibility {
  return visibility === "public" || visibility === "unlisted" ? visibility : "private";
}

/** Missing or non-published explicit state cannot make a raw draft publicly readable. */
export function creatorReleasePublicVisibility(publication: { state: string; visibility: string }): CreatorPublicationVisibility {
  return publication.state === "published" ? releaseVisibility(publication.visibility) : "private";
}

/** Called within the existing work advisory and row lock, before document admission. */
export async function preserveCreatorReleaseAuthority(
  transaction: CreatorCommunityTransaction,
  workId: string,
  fields: Record<string, unknown>,
  locked: { doc: unknown; status: string },
  legacyScheduleOnly: boolean,
  allowStatusRepair = true,
): Promise<void> {
  const docProvided = Object.hasOwn(fields, "doc");
  const statusProvided = Object.hasOwn(fields, "status");
  if (!legacyScheduleOnly && !docProvided && !statusProvided) return;
  const [publication] = await transaction.select({
    state: creatorWorkPublications.state, visibility: creatorWorkPublications.visibility,
    scheduledAt: creatorWorkPublications.scheduledAt, publishedAt: creatorWorkPublications.publishedAt,
    canonicalSlug: creatorWorkPublications.canonicalSlug,
  }).from(creatorWorkPublications).where(eq(creatorWorkPublications.workId, workId)).limit(1);

  if (legacyScheduleOnly) {
    const directive = readCreatorPublicationDirective(locked.doc);
    if (publication || locked.status !== "draft" || directive?.mode !== "scheduled" || directive.publishedAt !== null) {
      throw new Error("예약된 공개가 변경되었어요. 다시 확인해 주세요.");
    }
    return;
  }
  if (!publication) return;

  // Explicit release state is authoritative. A stale editor may still save the
  // manuscript, but cannot implicitly publish/unpublish or reschedule a release.
  const doc = docProvided ? fields.doc : locked.doc;
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) throw new Error("원고 문서가 올바르지 않아요.");
  const directive = readCreatorPublicationDirective(doc) ?? createDefaultCreatorPublicationDirective("UTC");
  const published = publication.state === "published";
  const unpublished = publication.state === "unpublished";
  const scheduledAt = unpublished ? null : publication.scheduledAt?.toISOString() ?? null;
  if (statusProvided || allowStatusRepair) fields.status = published ? "published" : "draft";
  fields.doc = writeCreatorPublicationDirective(doc, {
    ...directive,
    mode: scheduledAt ? "scheduled" : "immediate",
    visibility: unpublished ? "private" : releaseVisibility(publication.visibility),
    scheduledAt,
    publishedAt: published ? publication.publishedAt?.toISOString() ?? null : null,
    canonicalSlug: publication.canonicalSlug ?? "",
  });
}
