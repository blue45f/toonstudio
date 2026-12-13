export type RouteChunkLoader = () => Promise<unknown>;
export type RouteChunkLoaderEntry = readonly [string, RouteChunkLoader];

let loaders: readonly RouteChunkLoaderEntry[] = [];
const done = new Set<string>();
const pending = new Map<string, Promise<unknown>>();

export function registerRouteChunkLoaders(entries: readonly RouteChunkLoaderEntry[]): void {
  loaders = entries;
}

function matchEntry(href: string): RouteChunkLoaderEntry | null {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  const path = href.split(/[?#]/, 1)[0] ?? "";
  let best: RouteChunkLoaderEntry | null = null;
  for (const entry of loaders) {
    const p = entry[0];
    if ((path === p || path.startsWith(`${p}/`)) && (!best || p.length > best[0].length)) best = entry;
  }
  return best;
}

export function resolveRouteChunkLoader(href: string): RouteChunkLoader | null {
  return matchEntry(href)?.[1] ?? null;
}

type WithNetworkInformation = Navigator & {
  readonly connection?: { readonly saveData?: boolean; readonly effectiveType?: string };
};

export function shouldSkipPreloadForNetwork(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (navigator as WithNetworkInformation).connection;
  return conn?.saveData === true || conn?.effectiveType === "slow-2g" || conn?.effectiveType === "2g";
}

export function preloadRouteChunkForHref(href: string): boolean {
  if (shouldSkipPreloadForNetwork()) return false;
  const entry = matchEntry(href);
  if (!entry) return false;
  const [prefix, load] = entry;
  if (done.has(prefix) || pending.has(prefix)) return true;
  pending.set(prefix, load().then(() => { done.add(prefix); pending.delete(prefix); }).catch(() => { pending.delete(prefix); }));
  return true;
}
