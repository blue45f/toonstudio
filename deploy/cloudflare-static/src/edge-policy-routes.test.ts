import { describe, expect, it, vi } from "vitest";

import {
  handleEdgePolicyOrAnalyticsPrefetch,
  type EdgePolicyHelpers,
} from "./edge-policy-routes";

const helpers: EdgePolicyHelpers = {
  withSecurityHeaders: (response) => {
    const headers = new Headers(response.headers);
    headers.set("x-content-type-options", "nosniff");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
  jsonError: (status, code) => new Response(JSON.stringify({ error: code }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  }),
};

describe("edge-policy-routes", () => {
  it("serves GET and bodyless HEAD for valid policy slugs", async () => {
    const getUrl = new URL("https://www.toonstudio.cloud/api/legal/policies/privacy-policy");
    const getRes = handleEdgePolicyOrAnalyticsPrefetch(new Request(getUrl), getUrl, helpers);
    expect(getRes).not.toBeNull();
    expect(getRes?.status).toBe(200);
    expect(getRes?.headers.get("x-toonstudio-policy-source")).toBe("first-party-release");
    await expect(getRes?.json()).resolves.toEqual(expect.objectContaining({
      policySlug: "privacy-policy",
      source: "static",
    }));

    const headRes = handleEdgePolicyOrAnalyticsPrefetch(
      new Request(getUrl, { method: "HEAD" }),
      getUrl,
      helpers,
    );
    expect(headRes?.status).toBe(200);
    expect(headRes?.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(await headRes?.text()).toBe("");
  });

  it("strips the response body on HEAD 404 for invalid policy slugs while preserving headers", async () => {
    for (const pathname of ["/api/legal/policies/invalid", "/api/legal/policies/privacy-policy/extra"]) {
      const url = new URL(`https://www.toonstudio.cloud${pathname}`);
      const getRes = handleEdgePolicyOrAnalyticsPrefetch(new Request(url), url, helpers);
      expect(getRes?.status).toBe(404);
      await expect(getRes?.json()).resolves.toEqual({ error: "policy_not_found" });

      const headRes = handleEdgePolicyOrAnalyticsPrefetch(
        new Request(url, { method: "HEAD" }),
        url,
        helpers,
      );
      expect(headRes?.status).toBe(404);
      expect(headRes?.headers.get("content-type")).toBe("application/json; charset=utf-8");
      expect(headRes?.headers.get("cache-control")).toBe("no-store");
      expect(headRes?.headers.get("x-content-type-options")).toBe("nosniff");
      expect(headRes?.body).toBeNull();
      expect(await headRes?.text()).toBe("");
    }
  });

  it("returns 405 for unsupported policy methods and 204 for analytics prefetch", async () => {
    const policyUrl = new URL("https://www.toonstudio.cloud/api/legal/policies/privacy-policy");
    const postRes = handleEdgePolicyOrAnalyticsPrefetch(
      new Request(policyUrl, { method: "POST" }),
      policyUrl,
      helpers,
    );
    expect(postRes?.status).toBe(405);
    expect(postRes?.headers.get("allow")).toBe("GET, HEAD");
    expect(await postRes?.text()).toBe("");

    const analyticsUrl = new URL("https://www.toonstudio.cloud/api/analytics/traffic/page-view");
    const prefetchRes = handleEdgePolicyOrAnalyticsPrefetch(
      new Request(analyticsUrl, {
        method: "POST",
        headers: { "sec-purpose": "prefetch" },
      }),
      analyticsUrl,
      helpers,
    );
    expect(prefetchRes?.status).toBe(204);
    expect(prefetchRes?.headers.get("x-toonstudio-analytics-skipped")).toBe("prefetch");
  });

  it("memoizes policy serialization, returns deterministic ETag and 304 on If-None-Match, and serves HEAD without serializing", async () => {
    const termsUrl = new URL("https://www.toonstudio.cloud/api/legal/policies/terms-of-service");
    const stringifySpy = vi.spyOn(JSON, "stringify");
    try {
      // Cold HEAD does not serialize JSON body.
      const headRes = handleEdgePolicyOrAnalyticsPrefetch(
        new Request(termsUrl, { method: "HEAD" }),
        termsUrl,
        helpers,
      );
      expect(headRes?.status).toBe(200);
      expect(headRes?.body).toBeNull();
      const etag = headRes?.headers.get("etag");
      expect(etag).toMatch(/^W\/"policy-terms-of-service-.+"$/u);
      expect(stringifySpy).not.toHaveBeenCalled();

      // Conditional GET matching ETag returns 304 without serializing JSON body.
      const condRes = handleEdgePolicyOrAnalyticsPrefetch(
        new Request(termsUrl, { headers: { "if-none-match": etag! } }),
        termsUrl,
        helpers,
      );
      expect(condRes?.status).toBe(304);
      expect(condRes?.body).toBeNull();
      expect(condRes?.headers.get("etag")).toBe(etag);
      expect(stringifySpy).not.toHaveBeenCalled();

      // Repeated GETs serialize once and serve the memoized JSON payload.
      const firstGet = handleEdgePolicyOrAnalyticsPrefetch(new Request(termsUrl), termsUrl, helpers);
      const secondGet = handleEdgePolicyOrAnalyticsPrefetch(new Request(termsUrl), termsUrl, helpers);
      expect(firstGet?.status).toBe(200);
      expect(secondGet?.status).toBe(200);
      expect(firstGet?.headers.get("etag")).toBe(etag);
      expect(await firstGet?.text()).toBe(await secondGet?.text());
      expect(stringifySpy).toHaveBeenCalledTimes(1);
    } finally {
      stringifySpy.mockRestore();
    }
  });
});
