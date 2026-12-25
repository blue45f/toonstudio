/// <reference types="node" />

import { createHash } from "node:crypto";

import { creatorMarketplaceStudioPackId } from "../../apps/web/src/shared/lib/creator-marketplace-package-identity";
import {
  CreatorMarketplaceAcquisitionTargetSchema,
  CreatorMarketplaceCloudLibraryPageSchema,
} from "../../packages/contracts/src/creator-marketplace-cloud-library-contract";
import {
  canonicalizeCreatorMarketplaceJson,
  creatorMarketplaceJsonByteSize,
  CreatorMarketplaceResourceHistoryPageSchema,
  CreatorMarketplaceResourceListPageSchema,
  CreatorMarketplaceResourceRecordSchema,
  type CreatorMarketplaceResourceRecord,
} from "../../packages/contracts/src/creator-marketplace-resource-contract";
import { CreatorMarketplaceSocialPageSchema } from "../../packages/contracts/src/creator-marketplace-social-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "../../packages/contracts/src/creator-marketplace-starter-catalog";
import { EMPTY_CREATOR_ROLE_WORKSPACE_PREFERENCE, type CreatorRoleWorkspaceSnapshot } from "../../packages/contracts/src/creator-role-workspace-contract";

import type { ProductionPersonalInboxResponse } from "../../apps/web/src/domains/creator/production-hub/production-api";
import type { MeProfile } from "../../apps/web/src/platform/me-client";
import type { MembershipBillingModeView, MembershipOverview, WalletBalanceView } from "../../apps/web/src/platform/membership-wallet-client";
import type { HydratePayload } from "../../apps/web/src/shared/lib/store-types";
import type {
  BrowserContext,
  Request as BrowserRequest,
  Response as BrowserResponse,
  Route,
} from "@playwright/test";
import type { MarketplaceCommerceQuote, CommercePublicConfig } from "@toonstudio/contracts/commerce";

const FIXTURE_TIME = "2026-12-01T00:00:00.000Z";
const RESOURCE_BASE = "/api/creator/marketplace/resources";
const LIBRARY_BASE = "/api/creator/marketplace/library";
const PAGE_SIZE = 12;
const EMPTY_READER_LIBRARY: HydratePayload = {
  ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [],
};
const EMPTY_PRODUCTION_INBOX: ProductionPersonalInboxResponse = {
  items: [],
  counts: { dueToday: 0, inProgress: 0, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 },
};
const SORTS = new Set([
  "newest", "relevance", "nameAsc", "nameDesc",
  "priceAsc", "priceDesc", "reviewCount", "helpfulCount",
]);

export interface MarketCartRecords {
  readonly items: readonly CreatorMarketplaceResourceRecord[];
  readonly oldRelease: CreatorMarketplaceResourceRecord;
  readonly currentHead: CreatorMarketplaceResourceRecord;
}

export interface MarketCartFixtureRequest {
  readonly requestId: string;
  readonly method: string;
  readonly url: string;
  readonly pathname: string;
  readonly userId: string | null;
  status: number | null;
  injectedFailure: "detail-status" | "quote-status" | "quote-override" | "account-change-abort" | null;
  reason: string | null;
  held: boolean;
  responseObserved: boolean;
  readonly expectedEvents: string[];
}

function fixtureId(index: number): string {
  return "6ca47000-0000-4000-8000-" + String(index).padStart(12, "0");
}

