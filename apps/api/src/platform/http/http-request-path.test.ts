import { describe, expect, it } from "vitest";

import { normalizeSafeHttpPathname } from "./http-request-path";

describe("normalizeSafeHttpPathname", () => {
  it("경로에 실린 공유 토큰을 로그용 경로에서 가린다", () => {
    expect(
      normalizeSafeHttpPathname("/api/creator/review/secret-token/feedback"),
    ).toBe("/api/creator/review/[redacted]/feedback");
    expect(
      normalizeSafeHttpPathname(
        "/api/studio-ecosystem/handoff/guest-links/secret-token/pins",
      ),
    ).toBe("/api/studio-ecosystem/handoff/guest-links/[redacted]/pins");
    expect(
      normalizeSafeHttpPathname(
        "/api/studio-project-graph/version-shares/secret-token",
      ),
    ).toBe("/api/studio-project-graph/version-shares/[redacted]");
  });

  it("일반 경로와 쿼리 제거 동작은 유지한다", () => {
    expect(normalizeSafeHttpPathname("/api/health/live?probe=1")).toBe(
      "/api/health/live",
    );
    expect(normalizeSafeHttpPathname("/api/creator/works/work-1")).toBe(
      "/api/creator/works/work-1",
    );
  });
});
