import { and, eq, inArray, lt, ne, not, or, sql } from "drizzle-orm";
import {
  expandMarketplaceSearchToken,
  parseMarketplaceSearchTokens,
} from "@toonstudio/contracts/creator-marketplace-starter-catalog";

import { creatorMarketplaceResources } from "../../platform/database/creator-marketplace-resource.schema";

import type {
  CreatorMarketplaceLifecycleStoredRow,
  CreatorMarketplaceOwnedHeadListInput,
  CreatorMarketplaceResourceListInput,
  CreatorMarketplaceResourceStoredRow,
} from "./creator-marketplace.repository-contract";
import type { SQL } from "drizzle-orm";

const CREATOR_MARKETPLACE_RELEASE_LOCK_NAMESPACE =
  "toonspectrum:creator-marketplace-release:v1:";

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/gu, (character) => `\\${character}`);
}

export function newestCursorBoundary(createdAt: Date, id: string): SQL {
  return or(
    lt(creatorMarketplaceResources.createdAt, createdAt),
    and(
      eq(creatorMarketplaceResources.createdAt, createdAt),
      lt(creatorMarketplaceResources.id, id),
    ),
  )!;
}

const STANDARD_LICENSE_EQUIVALENTS = [
  "toonstudio-standard",
  "toonspectrum-standard",
] as const;

export function appendMarketplaceFacetFilters(
  filters: SQL[],
  input: Pick<
    CreatorMarketplaceResourceListInput | CreatorMarketplaceOwnedHeadListInput,
    "kind" | "license" | "tag" | "containsAi" | "engine" | "commercial" | "origin"
  >,
): void {
  if (input.kind) {
    filters.push(eq(creatorMarketplaceResources.kind, input.kind));
  }
  if (input.license) {
    if (
      input.license === "toonstudio-standard"
      || input.license === "toonspectrum-standard"
    ) {
      filters.push(
        inArray(creatorMarketplaceResources.license, [...STANDARD_LICENSE_EQUIVALENTS]),
      );
    } else {
      filters.push(eq(creatorMarketplaceResources.license, input.license));
    }
  }
  if (input.containsAi !== undefined) {
    filters.push(
      sql`${creatorMarketplaceResources.manifest} @> ${JSON.stringify({ containsAi: input.containsAi })}::jsonb`,
    );
  }
  if (input.engine) {
    filters.push(
      sql`${creatorMarketplaceResources.manifest}->'compatibility'->'engines' @> ${JSON.stringify([input.engine])}::jsonb`,
    );
  }
  if (input.commercial !== undefined) {
    filters.push(
      input.commercial
        ? ne(creatorMarketplaceResources.license, "cc-by-nc-4.0")
        : eq(creatorMarketplaceResources.license, "cc-by-nc-4.0"),
    );
  }
  if (input.origin) {
    filters.push(eq(creatorMarketplaceResources.provenanceOrigin, input.origin));
  }
  if (input.tag) {
    filters.push(
      sql`${creatorMarketplaceResources.tags} @> ${JSON.stringify([input.tag])}::jsonb`,
    );
  }
}

export function mapStoredRow(row: {
  id: string;
  publisherId: string;
  publisherName: string | null;
  publisherAvatar: string | null;
  manifest: CreatorMarketplaceResourceStoredRow["manifest"];
  manifestHash: string;
  manifestByteSize: number;
  createdAt: Date;
  updatedAt: Date;
  relevanceScore?: number;
  sortValue?: number;
}): CreatorMarketplaceResourceStoredRow {
  return row;
}

export function mapLifecycleStoredRow(row: {
  id: string;
  publisherId: string;
  publisherName: string | null;
  publisherAvatar: string | null;
  manifest: CreatorMarketplaceResourceStoredRow["manifest"];
  manifestHash: string;
  manifestByteSize: number;
  releaseOrdinal: number;
  delistedAt: Date | null;
  packageState: string;
  packageRevision: number;
  packageHiddenAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  relevanceScore?: number;
  sortValue?: number;
}): CreatorMarketplaceLifecycleStoredRow {
  if (row.packageState !== "active" && row.packageState !== "hidden") {
    throw new Error("creator_marketplace_package_moderation_state_invalid");
  }
  return {
    ...row,
    packageState: row.packageState,
    hidden: row.packageState === "hidden",
  };
}

export function creatorMarketplaceReleaseLockKey(
  publisherId: string,
  packageId: string,
): string {
  return `${CREATOR_MARKETPLACE_RELEASE_LOCK_NAMESPACE}`
    + `${publisherId.length}:${publisherId}`
    + `${packageId.length}:${packageId}`;
}

export function buildMarketplaceSearchSqlCondition(rawSearch: string): SQL | null {
  const trimmed = rawSearch.trim();
  if (!trimmed) return null;

  const parsed = parseMarketplaceSearchTokens(trimmed);
  if (parsed.includeTokens.length === 0 && parsed.excludeTokens.length === 0) {
    const fallbackPattern = `%${escapeLikePattern(trimmed)}%`;
    return sql`${creatorMarketplaceResources.searchText} LIKE lower(${fallbackPattern}) ESCAPE '\\'`;
  }

  const clauses: SQL[] = [];
  for (const token of parsed.includeTokens.slice(0, 6)) {
    const variants = expandMarketplaceSearchToken(token).slice(0, 6);
    const tokenLikes = variants.map((variant) => {
      const pattern = `%${escapeLikePattern(variant)}%`;
      return sql`${creatorMarketplaceResources.searchText} LIKE lower(${pattern}) ESCAPE '\\'`;
    });
    if (tokenLikes.length === 1) clauses.push(tokenLikes[0]!);
    else if (tokenLikes.length > 1) clauses.push(or(...tokenLikes)!);
  }

  for (const excluded of parsed.excludeTokens.slice(0, 5)) {
    for (const variant of expandMarketplaceSearchToken(excluded).slice(0, 4)) {
      const pattern = `%${escapeLikePattern(variant)}%`;
      clauses.push(not(sql`${creatorMarketplaceResources.searchText} LIKE lower(${pattern}) ESCAPE '\\'`));
    }
  }

  if (clauses.length === 0) return null;
  return clauses.length === 1 ? clauses[0]! : and(...clauses)!;
}
