import { describe, expect, it } from "vitest";

import {
  isPublicReadPath,
  resolveStaticPublicReadSnapshotCandidates,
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
        "/api/studio-ai/status",
        "/api/studio-music/status",
        "/api/research/status",
        "/api/membership/catalog",
        "/api/membership/growth-milestones",
        "/api/membership/decorations/catalog",
        "/api/commerce/config",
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
        "/api/personal-cloud/status",
        "/api/personal-cloud/files",
        "/api/membership/operations/status",
        "/api/membership/operations/reconcile",
        "/api/studio-realtime/tickets",
        "/api/studio-ai/chat",
        "/api/studio-ai/billing",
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
      ];

      for (const pathname of blockedPaths) {
        expect(isPublicReadPath(pathname), pathname).toBe(false);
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
        "/api/studio-music/status",
        "/api/research/status",
      ]) {
        const url = new URL(`${BASE}${path}`);
        expect(resolveStaticPublicReadSnapshotCandidates(new Request(url), url), path).toEqual([]);
      }
    });
  });
});
