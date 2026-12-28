import { describe, expect, it, vi } from "vitest";

import {
  PUBLIC_READ_ROUTE_POLICIES,
  classifyApiLane,
  hasExplicitPublicSharedCacheOptIn,
  isEdgeCacheablePublicRead,
} from "../edge-api-lane-router.mjs";

import {
  isPublicReadPath,
  resolveStaticPublicReadSnapshotCandidates,
  runWithStaticPublicReadFallback,
} from "./edge-public-read-fallback";

const BASE = "https://www.toonstudio.cloud";

describe("edge-public-read-fallback", () => {
  describe("isPublicReadPath", () => {
    it("allows newly Rust-native public read exact routes, trailing slashes, and /api/legal/policies prefix", () => {
      const allowedPaths = [
        "/api/fortune/characters",
        "/api/fortune/capabilities",
        "/api/fortune/capabilities/",
        "/api/fortune/calendar",
        "/api/fortune/calendar///",
        "/api/fortune/special-days",
        "/api/fortune/horoscope",
        "/api/legal/policies",
        "/api/legal/policies/",
        "/api/legal/policies/privacy-policy",
        "/api/legal/policies/terms-of-service",
        "/api/legal/policies/ko/terms-of-service",
        "/api/studio/ai/modes",
        "/api/studio-ai/openai-assist/status",
        "/api/studio/ai/free-quota-status",
        "/api/studio-ai/status",
        "/api/studio-ai/3d/smart-broker/presets",
        "/api/studio-ai/motion/capabilities",
        "/api/studio-ai/3d/status",
        "/api/studio-ai/inference/status",
        "/api/studio-ai/media/status",
        "/api/studio/ai/scheduler-status",
        "/api/studio-music/status",
        "/api/research/status",
        "/api/membership/catalog",
        "/api/membership/growth-milestones",
        "/api/membership/decorations/catalog",
        "/api/commerce/config",
        "/api/community/boards",
        "/api/community/boards/",
        "/api/community/posts",
        "/api/community/cafes",
        "/api/creator/challenges",
        "/api/creator/challenges/weekly-1",
        "/api/learning/youtube/search",
        "/api/creator/marketplace/resources",
        "/api/creator/marketplace/resources/550e8400-e29b-41d4-a716-446655440000",
        "/api/creator/marketplace/resources/550E8400-E29B-41D4-A716-446655440000",
        "/api/creator/marketplace/resources/identity/brush-pack-01",
        "/api/creator/marketplace/resources/history/brush-pack-01",
        "/api/studio-ecosystem/rbac/roles",
        "/api/studio-ecosystem/rbac/roles/",
        "/api/studio-ecosystem/cafes/posts",
        "/api/studio-ecosystem/plaza/parties",
        "/api/studio-ecosystem/plaza/trust-badges",
        "/api/studio-ecosystem/plaza/messages",
        "/api/studio-ecosystem/plaza/emotes",
        "/api/education/lti/jwks",
      ];

      for (const pathname of allowedPaths) {
        expect(isPublicReadPath(pathname), pathname).toBe(true);
      }
    });

    it("rejects private sibling paths, sensitive namespaces, and suspicious path syntax fail-closed", () => {
      const blockedPaths = [
        "/api/fortune/used",
        "/api/fortune/tarot",
        "/api/fortune/prescription",
        "/api/fortune/source/zodiac",
        "/api/fortune/today",
        "/api/fortune/capabilities/private",
        "/api/collaborations/career",
        "/api/collaborations/career/me",
        "/api/collaborations/career/activity/me",
        "/api/collaborations/career/gallery",
        "/api/collaborations/career/gallery/",
        "/api/collaborations/career/gallery/private",
        "/api/collaborations/career-confirmations",
        "/api/collaborations/teams",
        "/api/collaborations/rooms",
        "/api/admin",
        "/api/admin/workspaces/toonstudio",
        "/api/organizations",
        "/api/organizations/org-1/members",
        "/api/personal-cloud/status",
        "/api/personal-cloud/files",
        "/api/membership/operations/status",
        "/api/membership/operations/reconcile",
        "/api/studio-realtime/tickets",
        "/api/studio-ai/chat",
        "/api/studio-ai/billing",
        "/api/studio-ai/motion/catalog/balance",
        "/api/studio-ai/3d/jobs",
        "/api/studio-ai/3d/artifacts",
        "/api/studio-music/generate",
        "/api/research/brief",
        "/api/research/existence-check",
        "/api/legal/policies-admin",
        "/api/legal/policies/../admin",
        "/api/legal/policies/%2e%2e/admin",
        "/api/legal/policies/%2fadmin",
        "/api/legal/policies//privacy-policy",
        "/api/legal/policies/privacy-policy?raw=1",
        "/api/fortune/calendar?month=2026-12",
        "/api/fortune/calendar#section",
        "/api/catalog/ingest",
        "/api/ranking/personal",
        "/api/community/posts/post-1",
        "/api/community/cafes/cafe-1",
        "/api/community/boards/general",
        "/api/community/boards/../posts",
        "/api/creator/challenges/weekly-1/entries",
        "/api/creator/marketplace/resources/mine",
        "/api/creator/marketplace/resources/mine/drafts",
        "/api/creator/marketplace/resources/moderation",
        "/api/creator/marketplace/resources/moderation/queue",
        "/api/creator/marketplace/resources/res-1",
        "/api/creator/marketplace/resources/550e8400-e29b-41d4-a716-446655440000/download",
        "/api/creator/marketplace/resources/identity",
        "/api/creator/marketplace/resources/identity/a/b",
        "/api/creator/marketplace/resources/identity/..",
        "/api/creator/marketplace/resources/history",
        "/api/creator/marketplace/resources/history/a/b",
        "/api/learning/youtube/search/extra",
        "/api/studio-ecosystem/cafes/posts/post-1",
        "/api/studio-ecosystem/plaza/messages/msg-1",
        "/api/studio-ecosystem/plaza/emotes/emote-1",
        "/api/studio/ai/modes/extra",
        "/api/education/lti/jwks/extra",
        "/api/studio-ecosystem/rbac/assign",
        "/api/studio-ecosystem/rbac/roles/editor",
        "/api/studio-ecosystem/events/stream",
        ".",
        "..",
        "./api/home",
        "../api/home",
      ];

      for (const pathname of blockedPaths) {
        expect(isPublicReadPath(pathname), pathname).toBe(false);
      }
    });

    it("blocks uppercase, percent-encoded, and malformed escape bypass vectors while preserving mixed-case public slugs", () => {
      expect(isPublicReadPath("/api/titles/Webtoon-1")).toBe(true);
      const validUrl = new URL(`${BASE}/api/titles/Webtoon-1`);
      expect(
        resolveStaticPublicReadSnapshotCandidates(new Request(validUrl), validUrl),
      ).toEqual(["/data/api-read-model/titles/webtoon-1.json", "/data/titles/webtoon-1.json"]);

      const bypassVectors = [
        "/api/titles/Purchase",
        "/api/titles/%70urchase",
        "/api/titles/Entitlements",
        "/api/catalog/Personal",
        "/api/catalog/%70ersonal",
        "/api/catalog/Bookmarks",
        "/api/catalog/Admin",
        "/api/ranking/Personal",
        "/api/rankings/%70ersonal",
        "/api/creator/marketplace/resources/MINE",
        "/api/creator/marketplace/resources/%6dine",
        "/api/titles/%ZZ",
        "/api/titles/%E0%A4%A",
        "/api/catalog/%252e%252e/admin",
        "/api/titles/a%00b",
        "/api/titles/a%5cb",
        "/api/titles/a..b",
      ];

      for (const pathname of bypassVectors) {
        expect(isPublicReadPath(pathname), `isPublicReadPath(${pathname})`).toBe(false);
        const url = new URL(`${BASE}${pathname}`);
        expect(
          resolveStaticPublicReadSnapshotCandidates(new Request(url), url),
          `resolveStaticPublicReadSnapshotCandidates(${pathname})`,
        ).toEqual([]);
      }
    });

    it("stays synchronized with every non-liveness PUBLIC_READ_ROUTE_POLICIES entry in edge-api-lane-router", () => {
      const sampleForPolicy = (policy: { readonly matchType: string; readonly path: string }): string => {
        if (policy.matchType === "exact") return policy.path;
        if (policy.matchType === "prefix") return `${policy.path}/sample-item`;
        if (policy.matchType === "single-segment") return `${policy.path}/sample-key`;
        if (policy.path === "/api/ip-governance/titles/:slug/trust-seal") {
          return "/api/ip-governance/titles/sample-title/trust-seal";
        }
        if (policy.path === "/api/creator/marketplace/resources/:uuid") {
          return "/api/creator/marketplace/resources/550e8400-e29b-41d4-a716-446655440000";
        }
        if (policy.path === "/api/creator/marketplace/resources/identity/:id") {
          return "/api/creator/marketplace/resources/identity/sample-id";
        }
        if (policy.path === "/api/creator/marketplace/resources/history/:id") {
          return "/api/creator/marketplace/resources/history/sample-id";
        }
        throw new Error(`Unhandled public read route policy: ${policy.matchType} ${policy.path}`);
      };

      for (const policy of PUBLIC_READ_ROUTE_POLICIES) {
        if (policy.routeKey === "health-live") continue;
        const samplePath = sampleForPolicy(policy);
        expect(isPublicReadPath(samplePath), `isPublicReadPath(${samplePath})`).toBe(true);
        expect(classifyApiLane(new Request(`${BASE}${samplePath}`)).cacheable, samplePath).toBe(true);
      }
    });
  });

  describe("resolveStaticPublicReadSnapshotCandidates", () => {
    it("restricts static snapshots to anonymous GET/HEAD requests and respects query-string boundaries", () => {
      const homeUrl = new URL(`${BASE}/api/home`);
      expect(
        resolveStaticPublicReadSnapshotCandidates(new Request(homeUrl), homeUrl),
      ).toEqual(["/data/home.json", "/data/api-read-model/home.json"]);
      expect(
        resolveStaticPublicReadSnapshotCandidates(new Request(homeUrl, { method: "HEAD" }), homeUrl),
      ).toEqual(["/data/home.json", "/data/api-read-model/home.json"]);

      // Non-GET/HEAD and authenticated requests always fail closed
      expect(
        resolveStaticPublicReadSnapshotCandidates(new Request(homeUrl, { method: "POST" }), homeUrl),
      ).toEqual([]);
      expect(
        resolveStaticPublicReadSnapshotCandidates(
          new Request(homeUrl, { headers: { cookie: "session=member-1" } }),
          homeUrl,
        ),
      ).toEqual([]);
      expect(
        resolveStaticPublicReadSnapshotCandidates(
          new Request(homeUrl, { headers: { authorization: "Bearer secret" } }),
          homeUrl,
        ),
      ).toEqual([]);

      // Query parameters on queryless snapshot routes return empty so filtered semantics are never masked
      const queriedHome = new URL(`${BASE}/api/home?tab=recent`);
      expect(
        resolveStaticPublicReadSnapshotCandidates(new Request(queriedHome), queriedHome),
      ).toEqual([]);

      // Dynamic Rust-native public read routes without build-time static snapshots return empty
      for (const path of [
        "/api/collaborations/career/gallery",
        "/api/fortune/capabilities",
        "/api/fortune/calendar?month=2026-12",
        "/api/fortune/special-days?month=2026-12",
        "/api/fortune/horoscope?sign=aries&period=daily",
        "/api/legal/policies",
        "/api/studio-ai/status",
        "/api/studio-ai/3d/smart-broker/presets",
        "/api/studio-ai/motion/capabilities",
        "/api/studio-ai/3d/status",
        "/api/studio-ai/inference/status",
        "/api/studio-ai/media/status",
        "/api/studio/ai/scheduler-status",
        "/api/studio-music/status",
        "/api/research/status",
        "/api/community/boards",
        "/api/studio-ecosystem/rbac/roles",
      ]) {
        const url = new URL(`${BASE}${path}`);
        expect(resolveStaticPublicReadSnapshotCandidates(new Request(url), url), path).toEqual([]);
      }
    });
  });

  describe("shared-cache Cache-Control opt-in contract", () => {
    const ALIGNED_PUBLIC_CACHE_CONTROL =
      "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600, stale-if-error=604800";

    it("accepts aligned Rust public Cache-Control opt-in on providers and membership catalogs and rejects private, no-store", () => {
      const alignedPaths = [
        "/api/creator-resources/providers",
        "/api/membership/catalog",
        "/api/membership/growth-milestones",
        "/api/membership/decorations/catalog",
      ];

      const publicResponse = new Response("[]", {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": ALIGNED_PUBLIC_CACHE_CONTROL,
        },
      });
      const privateResponse = new Response("[]", {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "private, no-store",
        },
      });

      expect(hasExplicitPublicSharedCacheOptIn(publicResponse)).toBe(true);
      expect(hasExplicitPublicSharedCacheOptIn(privateResponse)).toBe(false);

      for (const pathname of alignedPaths) {
        const anonymousReq = new Request(`${BASE}${pathname}`);
        const lane = classifyApiLane(anonymousReq);
        expect(isPublicReadPath(pathname), pathname).toBe(true);
        expect(lane.cacheable, pathname).toBe(true);
        expect(lane.cacheControl, pathname).toBe(ALIGNED_PUBLIC_CACHE_CONTROL);
        expect(isEdgeCacheablePublicRead(anonymousReq, publicResponse), pathname).toBe(true);
        expect(isEdgeCacheablePublicRead(anonymousReq, privateResponse), pathname).toBe(false);

        for (const [headerName, headerValue] of [
          ["cookie", "sid=member-1"],
          ["authorization", "Bearer secret"],
          ["x-user-id", "user-42"],
          ["x-studio-3d-provider-key", "byok-3d-secret"],
          ["x-motion-api-key", "byok-motion-secret"],
        ] as const) {
          const credentialedReq = new Request(`${BASE}${pathname}`, {
            headers: { [headerName]: headerValue },
          });
          expect(
            isEdgeCacheablePublicRead(credentialedReq, publicResponse),
            `${pathname} (${headerName})`,
          ).toBe(false);
        }
      }
    });
  });

  describe("runWithStaticPublicReadFallback", () => {
    it("circuit-open 선조회 스냅샷이 있으면 ASSETS.fetch를 두 번 호출하지 않는다", async () => {
      const assetsFetch = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
      const prefetched = new Response('{"cached":true}', {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
      });
      const takePrefetchedSnapshot = vi.fn((circuitHeader: string | null) => {
        if (circuitHeader) prefetched.headers.set("x-toonstudio-edge-circuit", circuitHeader);
        return prefetched;
      });
      const response = await runWithStaticPublicReadFallback({
        request: new Request(`${BASE}/api/ranking`),
        requestUrl: new URL(`${BASE}/api/ranking`),
        isPublicRead: true,
        assets: { fetch: assetsFetch },
        retryableStatuses: new Set([503]),
        execute: async () => new Response(null, {
          status: 503,
          headers: { "x-toonstudio-edge-circuit": "open" },
        }),
        withSecurityHeaders: (res) => res,
        takePrefetchedSnapshot,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("x-toonstudio-edge-circuit")).toBe("open");
      expect(await response.json()).toEqual({ cached: true });
      expect(takePrefetchedSnapshot).toHaveBeenCalledWith("open");
      expect(assetsFetch).not.toHaveBeenCalled();
    });
  });
});
