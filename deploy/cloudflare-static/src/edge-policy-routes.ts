import {
  getStaticPolicyDocument,
  isPolicySlug,
  type PolicySlug,
} from "@toonstudio/contracts/legal-policy";

import { matchesIfNoneMatch } from "./large-static-assets";

export interface EdgePolicyHelpers {
  readonly withSecurityHeaders: (response: Response) => Response;
  readonly jsonError: (status: number, code: string) => Response;
}

interface MemoizedPolicyEntry {
  readonly etag: string;
  body?: string;
}

const POLICY_RESPONSE_CACHE = new Map<PolicySlug, MemoizedPolicyEntry>();
const FNV1A_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_PRIME = 0x01000193;

function fnv1aHex(value: string): string {
  let hash = FNV1A_OFFSET_BASIS;
  for (let i = 0; i < value.length; i += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(i), FNV1A_PRIME);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function getMemoizedPolicyEntry(slug: PolicySlug, needBody: boolean): MemoizedPolicyEntry {
  let entry = POLICY_RESPONSE_CACHE.get(slug);
  if (!entry) {
    const doc = getStaticPolicyDocument(slug);
    const hashToken = doc.contentHash || fnv1aHex(`${slug}:${doc.versionLabel}`);
    entry = { etag: `W/"policy-${slug}-${hashToken}"` };
    POLICY_RESPONSE_CACHE.set(slug, entry);
  }
  if (needBody && entry.body === undefined) {
    entry.body = JSON.stringify(getStaticPolicyDocument(slug));
  }
  return entry;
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

    const meta = getMemoizedPolicyEntry(slug, false);
    const headers: Record<string, string> = {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=300, s-maxage=86400",
      etag: meta.etag,
      "x-toonstudio-policy-source": "first-party-release",
    };

    if (matchesIfNoneMatch(request, meta.etag)) {
      return withSecurityHeaders(new Response(null, {
        status: 304,
        headers,
      }));
    }

    if (method === "HEAD") {
      return withSecurityHeaders(new Response(null, {
        status: 200,
        headers,
      }));
    }

    const entry = getMemoizedPolicyEntry(slug, true);
    return withSecurityHeaders(new Response(entry.body, {
      status: 200,
      headers,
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
