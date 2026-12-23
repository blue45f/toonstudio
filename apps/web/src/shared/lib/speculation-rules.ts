export interface SpeculationDocumentRule {
  readonly source: "document";
  readonly where: {
    readonly and: readonly [
      { readonly href_matches: string | readonly string[] },
      { readonly not: { readonly selector_matches: "[data-no-speculate]" } },
    ];
  };
  readonly eagerness: "moderate";
}

export interface SpeculationListRule {
  readonly source: "list";
  readonly urls: readonly string[];
  readonly eagerness: "moderate";
}

export type SpeculationRuleEntry = SpeculationDocumentRule | SpeculationListRule;

export interface SpeculationRules {
  readonly prefetch?: readonly SpeculationRuleEntry[];
  readonly prerender?: readonly SpeculationRuleEntry[];
}

const EXCLUDED_PRERENDER = ["/studio", "/draw-app", "/admin", "/auth", "/api"] as const;

function sanitizeUrls(urls: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const url of urls) {
    if (typeof url === "string" && url.startsWith("/") && !url.startsWith("//")) seen.add(url);
  }
  return [...seen];
}

export function isForbiddenPrerenderPath(url: string): boolean {
  const path = url.split(/[?#]/u, 1)[0]!.toLowerCase();
  return EXCLUDED_PRERENDER.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}*`),
  );
}

function buildRuleEntry(urls: readonly string[]): SpeculationRuleEntry | null {
  if (urls.length === 0) return null;
  if (urls.some((url) => url.includes("*") || url === "/studio")) {
    return {
      source: "document",
      where: {
        and: [
          { href_matches: urls.length === 1 ? urls[0]! : urls },
          { not: { selector_matches: "[data-no-speculate]" } },
        ],
      },
      eagerness: "moderate",
    };
  }
  return { source: "list", urls, eagerness: "moderate" };
}

export interface SpeculationEnvironmentSnapshot {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
  readonly deviceMemoryGb?: number;
}

export type SpeculationTier = "full" | "prefetch-only" | "disabled";

interface NavigatorCapabilityProbe {
  readonly connection?: {
    readonly saveData?: unknown;
    readonly effectiveType?: unknown;
  };
  readonly deviceMemory?: unknown;
}

function readBrowserSpeculationEnvironment(): SpeculationEnvironmentSnapshot {
  try {
    if (typeof navigator === "undefined") return {};
    const nav = navigator as unknown as NavigatorCapabilityProbe;
    const conn = nav.connection;
    return {
      ...(typeof conn?.saveData === "boolean" ? { saveData: conn.saveData } : {}),
      ...(typeof conn?.effectiveType === "string" ? { effectiveType: conn.effectiveType } : {}),
      ...(typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory)
        ? { deviceMemoryGb: nav.deviceMemory }
        : {}),
    };
  } catch {
    return {};
  }
}

export function resolveAdaptiveSpeculationTier(
  env: SpeculationEnvironmentSnapshot = readBrowserSpeculationEnvironment(),
): SpeculationTier {
  const effectiveType = typeof env.effectiveType === "string"
    ? env.effectiveType.trim().toLowerCase()
    : undefined;
  if (env.saveData === true || effectiveType === "slow-2g" || effectiveType === "2g") {
    return "disabled";
  }
  if (
    (typeof env.deviceMemoryGb === "number"
      && Number.isFinite(env.deviceMemoryGb)
      && env.deviceMemoryGb < 4)
    || effectiveType === "3g"
  ) {
    return "prefetch-only";
  }
  return "full";
}

export const STUDIO_PREFETCH_URLS = ["/studio", "/studio/*"] as const;
export const CATALOG_PRERENDER_URLS = ["/catalog/*"] as const;
export const PUBLIC_DISCOVERY_PREFETCH_URLS = [
  "/studio",
  "/studio/*",
  "/discover",
  "/explore",
  "/title/*",
] as const;

export function buildSpeculationRules(
  prefetchUrls: readonly string[] = STUDIO_PREFETCH_URLS,
  prerenderUrls: readonly string[] = CATALOG_PRERENDER_URLS,
): SpeculationRules {
  const prefetchEntry = buildRuleEntry(sanitizeUrls(prefetchUrls));
  const prerenderEntry = buildRuleEntry(
    sanitizeUrls(prerenderUrls).filter((url) => !isForbiddenPrerenderPath(url)),
  );
  return {
    ...(prefetchEntry ? { prefetch: [prefetchEntry] } : {}),
    ...(prerenderEntry ? { prerender: [prerenderEntry] } : {}),
  };
}

export function buildSpeculationRulesJson(
  prefetchUrls: readonly string[] = STUDIO_PREFETCH_URLS,
  prerenderUrls: readonly string[] = CATALOG_PRERENDER_URLS,
): string {
  return JSON.stringify(buildSpeculationRules(prefetchUrls, prerenderUrls));
}

export function isSpeculationRulesSupported(): boolean {
  try {
    if (typeof HTMLScriptElement === "undefined") return false;
    const supports = (HTMLScriptElement as unknown as Record<string, unknown>)["supports"];
    return typeof supports === "function"
      && (supports as (type: string) => boolean).call(HTMLScriptElement, "speculationrules");
  } catch {
    return false;
  }
}

export function runWhenDocumentActivated(task: () => void, doc: Document = document): void {
  if ((doc as Document & { readonly prerendering?: boolean }).prerendering !== true) {
    task();
    return;
  }
  doc.addEventListener("prerenderingchange", () => task(), { once: true });
}

let installed = false;

export function installSpeculationRules(options: {
  readonly urls: readonly string[];
  readonly prerenderUrls?: readonly string[];
  readonly isEnabled: () => boolean;
  readonly env?: SpeculationEnvironmentSnapshot;
}): boolean {
  if (installed) return false;
  try {
    if (typeof document === "undefined" || !document.head || !options.isEnabled() || !isSpeculationRulesSupported()) {
      return false;
    }
    const tier = resolveAdaptiveSpeculationTier(options.env);
    if (tier === "disabled") {
      return false;
    }
    const prefetchUrls = sanitizeUrls(options.urls);
    const prerenderUrls = tier === "full"
      ? sanitizeUrls(options.prerenderUrls ?? []).filter((u) => !isForbiddenPrerenderPath(u))
      : [];
    if ((prefetchUrls.length === 0 && prerenderUrls.length === 0) || document.querySelector('script[type="speculationrules"]')) {
      return false;
    }
    const script = document.createElement("script");
    script.type = "speculationrules";
    script.textContent = buildSpeculationRulesJson(prefetchUrls, prerenderUrls);
    document.head.appendChild(script);
    installed = true;
    return true;
  } catch {
    return false;
  }
}
