import type { CreatorMarketplaceCloudLibraryView } from "@/shared/lib/creator-marketplace-cloud-library-contract";
import { creatorMarketplaceStudioPackId } from "@/shared/lib/creator-marketplace-package-identity";
import { getCreatorMarketplaceResource, type listCreatorMarketplaceCloudLibrary } from "@/platform/creator-marketplace-client";
import type { StudioCloudLibraryEntry } from "./marketplace-constants";

export interface CloudLibraryMessages {
  readonly evidenceMismatch: string;
  readonly releaseLoadFailed: (caught: unknown) => string;
}

export async function loadStudioCloudLibraryEntries(
  input: {
    readonly view: CreatorMarketplaceCloudLibraryView;
    readonly limit: number;
    readonly cursor?: string;
  },
  signal: AbortSignal,
  listCloudLibrary: typeof listCreatorMarketplaceCloudLibrary,
  messages: CloudLibraryMessages,
): Promise<{
  readonly entries: readonly StudioCloudLibraryEntry[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}> {
  const page = await listCloudLibrary(input, signal);
  const entries = await Promise.all(page.items.map(async (item) => {
    if (item.catalog.state === "unavailable") {
      return { item, record: null, issue: null };
    }
    try {
      const record = await getCreatorMarketplaceResource(item.catalog.head.id, signal);
      if (
        record.id !== item.catalog.head.id
        || record.packageId !== item.packageId
        || record.kind !== item.kind
        || record.resourceVersion !== item.catalog.head.resourceVersion
        || record.manifestHash !== item.catalog.head.manifestHash
        || creatorMarketplaceStudioPackId(record) !== item.logicalPackId
      ) {
        return { item, record: null, issue: messages.evidenceMismatch };
      }
      return { item, record, issue: null };
    } catch (caught: unknown) {
      if (signal.aborted) throw caught;
      return { item, record: null, issue: messages.releaseLoadFailed(caught) };
    }
  }));
  return { entries, nextCursor: page.nextCursor, hasMore: page.hasMore };
}
