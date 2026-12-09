import { z } from "zod";

export const CREATOR_MARKETPLACE_RESOURCE_SORTS = [
  "newest",
  "relevance",
  "nameAsc",
  "nameDesc",
] as const;

export type CreatorMarketplaceResourceSort =
  (typeof CREATOR_MARKETPLACE_RESOURCE_SORTS)[number];

export const CreatorMarketplaceResourceSortSchema = z.enum(
  CREATOR_MARKETPLACE_RESOURCE_SORTS,
);
