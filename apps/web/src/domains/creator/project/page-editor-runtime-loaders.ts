import type { StudioSavedBrush } from "../brush/studio-brush-library";

export type StudioPixelEditBrushRuntime = typeof import("../workspace/pixel-edit-brush-runtime");
export type StudioBrushLibrarySqliteRepositoryModule = typeof import("../brush/studio-brush-library-sqlite-repository"
);
export type StudioBrushQuickSlotsSqliteRepositoryModule = typeof import("../brush/studio-brush-slots-sqlite-repository"
);
export type ProductStudioBrushQuickSlotsRepository = ReturnType<
  StudioBrushQuickSlotsSqliteRepositoryModule["getProductStudioBrushQuickSlotsSqliteRepository"]
>;
export type StudioBrushQuickSlotsSnapshot = Awaited<
  ReturnType<ProductStudioBrushQuickSlotsRepository["load"]>
>;
export type ProductBrushLibraryRepository =
  StudioBrushLibrarySqliteRepositoryModule["openProductBrushLibraryRepository"] extends (
    ...args: never[]
  ) => Promise<infer Repository>
    ? Repository
    : never;
export type StudioLiquifyBrowserRuntime = typeof import("../filter/liquify-browser");
export type StudioLiquifySessionCommitRuntime =
  typeof import("../cuttoon-edit/studio-host-liquify-session-helpers");

let studioPixelEditBrushRuntimePromise: Promise<StudioPixelEditBrushRuntime> | null = null;
let studioBrushLibrarySqliteRepositoryPromise:
  Promise<StudioBrushLibrarySqliteRepositoryModule> | null = null;
let studioBrushQuickSlotsSqliteRepositoryPromise:
  Promise<StudioBrushQuickSlotsSqliteRepositoryModule> | null = null;
let studioLiquifyBrowserRuntimePromise: Promise<StudioLiquifyBrowserRuntime> | null = null;
let studioLiquifySessionCommitRuntimePromise: Promise<StudioLiquifySessionCommitRuntime> | null = null;

export function loadStudioPixelEditBrushRuntime(): Promise<StudioPixelEditBrushRuntime> {
  return studioPixelEditBrushRuntimePromise ??= import("../workspace/pixel-edit-brush-runtime").catch(
    (error: unknown) => {
      studioPixelEditBrushRuntimePromise = null;
      throw error;
    }
  );
}

export function loadStudioBrushLibrarySqliteRepository(): Promise<StudioBrushLibrarySqliteRepositoryModule> {
  return studioBrushLibrarySqliteRepositoryPromise ??= import("../brush/studio-brush-library-sqlite-repository"
  ).catch((error: unknown) => {
    studioBrushLibrarySqliteRepositoryPromise = null;
    throw error;
  });
}

export function loadStudioBrushQuickSlotsSqliteRepository():
Promise<StudioBrushQuickSlotsSqliteRepositoryModule> {
  return studioBrushQuickSlotsSqliteRepositoryPromise ??= import("../brush/studio-brush-slots-sqlite-repository"
  ).catch((error: unknown) => {
    studioBrushQuickSlotsSqliteRepositoryPromise = null;
    throw error;
  });
}

export async function readAllProductBrushes(
  product: ProductBrushLibraryRepository,
): Promise<StudioSavedBrush[]> {
  const { readAllBrushesFromRepository } =
    await loadStudioBrushLibrarySqliteRepository();
  return readAllBrushesFromRepository(product.repository);
}

export function loadStudioLiquifyBrowserRuntime(): Promise<StudioLiquifyBrowserRuntime> {
  return studioLiquifyBrowserRuntimePromise ??= import("../filter/liquify-browser").catch(
    (error: unknown) => {
      studioLiquifyBrowserRuntimePromise = null;
      throw error;
    }
  );
}

/** 리퀴파이 획·복원·매끄럽게 커밋 본문. 사용자가 리퀴파이를 처음 확정할 때만 내려받는다. */
export function loadStudioLiquifySessionCommitRuntime(): Promise<StudioLiquifySessionCommitRuntime> {
  return studioLiquifySessionCommitRuntimePromise ??= import(
    "../cuttoon-edit/studio-host-liquify-session-helpers"
  ).catch((error: unknown) => {
    studioLiquifySessionCommitRuntimePromise = null;
    throw error;
  });
}
