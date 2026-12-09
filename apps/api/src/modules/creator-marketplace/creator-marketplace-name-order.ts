import type { CreatorMarketplaceResourceSort } from "@toonstudio/contracts/creator-marketplace-resource-contract";

export type CreatorMarketplaceNameSort = Extract<
  CreatorMarketplaceResourceSort,
  "nameAsc" | "nameDesc"
>;

export function isCreatorMarketplaceNameSort(
  sort: CreatorMarketplaceResourceSort,
): sort is CreatorMarketplaceNameSort {
  return sort === "nameAsc" || sort === "nameDesc";
}

/** DB의 translate + C collation과 일치하도록 ASCII 대소문자만 접는다. */
export function creatorMarketplaceNameKey(name: string): string {
  return name.replace(/[A-Z]/gu, (character) => character.toLowerCase());
}

/** PostgreSQL UTF-8 C collation과 같은 순서. UTF-16 비교는 보조 평면 문자에서 다르다. */
export function compareCreatorMarketplaceNames(left: string, right: string): number {
  return Buffer.compare(
    Buffer.from(creatorMarketplaceNameKey(left), "utf8"),
    Buffer.from(creatorMarketplaceNameKey(right), "utf8"),
  );
}
