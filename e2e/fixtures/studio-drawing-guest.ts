import { studioOfflinePreviewCapabilities } from "../../scripts/lib/studio-offline-preview-fixture.mjs";

import type { BrowserContext } from "@playwright/test";


/** 비회원 원고의 상태 조회 세 가지만 고정한다. 실제로 그리거나 저장할 때는 브라우저 저장소를 사용한다. */
export async function prepareDrawingGuest({ context }: { context: BrowserContext }) {
  await context.route("**/api/auth/session", (route) => route.fulfill({ json: { authenticated: false, user: null } }));
  await context.route("**/api/health/capabilities", (route) => route.fulfill({ json: studioOfflinePreviewCapabilities() }));
  await context.route("**/api/studio-ai/status", (route) => route.fulfill({
    json: { configured: false, provider: "none", providers: [], capabilities: [], requiresAuth: true },
  }));
}
