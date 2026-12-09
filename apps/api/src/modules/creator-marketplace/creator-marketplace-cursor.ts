import { BadRequestException } from "@nestjs/common";

import {
  CREATOR_MARKETPLACE_RESOURCE_CURSOR_MAX_CHARACTERS,
  type CreatorMarketplaceResourceEngine,
  type CreatorMarketplaceResourceProvenanceOrigin,
  type CreatorMarketplaceResourceSort,
} from "@toonstudio/contracts/creator-marketplace-resource-contract";

import { sha256, type CreatorMarketplaceListCandidate } from "./creator-marketplace-list-helpers";
import { isCreatorMarketplaceCatalogSort } from "@toonstudio/contracts/creator-marketplace-resource-sorting";
import { requireCreatorMarketplaceCatalogValue } from "./creator-marketplace-catalog-order";
import {
  creatorMarketplaceNameKey,
  isCreatorMarketplaceNameSort,
  type CreatorMarketplaceNameSort,
} from "./creator-marketplace-name-order";
import type {
  CreatorMarketplaceResourceCursor,
  CreatorMarketplaceResourceStoredRow,
} from "./creator-marketplace.repository-contract";

interface CreatorMarketplaceCursorQuery {
  scope: "owned-heads" | "public-heads";
  sort: CreatorMarketplaceResourceSort;
  publisherId?: string;
  search?: string;
  tag?: string;
  kind?: string;
  license?: string;
  containsAi?: boolean;
  engine?: CreatorMarketplaceResourceEngine;
  commercial?: boolean;
  origin?: CreatorMarketplaceResourceProvenanceOrigin;
  pricePolicyKey?: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const HASH_PATTERN = /^[0-9a-f]{64}$/u;
const NAME_HEADER_BYTES = 58;
// 관련도 SQL은 integer CASE 합이므로 잘못된 바인드가 DB 오류로 넘어가지 않게 한다.
const MAX_RELEVANCE_CURSOR_SCORE = 2_147_483_647;

export function cursorQueryHash(query: CreatorMarketplaceCursorQuery): string {
  const extraFacets =
    query.containsAi !== undefined
    || query.engine !== undefined
    || query.commercial !== undefined
    || query.origin !== undefined
      ? {
          containsAi: query.containsAi ?? null,
          engine: query.engine ?? null,
          commercial: query.commercial ?? null,
          origin: query.origin ?? null,
        }
      : {};
  return sha256(JSON.stringify({
    scope: query.scope,
    sort: query.sort,
    publisherId: query.publisherId ?? null,
    search: query.search ?? null,
    tag: query.tag ?? null,
    kind: query.kind ?? null,
    license: query.license ?? null,
    ...extraFacets,
    ...(query.pricePolicyKey === undefined ? {} : { pricePolicyKey: query.pricePolicyKey }),
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readNameCursor(
  decoded: Buffer,
  expectedSort: CreatorMarketplaceResourceSort,
  expectedQueryHash: string,
): CreatorMarketplaceResourceCursor {
  if (!isCreatorMarketplaceNameSort(expectedSort) || decoded.byteLength <= NAME_HEADER_BYTES) {
    throw new Error("cursor_name_shape");
  }
  const direction = expectedSort === "nameAsc" ? 1 : 2;
  if (decoded[1] !== direction || decoded.subarray(2, 34).toString("hex") !== expectedQueryHash) {
    throw new Error("cursor_name_query");
  }
  const hexId = decoded.subarray(34, 50).toString("hex");
  const id = [
    hexId.slice(0, 8), hexId.slice(8, 12), hexId.slice(12, 16),
    hexId.slice(16, 20), hexId.slice(20),
  ].join("-");
  const timestamp = decoded.readDoubleBE(50);
  const createdAt = new Date(timestamp);
  const nameBytes = decoded.subarray(NAME_HEADER_BYTES);
  const nameKey = nameBytes.toString("utf8");
  if (
    !UUID_PATTERN.test(id)
    || !Number.isSafeInteger(timestamp)
    || !Number.isFinite(createdAt.getTime())
    || nameKey.length === 0
    || nameKey.length > 80
    || nameKey.includes("\u0000")
    || nameKey !== creatorMarketplaceNameKey(nameKey)
    || !Buffer.from(nameKey, "utf8").equals(nameBytes)
  ) {
    throw new Error("cursor_name_boundary");
  }
  return { sort: expectedSort, nameKey, createdAt, id };
}

export function parseCursor(
  value: string | undefined,
  expectedSort: CreatorMarketplaceResourceSort,
  expectedQueryHash: string,
): CreatorMarketplaceResourceCursor | null {
  if (!value) return null;
  try {
    if (
      value.length > CREATOR_MARKETPLACE_RESOURCE_CURSOR_MAX_CHARACTERS
      || !/^[A-Za-z0-9_-]+$/u.test(value)
      || !HASH_PATTERN.test(expectedQueryHash)
    ) {
      throw new Error("cursor_size");
    }
    const decoded = Buffer.from(value, "base64url");
    if (decoded.toString("base64url") !== value) throw new Error("cursor_encoding");
    if (decoded[0] === 4) return readNameCursor(decoded, expectedSort, expectedQueryHash);
    const envelope: unknown = JSON.parse(decoded.toString("utf8"));
    const numericSort = isCreatorMarketplaceCatalogSort(expectedSort);
    if (
      !isRecord(envelope)
      || envelope.version !== (numericSort ? 5 : 3)
      || envelope.sort !== expectedSort
      || envelope.queryHash !== expectedQueryHash
      || typeof envelope.createdAt !== "string"
      || typeof envelope.id !== "string"
      || !UUID_PATTERN.test(envelope.id)
      || isCreatorMarketplaceNameSort(expectedSort)
    ) {
      throw new Error("cursor_shape");
    }
    const createdAt = new Date(envelope.createdAt);
    if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== envelope.createdAt) {
      throw new Error("cursor_date");
    }
    if (numericSort) {
      if (typeof envelope.sortValue !== "number" || envelope.relevanceScore !== undefined) {
        throw new Error("cursor_catalog_value");
      }
      return {
        sort: expectedSort,
        sortValue: requireCreatorMarketplaceCatalogValue(envelope.sortValue, expectedSort),
        createdAt,
        id: envelope.id,
      };
    }
    if (envelope.sortValue !== undefined) throw new Error("cursor_unexpected_catalog_value");
    if (expectedSort === "relevance") {
      if (
        typeof envelope.relevanceScore !== "number"
        || !Number.isSafeInteger(envelope.relevanceScore)
        || envelope.relevanceScore < 0
        || envelope.relevanceScore > MAX_RELEVANCE_CURSOR_SCORE
      ) {
        throw new Error("cursor_relevance_score");
      }
      return { sort: "relevance", relevanceScore: envelope.relevanceScore, createdAt, id: envelope.id };
    }
    if (envelope.relevanceScore !== undefined) throw new Error("cursor_newest_score");
    return { sort: "newest", createdAt, id: envelope.id };
  } catch {
    throw new BadRequestException({
      code: "creator_marketplace_cursor_invalid",
      message: "마켓 목록 커서가 올바르지 않아요.",
    });
  }
}

/**
 * 한글 80자도 기존 512자 URL 제한 안에 담도록 이름 커서만 이진 버전 4를 쓴다.
 * 버전(1)·방향(1)·조건 해시(32)·UUID(16)·시각(8) 뒤에 UTF-8 이름을 붙인다.
 * 최신순·관련도순의 JSON 버전 3과 조건 해시는 그대로 유지한다.
 */
function encodeNameCursor(
  name: string,
  createdAt: Date,
  id: string,
  sort: CreatorMarketplaceNameSort,
  queryHash: string,
): string {
  const nameKey = creatorMarketplaceNameKey(name);
  const nameBytes = Buffer.from(nameKey, "utf8");
  if (
    !UUID_PATTERN.test(id)
    || !HASH_PATTERN.test(queryHash)
    || !Number.isFinite(createdAt.getTime())
    || nameKey.length === 0
    || nameKey.length > 80
    || nameKey.includes("\u0000")
    || nameBytes.toString("utf8") !== nameKey
  ) {
    throw new Error("creator_marketplace_name_boundary_invalid");
  }
  const payload = Buffer.alloc(NAME_HEADER_BYTES + nameBytes.byteLength);
  payload[0] = 4;
  payload[1] = sort === "nameAsc" ? 1 : 2;
  Buffer.from(queryHash, "hex").copy(payload, 2);
  Buffer.from(id.replaceAll("-", ""), "hex").copy(payload, 34);
  payload.writeDoubleBE(createdAt.getTime(), 50);
  nameBytes.copy(payload, NAME_HEADER_BYTES);
  const value = payload.toString("base64url");
  if (value.length > CREATOR_MARKETPLACE_RESOURCE_CURSOR_MAX_CHARACTERS) {
    throw new Error("creator_marketplace_cursor_size");
  }
  return value;
}

function encodeBoundary(
  name: string,
  createdAt: Date,
  id: string,
  relevanceScore: number | undefined,
  sortValue: number | undefined,
  sort: CreatorMarketplaceResourceSort,
  queryHash: string,
): string {
  if (isCreatorMarketplaceNameSort(sort)) {
    return encodeNameCursor(name, createdAt, id, sort, queryHash);
  }
  if (isCreatorMarketplaceCatalogSort(sort)) {
    return Buffer.from(JSON.stringify({
      version: 5, sort, queryHash, createdAt: createdAt.toISOString(), id,
      sortValue: requireCreatorMarketplaceCatalogValue(sortValue, sort),
    }), "utf8").toString("base64url");
  }
  if (
    sort === "relevance"
    && (typeof relevanceScore !== "number" || !Number.isSafeInteger(relevanceScore)
      || relevanceScore < 0 || relevanceScore > MAX_RELEVANCE_CURSOR_SCORE)
  ) {
    throw new Error("creator_marketplace_relevance_score_missing");
  }
  return Buffer.from(JSON.stringify({
    version: 3,
    sort,
    queryHash,
    createdAt: createdAt.toISOString(),
    id,
    ...(sort === "relevance" ? { relevanceScore } : {}),
  }), "utf8").toString("base64url");
}

export function encodeCursor(
  row: CreatorMarketplaceResourceStoredRow,
  sort: CreatorMarketplaceResourceSort,
  queryHash: string,
): string {
  return encodeBoundary(row.manifest.name, row.createdAt, row.id, row.relevanceScore, row.sortValue, sort, queryHash);
}

export function encodeListCursor(
  candidate: CreatorMarketplaceListCandidate,
  sort: CreatorMarketplaceResourceSort,
  queryHash: string,
): string {
  return encodeBoundary(
    candidate.record.name, new Date(candidate.createdAtMs), candidate.record.id,
    candidate.relevanceScore, candidate.sortValue, sort, queryHash,
  );
}
