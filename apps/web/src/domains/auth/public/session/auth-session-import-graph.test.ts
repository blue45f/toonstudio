import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

describe("auth session import graph", () => {
  it("keeps the shared API client below the React auth facade without an ineffective dynamic edge", () => {
    const authStore = readFileSync(join(process.cwd(), "apps/web/src/domains/auth/public/session/auth-session-store.ts"), "utf8");
    const apiClient = readFileSync(join(process.cwd(), "apps/web/src/platform/api.ts"), "utf8");

    expect(authStore).not.toMatch(/import\s*\(\s*["']@\/src\/infrastructure\/api["']\s*\)/);
    expect(authStore).toContain('import { api, apiPath, WRITE_TIMEOUT_MS } from "@/platform/api"');
    expect(apiClient).not.toContain("@/domains/auth/public/session/auth-session-store");
    // 공용 클라이언트는 중립 다리만 알고, 인증 상태 쪽이 그 다리에 자신을 연결한다.
    expect(apiClient).not.toContain("@/domains/");
    expect(apiClient).toContain('from "@/platform/auth-session-bridge"');
    const authState = readFileSync(join(process.cwd(), "apps/web/src/domains/auth/public/session/auth-session-state.ts"), "utf8");
    expect(authState).toContain('from "@/platform/auth-session-bridge"');
  });
});
