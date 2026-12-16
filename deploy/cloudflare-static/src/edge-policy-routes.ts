import {
  getStaticPolicyDocument,
  isPolicySlug,
} from "../../../packages/core/src/legal-policy";

export interface EdgePolicyHelpers {
  readonly withSecurityHeaders: (response: Response) => Response;
  readonly jsonError: (status: number, code: string) => Response;
}

export function handleEdgePolicyOrAnalyticsPrefetch(
  request: Request,
  requestUrl: URL,
  { withSecurityHeaders, jsonError }: EdgePolicyHelpers,
): Response | null {
  const prefix = "/api/legal/policies/";
  if (requestUrl.pathname.startsWith(prefix)) {
    const method = request.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      return withSecurityHeaders(new Response(null, {
        status: 405,
        headers: { allow: "GET, HEAD" },
      }));
    }
    const slug = requestUrl.pathname.slice(prefix.length);
    if (!isPolicySlug(slug) || slug.includes("/")) {
      const missing = jsonError(404, "policy_not_found");
      return method === "HEAD"
        ? new Response(null, {
            status: missing.status,
            statusText: missing.statusText,
            headers: missing.headers,
          })
        : missing;
    }
    const body = JSON.stringify(getStaticPolicyDocument(slug));
    return withSecurityHeaders(new Response(method === "HEAD" ? null : body, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=300, s-maxage=86400",
        "x-toonstudio-policy-source": "first-party-release",
      },
    }));
  }

  if (
    requestUrl.pathname.startsWith("/api/analytics/")
    && (
      (request.headers.get("sec-purpose") ?? "").toLowerCase().includes("prefetch")
      || (request.headers.get("purpose") ?? "").toLowerCase().includes("prefetch")
    )
  ) {
    return withSecurityHeaders(new Response(null, {
      status: 204,
      headers: {
        "cache-control": "no-store, max-age=0",
        "x-toonstudio-analytics-skipped": "prefetch",
      },
    }));
  }

  return null;
}
