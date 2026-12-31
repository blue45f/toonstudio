import { StudioScopedWritePolicySchema } from "@toonstudio/contracts/studio-scoped-write";
import { describe, expect, it, vi } from "vitest";

import { installLifecycleSourceFixture } from "./studio-lifecycle-source-hydration";

import type { Page, Route } from "playwright";

const origin = "http://127.0.0.1:4179/";
const workId = "83000000-0000-4000-8000-000000000001";
const workPath = `/api/creator/works/${workId}`;
const title = "Source hydration regression";

type Match = string | ((url: URL) => boolean);
function fakePage() {
  const handlers: Array<{ match: Match; handle: (r: Route) => Promise<void> }> = [];
  const page = { route: async (match: Match, handle: (r: Route) => Promise<void>) => {
    handlers.unshift({ match, handle });
  } } as unknown as Page;
  async function request(url: string, method = "GET") {
    const parsed = new URL(url);
    const matched = handlers.filter(({ match }) => typeof match === "string" ? match === url : match(parsed));
    const fulfill = vi.fn(async (_response: { json: unknown }) => {});
    const abort = vi.fn(async (_reason: string) => {});
    let next = 0;
    const route = {
      request: () => ({ method: () => method }),
      fulfill,
      abort,
      fallback: async () => { await matched[next++]?.handle(route as unknown as Route); },
    };
    await route.fallback();
    return { fulfill, abort };
  }
  return { page, request };
}

describe("lifecycle source hydration fixture", () => {
  it("returns the strict owner policy and original source for the exact origin and work only", async () => {
    const fixture = fakePage();
    const receipt = await installLifecycleSourceFixture(fixture.page, origin, workId, title);
    const url = (path: string) => new URL(path, origin).href;
    const policy = await fixture.request(url(`${workPath}/scoped-write`));
    const parsed = StudioScopedWritePolicySchema.parse(policy.fulfill.mock.calls[0]?.[0].json);
    expect(parsed).toEqual({
      version: 1, workId, policyVersion: 1, canManage: true, fullEdit: true, scopedWrite: false,
      targets: [], grants: [], ownedEntities: [],
    });
    const source = await fixture.request(url(`${workPath}/team/document`));
    expect(source.fulfill).toHaveBeenCalledWith({ json: expect.objectContaining({
      workId, revision: 1, document: expect.objectContaining({
        title, doc: expect.objectContaining({ currentPageId: "source-page" }),
      }),
    }) });
    expect(receipt).toEqual({ sourceRequests: 1, scopeRequests: 1, mutations: 0 });
    for (const other of [
      url(`${workPath}-other/scoped-write`),
      url(`${workPath}/scoped-write?other=true`),
      `http://127.0.0.1:4180${workPath}/scoped-write`,
    ]) expect((await fixture.request(other)).fulfill).not.toHaveBeenCalled();
    expect(receipt).toEqual({ sourceRequests: 1, scopeRequests: 1, mutations: 0 });
    expect(() => StudioScopedWritePolicySchema.parse({ items: [], works: [] })).toThrow();
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("does not fulfil or forward source-only %s mutations", async (method) => {
    const fixture = fakePage();
    const receipt = await installLifecycleSourceFixture(fixture.page, origin, workId, title);
    for (const path of [workPath, `${workPath}/team/document`, `${workPath}/scoped-write`]) {
      const result = await fixture.request(new URL(path, origin).href, method);
      expect(result.fulfill).not.toHaveBeenCalled();
      expect(result.abort).toHaveBeenCalledOnce();
    }
    expect(receipt).toEqual({ sourceRequests: 0, scopeRequests: 0, mutations: 3 });
  });
});
