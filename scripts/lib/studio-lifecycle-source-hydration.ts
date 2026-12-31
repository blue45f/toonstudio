import { StudioScopedWritePolicySchema } from "@toonstudio/contracts/studio-scoped-write";

import { waitForStudioDrawingReady } from "./studio-drawing-readiness";

import type { Page, Route } from "playwright";

export async function installLifecycleSourceFixture(page: Page, origin: string, workId: string, title: string) {
  const base = new URL(origin);
  const workPath = `/api/creator/works/${workId}`;
  const receipt = { sourceRequests: 0, scopeRequests: 0, mutations: 0 };
  const fixtureGet = (handler: (route: Route) => Promise<void>) => (route: Route) =>
    route.request().method() === "GET" ? handler(route) : route.fallback();

  // This synthetic manuscript is read-only in this verifier, regardless of the
  // owner policy fixture. Never send a write to the preview API or a real server.
  await page.route((url) => url.origin === base.origin &&
    (url.pathname === workPath || url.pathname.startsWith(`${workPath}/`)), async (route) => {
    if (["GET", "HEAD", "OPTIONS"].includes(route.request().method())) return route.fallback();
    receipt.mutations += 1;
    await route.abort("blockedbyclient");
  });
  await page.route(new URL("/api/auth/session", base).href, fixtureGet((route) => route.fulfill({ json: {
    authenticated: true,
    user: { id: "source-owner", name: "Source owner", email: "source@example.test", image: null, role: "creator" },
  } })));
  const policy = StudioScopedWritePolicySchema.parse({
    version: 1, workId, policyVersion: 1,
    canManage: true, fullEdit: true, scopedWrite: false,
    targets: [], grants: [], ownedEntities: [],
  });
  await page.route(new URL(`${workPath}/scoped-write`, base).href, fixtureGet((route) => {
    receipt.scopeRequests += 1;
    return route.fulfill({ json: policy });
  }));
  await page.route(new URL(`${workPath}/team/document`, base).href, fixtureGet((route) => {
    receipt.sourceRequests += 1;
    return route.fulfill({ json: {
      workId, role: "owner", status: "active", capabilities: { view: true, edit: true },
      revision: 1, crdtServerSequence: "0", updatedAt: "2026-09-07T00:00:00.000Z",
      document: {
        titleId: null, title, description: "", cover: "", tags: [],
        format: "cuttoon", pages: [], status: "draft", seriesId: null,
        episodeNo: null, challengeId: null, remixFromId: null,
        doc: { width: 720, pagesList: [{
          id: "source-page", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080,
        }], currentPageId: "source-page" },
      },
    } });
  }));
  return receipt;
}

/** The exact manuscript heading is a full-tools control; focus mode deliberately hides it. */
export async function waitForLifecycleSourceHeading(page: Page, title: string, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  await waitForStudioDrawingReady(page, { timeoutMs, requireFullTools: true });
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("원고 제목을 확인할 준비 시간이 초과됐어요.");
  await page.getByRole("heading", { name: title, exact: true }).waitFor({ timeout: remaining });
}