/** 공식 팔레트 payload만 재사용한다. 가격·반응·계정은 운영값이 아닌 고정 검증 데이터다. */
export function createMarketCartRecords(): MarketCartRecords {
  const candidate = CREATOR_MARKETPLACE_STARTER_RECORDS.find(
    (record) => record.packageId === "official/palette/pastel-romance-fantasy",
  );
  if (!candidate) throw new Error("브라우저 검증에 필요한 공식 팔레트가 없습니다.");
  const starter = candidate;

  function record(index: number, version = "1.0.0", packageIndex = index): CreatorMarketplaceResourceRecord {
    const firstNames = ["무료 파스텔 팔레트", "도움 반응 팔레트", "인기 색감 팔레트"];
    const name = firstNames[packageIndex - 1] ?? ("색상 검토 팔레트 " + String(packageIndex).padStart(2, "0"));
    const manifest = {
      schemaVersion: 1 as const,
      packageId: "fixture/palette/catalog-" + String(packageIndex).padStart(2, "0"),
      name,
      description: "실제 브라우저 검증 전용 팔레트입니다. 로그인·구매·도움 반응은 고정 예시 데이터입니다.",
      kind: "palette" as const,
      resourceVersion: version,
      minimumStudioVersion: starter.minimumStudioVersion,
      tags: ["팔레트", "브라우저검증"],
      license: starter.license,
      attributionText: starter.attributionText,
      containsAi: starter.containsAi,
      provenance: structuredClone(starter.provenance),
      compatibility: { engines: ["canvas2d" as const] },
      entries: structuredClone(starter.entries),
    };
    const hashed = { ...manifest, rightsConfirmed: true };
    return CreatorMarketplaceResourceRecordSchema.parse({
      ...manifest,
      id: fixtureId(index),
      manifestHash: createHash("sha256").update(canonicalizeCreatorMarketplaceJson(hashed)).digest("hex"),
      manifestByteSize: creatorMarketplaceJsonByteSize(hashed),
      publisher: { ...starter.publisher, avatar: null },
      createdAt: FIXTURE_TIME,
      updatedAt: FIXTURE_TIME,
      isOwner: false,
      access: "free",
      catalog: {
        priceKrw: [0, 4_900, 12_900][packageIndex - 1] ?? 0,
        reviewCount: [0, 4, 123][packageIndex - 1] ?? 0,
        helpfulCount: [0, 9, 345][packageIndex - 1] ?? 0,
      },
    });
  }

  const items = Array.from({ length: 25 }, (_, index) => record(index + 1));
  const oldRelease = items[0];
  if (!oldRelease) throw new Error("검증 팔레트 목록이 비어 있습니다.");
  return { items, oldRelease, currentHead: record(26, "2.0.0", 1) };
}

const COMMERCE_CONFIG: CommercePublicConfig = {
  operationMode: "paid",
  provider: "mock",
  providerMode: "mock",
  checkoutEnabled: true,
  disabledReason: null,
  clientKey: null,
  currency: "KRW",
  paymentMethods: ["card"],
  defaultMarketPriceKrw: 4_900,
  policyNotice: "브라우저 검증용 고정 예시입니다. 실제 주문·결제 요청은 차단됩니다.",
  termsVersion: "browser-fixture",
};

const FIXTURE_BILLING_MODE: MembershipBillingModeView = {
  paidOperationsEnabled: true, mode: "paid-credit-active",
  subscriptionsEnabled: true, creditPurchasesEnabled: true, krwPerCredit: 10,
  activityRewardExpiryDays: 30, monthlyActivityCreditPoolCap: 1000,
  creditPacks: [], subscriptionPlans: [], activityCreditRewards: [],
};

function fixtureMembershipOverview(userId: string): MembershipOverview {
  // Distinct, insufficient balances make stale cross-account wallet UI observable
  // without allowing any real payment or purchase in this read-only fixture.
  const available = userId.endsWith("000000000002") ? 240 : 120;
  const balance = (amount: number): WalletBalanceView => ({
    available: amount, reserved: 0, lifetimeGranted: amount, lifetimeSpent: 0,
    bySource: amount ? { fixture: amount } : {},
  });
  return {
    membership: { planId: "free", plan: { id: "free", label: "검증용 무료", description: "브라우저 검증", entitlements: {} }, grants: [] },
    economy: { mode: "dual-wallet-beta", paymentsEnabled: true, studioCreditsEnabled: true,
      membershipCreditsEnabled: true, creditPurchasesEnabled: true, publicAsset: "reward_point",
      pointExpiryDays: null, purchasedCreditExpiryDays: null, fairUseLimitsApplyDuringBeta: true },
    wallet: { points: balance(0), studioCredits: balance(available) },
    creditCycle: { monthlyIncluded: 1000, dailyLimit: 1000, spentToday: 0, remainingToday: 1000,
      monthlyResetsAt: "2027-01-01T00:00:00.000Z", dailyResetsAt: "2026-12-02T00:00:00.000Z" },
    levels: { creatorLevel: "fixture", trustLevel: "fixture", sellerLevel: "fixture", trustScore: 0, updatedAt: FIXTURE_TIME },
    creatorProgress: { metrics: { verifiedCreator: false, publishedWorks: 0, activityPoints: 0 },
      automaticLevel: "fixture", effectiveLevel: "fixture", manuallyManaged: false },
    recentLedger: [],
  };
}

