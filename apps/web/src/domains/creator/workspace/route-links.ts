/** 등록한 경로로 작업실의 주소를 만들고 등록이 맞는지 살핀다. 경로의 목록은 `route-registry.ts`에 있다. */

import { STUDIO_PROJECT_NAVIGATION } from "./product-ia";
import { normalizedPathname, patternExpression, resolveStudioRouteRegistration, STUDIO_ROUTE_REGISTRY } from "./route-registry";

export function studioProjectSectionPath(
  projectId: string,
  section: (typeof STUDIO_PROJECT_NAVIGATION)[number]["id"] | "settings",
): string {
  const normalized = projectId.trim();
  if (!normalized || normalized === "." || normalized === ".." || normalized.includes("\\")) {
    throw new Error("A valid Studio project id is required.");
  }
  return `/studio/p/${encodeURIComponent(normalized)}/${section}`;
}

export function canonicalStudioRoutePath(pathname: string): string | null {
  const normalized = normalizedPathname(pathname);
  const registration = resolveStudioRouteRegistration(normalized);
  if (!registration) return null;
  if (patternExpression(registration.pattern).test(normalized)) return normalized;
  if (registration.pattern.includes(":")) return registration.pattern;
  return registration.pattern;
}


const STUDIO_EXTERNAL_TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{7,255}$/u;

export function validateStudioExternalToken(value: unknown): value is string {
  return typeof value === "string" && STUDIO_EXTERNAL_TOKEN_PATTERN.test(value);
}

function requireStudioExternalToken(token: string): string {
  if (!validateStudioExternalToken(token)) {
    throw new Error("A valid external token is required.");
  }
  return token;
}

function studioExternalEntryHref(
  path: "/studio/review" | "/studio/present" | "/studio/join",
  parameter: "shareToken" | "presentationToken" | "invite",
  token: string,
): string {
  const query = new URLSearchParams({ [parameter]: requireStudioExternalToken(token) });
  return `${path}?${query.toString()}`;
}

export function studioExternalReviewHref(token: string): string {
  return studioExternalEntryHref("/studio/review", "shareToken", token);
}

export function studioExternalPresentationHref(token: string): string {
  return studioExternalEntryHref("/studio/present", "presentationToken", token);
}

export function studioExternalJoinHref(token: string): string {
  return studioExternalEntryHref("/studio/join", "invite", token);
}

export function auditStudioRouteRegistry(): readonly string[] {
  const issues: string[] = [];
  const ids = STUDIO_ROUTE_REGISTRY.map((registration) => registration.id);
  const patterns = STUDIO_ROUTE_REGISTRY.map((registration) => registration.pattern);
  if (new Set(ids).size !== ids.length) issues.push("duplicate-route-id");
  if (new Set(patterns).size !== patterns.length) issues.push("duplicate-route-pattern");

  const allPaths = new Map<string, string>();
  for (const registration of STUDIO_ROUTE_REGISTRY) {
    if (!registration.pattern.startsWith("/studio")) {
      issues.push(`canonical-outside-studio:${registration.id}`);
    }
    if (!registration.titleKo.trim() || !registration.titleEn.trim()) {
      issues.push(`missing-route-title:${registration.id}`);
    }
    if (/placeholder|coming soon|준비 중/iu.test(`${registration.titleKo} ${registration.titleEn}`)) {
      issues.push(`placeholder-route-copy:${registration.id}`);
    }
    for (const path of [registration.pattern, ...registration.aliases]) {
      const owner = allPaths.get(path);
      if (owner && owner !== registration.id) issues.push(`duplicate-route-owner:${path}`);
      allPaths.set(path, registration.id);
    }
  }

  const projectSections = new Set(
    STUDIO_ROUTE_REGISTRY
      .filter((registration) => registration.id.startsWith("project-") && !["project-root", "project-document"].includes(registration.id))
      .map((registration) => registration.id.replace("project-", "")),
  );
  for (const item of STUDIO_PROJECT_NAVIGATION) {
    if (!projectSections.has(item.id)) issues.push(`project-section-route-missing:${item.id}`);
  }
  return Object.freeze([...new Set(issues)]);
}
