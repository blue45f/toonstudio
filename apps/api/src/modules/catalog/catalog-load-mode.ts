import { getCatalogState } from "../../../../../packages/core/src/catalog";

export type CatalogLoadMode = "eager" | "lazy";

type EnvLike = Partial<Record<string, string | undefined>>;

export type CatalogLoadOutcome = {
  loaded: boolean;
  titleCount: number;
};

/**
 * 카탈로그 적재 시점을 결정한다.
 * 기본값은 기존과 동일한 "eager"(부팅 시 적재)이며, 512 MiB 무료 플랜 환경에서는
 * CATALOG_LOAD_MODE=lazy 또는 CATALOG_EAGER_INIT=false로 첫 카탈로그 읽기 시점까지 지연할 수 있다.
 */
export function resolveCatalogLoadMode(env: EnvLike = process.env): CatalogLoadMode {
  const rawMode = env.CATALOG_LOAD_MODE?.trim().toLowerCase();
  if (rawMode === "lazy" || rawMode === "eager") {
    return rawMode;
  }
  const rawEager = env.CATALOG_EAGER_INIT?.trim().toLowerCase();
  if (rawEager === "false") {
    return "lazy";
  }
  return "eager";
}

export function isCatalogLazyLoadEnabled(env: EnvLike = process.env): boolean {
  return resolveCatalogLoadMode(env) === "lazy";
}

let lazyProcessAttempted = false;

/**
 * CatalogService 외부(OG·Fortune 등)가 카탈로그를 처음 읽을 때 lazy 모드면
 * 프로세스 수명 내 한 번만 안전하게 적재를 시도한다.
 */
export function ensureLazyCatalogLoaded(
  loadFn: () => CatalogLoadOutcome,
  env: EnvLike = process.env,
): void {
  if (!isCatalogLazyLoadEnabled(env)) return;
  if (lazyProcessAttempted || getCatalogState().source !== "empty") return;
  lazyProcessAttempted = true;
  try {
    const result = loadFn();
    if (result.loaded) {
      console.log(`catalog loaded lazily from bundled file (${result.titleCount} titles)`);
    } else {
      console.warn(
        "catalog file missing; starting empty (run pnpm catalog:update:manual, review, commit, and redeploy)",
      );
    }
  } catch (error) {
    console.error("catalog load failed; runtime catalog is empty", error);
  }
}

export function resetLazyCatalogLoadAttemptForTest(): void {
  lazyProcessAttempted = false;
}