function loopbackOrigin(value: string): string {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)
    || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("마켓 브라우저 검증에는 경로·인증정보 없는 loopback origin만 사용할 수 있습니다.");
  }
  return url.origin;
}

function deferred() {
  let resolve: () => void = () => { throw new Error("대기 제어기가 초기화되지 않았습니다."); };
  const promise = new Promise<void>((finish) => { resolve = finish; });
  return { promise, resolve };
}

interface QuoteHold {
  readonly started: ReturnType<typeof deferred>;
  readonly gate: ReturnType<typeof deferred>;
  readonly done: ReturnType<typeof deferred>;
  request: BrowserRequest | null;
}

function comparison(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** 브라우저 UI와 실제 클라이언트는 유지하고 loopback의 명시한 GET 응답만 대체한다. */
export async function installMarketCartApi(
  context: BrowserContext,
  origin: string,
  records: MarketCartRecords = createMarketCartRecords(),
) {
  const allowedOrigin = loopbackOrigin(origin);
  const byId = new Map<string, CreatorMarketplaceResourceRecord>(
    [...records.items, records.currentHead].map((record) => [record.id, CreatorMarketplaceResourceRecordSchema.parse(record)]),
  );
  const requests: MarketCartFixtureRequest[] = [];
  const unexpectedRequests: MarketCartFixtureRequest[] = [];
  const expectedFailures: MarketCartFixtureRequest[] = [];
  const requestEntries = new WeakMap<BrowserRequest, MarketCartFixtureRequest>();
  const heads = new Map<string, string>();
  const detailStatuses = new Map<string, number>();
  const quoteStatuses = new Map<string, number>();
  const quoteOverrides = new Map<string, Readonly<Record<string, unknown>>>();
  const quoteHolds = new Map<string, QuoteHold>();
  let userId: string | null = null;
  let disposed = false;
  let contextClosed = false;
  context.once("close", () => { contextClosed = true; });

  function requireRecord(id: string): CreatorMarketplaceResourceRecord {
    const record = byId.get(id);
    if (!record) throw new Error("등록되지 않은 검증 릴리스입니다: " + id);
    return record;
  }

  function expectEvent(entry: MarketCartFixtureRequest, event: string): void {
    if (!expectedFailures.includes(entry)) expectedFailures.push(entry);
    if (!entry.expectedEvents.includes(event)) entry.expectedEvents.push(event);
  }

  function isExpectedResponse(response: BrowserResponse): boolean {
    const entry = requestEntries.get(response.request());
    if (!entry || (entry.injectedFailure !== "detail-status" && entry.injectedFailure !== "quote-status")
      || entry.status === null || entry.status < 400
      || response.status() !== entry.status || response.url() !== entry.url) return false;
    entry.responseObserved = true;
    expectEvent(entry, "http-response");
    return true;
  }

  function isExpectedRequestFailure(request: BrowserRequest): boolean {
    const entry = requestEntries.get(request);
    const failure = request.failure()?.errorText ?? "";
    if (!entry || !entry.held || entry.userId === userId
      || !/(?:net::ERR_ABORTED|AbortError|NS_BINDING_ABORTED)/u.test(failure)) return false;
    entry.injectedFailure = "account-change-abort";
    entry.reason = failure;
    entry.status = null;
    expectEvent(entry, "request-aborted");
    return true;
  }

  function isExpectedConsole(text: string, url: string): boolean {
    const match = /^Failed to load resource: the server responded with a status of (\d{3})(?:\s|$)/u.exec(text);
    if (!match) return false;
    const status = Number(match[1]);
    const entry = expectedFailures.find((candidate) =>
      (candidate.injectedFailure === "detail-status" || candidate.injectedFailure === "quote-status")
      && candidate.responseObserved && candidate.url === url && candidate.status === status);
    if (!entry) return false;
    expectEvent(entry, "console-http-error");
    return true;
  }

  function quote(record: CreatorMarketplaceResourceRecord): MarketplaceCommerceQuote {
    const amount = record.catalog?.priceKrw ?? 0;
    return {
      resourceId: record.id,
      productId: record.publisher.id + "/" + record.packageId,
      productType: "market-resource",
      productName: record.name,
      operationMode: "paid",
      checkoutRequired: amount > 0,
      alreadyEntitled: false,
      amount,
      currency: "KRW",
      provider: "mock",
      providerMode: "mock",
      checkoutEnabled: true,
      disabledReason: null,
      paymentMethods: ["card"],
      policyNotice: COMMERCE_CONFIG.policyNotice,
    };
  }

  function list(url: URL) {
    const sort = url.searchParams.get("sort") ?? "newest";
    const search = (url.searchParams.get("search") ?? "").toLowerCase();
    if (!SORTS.has(sort) || (sort === "relevance" && !search)) throw new Error("지원하지 않는 검증 정렬입니다.");
    const cursor = url.searchParams.get("cursor");
    const prefix = "market_" + sort + "_";
    if (cursor !== null && (!cursor.startsWith(prefix) || !/^\d+$/u.test(cursor.slice(prefix.length)))) {
      throw new Error("이전 정렬의 커서를 재사용했습니다.");
    }
    const offset = cursor === null ? 0 : Number(cursor.slice(prefix.length));
    const requestedLimit = Number(url.searchParams.get("limit") ?? PAGE_SIZE);
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(requestedLimit) || requestedLimit < 1) {
      throw new Error("검증 목록의 페이지 조건이 잘못되었습니다.");
    }
    const limit = Math.min(PAGE_SIZE, requestedLimit);
    const items = records.items.filter((record) => {
      const kind = url.searchParams.get("kind");
      const license = url.searchParams.get("license");
      const publisher = url.searchParams.get("publisher");
      const tag = url.searchParams.get("tag");
      const engine = url.searchParams.get("engine");
      const containsAi = url.searchParams.get("containsAi");
      const provenance = url.searchParams.get("origin");
      return (!kind || record.kind === kind)
        && (!license || record.license === license)
        && (!publisher || record.publisher.id === publisher)
        && (!tag || record.tags.includes(tag))
        && (!engine || record.compatibility.engines.some((item) => item === engine))
        && (!containsAi || String(record.containsAi) === containsAi)
        && (!provenance || record.provenance.origin === provenance)
        && (!search || (record.name + " " + record.description + " " + record.tags.join(" ")).toLowerCase().includes(search));
    }).sort((left, right) => {
      if (sort === "helpfulCount") return (right.catalog?.helpfulCount ?? 0) - (left.catalog?.helpfulCount ?? 0) || comparison(left.id, right.id);
      if (sort === "reviewCount") return (right.catalog?.reviewCount ?? 0) - (left.catalog?.reviewCount ?? 0) || comparison(left.id, right.id);
      if (sort === "priceAsc" || sort === "priceDesc") {
        const order = (left.catalog?.priceKrw ?? 0) - (right.catalog?.priceKrw ?? 0);
        return (sort === "priceAsc" ? order : -order) || comparison(left.id, right.id);
      }
      if (sort === "nameAsc" || sort === "nameDesc") {
        const order = comparison(left.name, right.name);
        return (sort === "nameAsc" ? order : -order) || comparison(left.id, right.id);
      }
      return comparison(left.id, right.id);
    });
    const hasMore = offset + limit < items.length;
    return CreatorMarketplaceResourceListPageSchema.parse({
      items: items.slice(offset, offset + limit), limit, hasMore,
      nextCursor: hasMore ? prefix + String(offset + limit) : null,
    });
  }

  function history(record: CreatorMarketplaceResourceRecord, url: URL) {
    const head = requireRecord(heads.get(record.id) ?? record.id);
    const family = head.id === record.id ? [record] : [head, record];
    return CreatorMarketplaceResourceHistoryPageSchema.parse({
      packageId: record.packageId,
      anchor: { id: record.id, resourceVersion: record.resourceVersion, listed: true },
      items: family.map((item, index) => ({
        id: item.id, releaseOrdinal: family.length - index,
        name: item.name, resourceVersion: item.resourceVersion,
        minimumStudioVersion: item.minimumStudioVersion,
        manifestHash: item.manifestHash, createdAt: item.createdAt,
        selected: item.id === record.id,
      })),
      limit: Number(url.searchParams.get("limit") ?? 12), hasMore: false, nextCursor: null,
    });
  }

  function social(record: CreatorMarketplaceResourceRecord, authenticated: boolean) {
    return CreatorMarketplaceSocialPageSchema.parse({
      resourceId: record.id, publisherId: record.publisher.id,
      packageId: record.packageId, resourceVersion: record.resourceVersion,
      comments: [], reviews: [],
      stats: { average: 0, totalCount: 0, recommendPercentage: 0, distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 } },
      viewer: {
        authenticated, libraryMembership: "none", studioVerificationSupported: true,
        studioInstallVerified: false, canComment: authenticated, canReview: false,
        reviewQualification: "none", reviewRequirement: authenticated ? "add-to-library" : "login",
        myReviewId: null,
      },
      totalCommentCount: 0, generatedAt: FIXTURE_TIME, truncated: { comments: false, reviews: false },
    });
  }

  async function respond(route: Route, entry: MarketCartFixtureRequest, body: unknown, status = 200) {
    entry.status = status;
    await route.fulfill({
      status, contentType: "application/json",
      headers: { "Cache-Control": "no-store", "X-Market-Browser-Fixture": entry.requestId },
      body: JSON.stringify(body),
    });
  }

  async function rejectUnexpected(route: Route, entry: MarketCartFixtureRequest, reason: string, status: number) {
    entry.reason = reason;
    unexpectedRequests.push(entry);
    await respond(route, entry, { error: reason, fixture: true }, status);
  }

  async function handler(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
    const safeMethod = request.method() === "GET" || request.method() === "HEAD";
    if (url.origin === allowedOrigin && !isApi && safeMethod) {
      await route.continue();
      return;
    }
    const entry: MarketCartFixtureRequest = {
      requestId: "market-fixture-" + String(requests.length + 1).padStart(4, "0"),
      method: request.method(), url: url.href, pathname: url.pathname, userId,
      status: null, injectedFailure: null, reason: null, held: false,
      responseObserved: false, expectedEvents: [],
    };
    requests.push(entry);
    requestEntries.set(request, entry);
    let activeHold: QuoteHold | null = null;
    try {
      if (url.origin !== allowedOrigin) {
        await rejectUnexpected(route, entry, "외부 origin 요청을 차단했습니다.", 503);
        return;
      }
      if (request.method() !== "GET") {
        await rejectUnexpected(route, entry, "예상하지 않은 API 또는 쓰기 요청을 차단했습니다.", 405);
        return;
      }
      if (url.pathname === "/api/auth/session") {
        await respond(route, entry, {
          authenticated: entry.userId !== null,
          user: entry.userId === null ? null : { id: entry.userId, name: "브라우저 검증 계정", email: null, image: null, role: "user" },
        });
        return;
      }
      if (url.pathname === "/api/me" || url.pathname === "/api/production/inbox") {
        if (entry.userId === null) {
          await rejectUnexpected(route, entry, "비로그인 상태의 계정 전용 읽기 요청입니다.", 503);
          return;
        }
        // 실제 AppShell의 서재·알림 읽기만 제공한다. 병합·저장 요청은 위의 쓰기 차단을 따른다.
        const profile: Pick<MeProfile, "id" | "name" | "image" | "avatar" | "email" | "bio"> = {
          id: entry.userId, name: "브라우저 검증 계정", image: null, avatar: null, email: null, bio: null,
        };
        await respond(route, entry, url.pathname === "/api/me"
          ? { ...EMPTY_READER_LIBRARY, profile }
          : EMPTY_PRODUCTION_INBOX);
        return;
      }
      if (url.pathname === "/api/creator/role-workspaces/draft" || url.pathname === "/api/creator/role-workspaces/global") {
        if (entry.userId === null) {
          await rejectUnexpected(route, entry, "비로그인 상태의 직무 작업 설정 요청입니다.", 503);
          return;
        }
        const snapshot: Omit<CreatorRoleWorkspaceSnapshot, "source"> = {
          projectKey: url.pathname.endsWith("/global") ? "global" : "draft",
          revision: 0, document: EMPTY_CREATOR_ROLE_WORKSPACE_PREFERENCE, updatedAt: null,
        };
        await respond(route, entry, snapshot);
        return;
      }
      if (url.pathname === "/api/health/live" || url.pathname === "/api/health/ready") {
        await respond(route, entry, { status: url.pathname.endsWith("/ready") ? "ready" : "ok" });
        return;
      }
      if (url.pathname === "/api/health/capabilities") {
        await respond(route, entry, {
          status: "available", incidentId: null, retryAfterSeconds: null, checkedAt: new Date().toISOString(),
          capabilities: {
            publicCatalog: "available", authSession: "available", communityRead: "available",
            communityWrite: "available", marketplaceRead: "available", studioLocalEditing: "available",
            studioProjectRead: "available", studioCloudSave: "available", realtimeCollaboration: "available",
            publishing: "available", serverAi: "available",
          },
        });
        return;
      }
      if (url.pathname === "/api/membership/overview" || url.pathname === "/api/membership/billing-mode") {
        if (entry.userId === null) {
          await rejectUnexpected(route, entry, "비로그인 상태의 지갑 조회 요청입니다.", 503);
          return;
        }
        await respond(route, entry, url.pathname.endsWith("/overview")
          ? fixtureMembershipOverview(entry.userId) : FIXTURE_BILLING_MODE);
        return;
      }
      if (url.pathname === "/api/commerce/config") {
        await respond(route, entry, COMMERCE_CONFIG);
        return;
      }
      if (url.pathname === RESOURCE_BASE) {
        await respond(route, entry, list(url));
        return;
      }
      if (url.pathname === LIBRARY_BASE) {
        await respond(route, entry, CreatorMarketplaceCloudLibraryPageSchema.parse({
          items: [], limit: Number(url.searchParams.get("limit") ?? 50), hasMore: false, nextCursor: null,
        }));
        return;
      }
      const quoteMatch = /^\/api\/commerce\/market\/([^/]+)\/quote$/u.exec(url.pathname);
      if (quoteMatch?.[1]) {
        const record = requireRecord(decodeURIComponent(quoteMatch[1]));
        // 지연 응답도 요청 당시 가격·권한을 유지해야 이전 계정 응답 무효화를 검사할 수 있다.
        const payload = { ...quote(record), ...quoteOverrides.get(record.id) };
        const overridden = quoteOverrides.has(record.id);
        const status = quoteStatuses.get(record.id) ?? 200;
        const hold = quoteHolds.get(record.id);
        if (hold && hold.request === null) {
          activeHold = hold;
          hold.request = request;
          entry.held = true;
          hold.started.resolve();
          await hold.gate.promise;
          if (isExpectedRequestFailure(request)) return;
        }
        if (status !== 200) {
          entry.injectedFailure = "quote-status";
          entry.reason = "검증에서 지정한 견적 응답 HTTP " + String(status);
          expectEvent(entry, "injected-http-status");
          await respond(route, entry, { error: "검증용 견적 조회 실패", fixture: true }, status);
          return;
        }
        if (overridden) {
          entry.injectedFailure = "quote-override";
          entry.reason = "검증에서 명시적으로 지정한 견적 응답";
          expectEvent(entry, "injected-payload");
        }
        await respond(route, entry, payload);
        return;
      }
      const targetPrefix = LIBRARY_BASE + "/acquisition-target/";
      if (url.pathname.startsWith(targetPrefix)) {
        const source = requireRecord(decodeURIComponent(url.pathname.slice(targetPrefix.length)));
        const head = requireRecord(heads.get(source.id) ?? source.id);
        await respond(route, entry, CreatorMarketplaceAcquisitionTargetSchema.parse({
          state: "available", requestReleaseId: source.id, publisherId: source.publisher.id,
          packageId: source.packageId, kind: source.kind, logicalPackId: creatorMarketplaceStudioPackId(source),
          currentHead: { id: head.id, resourceVersion: head.resourceVersion },
        }));
        return;
      }
      const historyPrefix = RESOURCE_BASE + "/history/";
      if (url.pathname.startsWith(historyPrefix)) {
        await respond(route, entry, history(requireRecord(decodeURIComponent(url.pathname.slice(historyPrefix.length))), url));
        return;
      }
      const resourceMatch = /^\/api\/creator\/marketplace\/resources\/([^/]+)(\/social)?$/u.exec(url.pathname);
      if (resourceMatch?.[1]) {
        const record = requireRecord(decodeURIComponent(resourceMatch[1]));
        if (resourceMatch[2] === "/social") {
          await respond(route, entry, social(record, entry.userId !== null));
          return;
        }
        const status = detailStatuses.get(record.id) ?? 200;
        if (status !== 200) {
          entry.injectedFailure = "detail-status";
          entry.reason = "검증에서 지정한 상세 응답 HTTP " + String(status);
          expectEvent(entry, "injected-http-status");
          await respond(route, entry, { error: "검증용 소재 조회 실패", fixture: true }, status);
        } else {
          await respond(route, entry, record);
        }
        return;
      }
      await rejectUnexpected(route, entry, "등록되지 않은 API 요청입니다.", 503);
    } catch (error) {
      if (!disposed && !isExpectedRequestFailure(request)) {
        entry.reason = error instanceof Error ? error.message : String(error);
        if (!unexpectedRequests.includes(entry)) unexpectedRequests.push(entry);
        if (entry.status === null) await respond(route, entry, { error: "검증 fixture 처리 실패", fixture: true }, 503);
      }
    } finally {
      activeHold?.done.resolve();
    }
  }

  await context.route("**/*", handler);
  return {
    requests, unexpectedRequests, expectedFailures,
    isExpectedResponse, isExpectedRequestFailure, isExpectedConsole,
    setUser(next: string | null): void {
      if (next !== null && (!next.trim() || next.length > 512)) throw new Error("검증 계정 ID가 잘못되었습니다.");
      userId = next;
    },
    setQuote(id: string, patch: Readonly<Record<string, unknown>>): void {
      requireRecord(id);
      if (Object.keys(patch).length === 0) quoteOverrides.delete(id);
      else quoteOverrides.set(id, { ...patch });
    },
    setQuoteStatus(id: string, status: number): void {
      requireRecord(id);
      if (status !== 200 && (!Number.isInteger(status) || status < 400 || status > 599)) {
        throw new Error("검증 견적 응답은 200 또는 400~599 상태만 지정할 수 있습니다.");
      }
      if (status === 200) quoteStatuses.delete(id);
      else quoteStatuses.set(id, status);
    },
    setDetailStatus(id: string, status: number): void {
      requireRecord(id);
      if (status !== 200 && (!Number.isInteger(status) || status < 400 || status > 599)) {
        throw new Error("검증 상세 응답은 200 또는 400~599 상태만 지정할 수 있습니다.");
      }
      if (status === 200) detailStatuses.delete(id);
      else detailStatuses.set(id, status);
    },
    setHead(oldId: string, newId: string): void {
      const source = requireRecord(oldId);
      const target = requireRecord(newId);
      if (source.packageId !== target.packageId || source.publisher.id !== target.publisher.id || source.kind !== target.kind) {
        throw new Error("현재 head는 같은 제작자·패키지·종류의 릴리스여야 합니다.");
      }
      heads.set(oldId, newId);
    },
    holdQuote(id: string) {
      requireRecord(id);
      if (quoteHolds.has(id)) throw new Error("같은 견적의 지연 응답을 중복 등록할 수 없습니다.");
      const hold: QuoteHold = { started: deferred(), gate: deferred(), done: deferred(), request: null };
      quoteHolds.set(id, hold);
      return {
        started: hold.started.promise,
        async release(): Promise<void> {
          hold.gate.resolve();
          if (hold.request !== null) await hold.done.promise;
          if (quoteHolds.get(id) === hold) quoteHolds.delete(id);
        },
      };
    },
    async dispose(): Promise<void> {
      disposed = true;
      for (const hold of quoteHolds.values()) hold.gate.resolve();
      await Promise.all([...quoteHolds.values()].filter((hold) => hold.request !== null).map((hold) => hold.done.promise));
      quoteHolds.clear();
      if (!contextClosed) await context.unroute("**/*", handler);
    },
  };
}
