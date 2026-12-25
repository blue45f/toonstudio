import { findCreatorMarketplaceProceduralRecipe } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID } from "../bg3d/studio-bg3d-procedural-starter-pack";
import { findStudioBg3dSurfaceMaterial } from "../bg3d/studio-bg3d-surface-material-catalog";
import { resolveOfficialStarter3dRecipeFromPack } from "../bg3d/studio-marketplace-official-3d-reference";
import { resolveStudioCreatorBundledCatalogTarget } from "../studio-creator-pack-runtime";
import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";
import type {
  StudioBg3dMarketplaceProvenance,
  StudioBg3dMarketplaceProvenanceLicense,
  StudioBg3dSceneDocument,
} from "../bg3d/studio-bg3d-scene-document";
import type { StudioMarketplaceBundledCatalogOpenResult, StudioMarketplaceInstallGuard } from "./marketplace-deep-link";

interface CatalogActions {
  isCurrent: () => boolean;
  canMutate: () => boolean;
  openTemplate: (id: string) => void;
  openBackground3d: () => void;
  setInitialScene: (scene: StudioBg3dSceneDocument) => void;
  hasSelectedBg3dElement?: () => boolean;
  setInitialSurfaceMaterialId?: (materialId: string) => void;
}

type BundledCatalogTargetResolver = (
  pack: StudioCreatorPackDefinition,
  entryId?: string,
) => ReturnType<typeof resolveStudioCreatorBundledCatalogTarget>;

const ALLOWED_BG3D_LICENSES = new Set<StudioBg3dMarketplaceProvenanceLicense>([
  "toonstudio-standard",
  "toonspectrum-standard",
  "cc0-1.0",
  "cc-by-4.0",
  "cc-by-nc-4.0",
]);

function readNonEmptyText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readStoredPackAttributionText(pack: StudioCreatorPackDefinition): string {
  const licenseMeta = pack.metadata?.license as { readonly attributionText?: unknown } | undefined;
  const packageMeta = pack.metadata as { readonly attributionText?: unknown } | undefined;
  return (
    readNonEmptyText(pack.marketplaceSource?.attributionText)
    || readNonEmptyText(licenseMeta?.attributionText)
    || readNonEmptyText(packageMeta?.attributionText)
  );
}

function deriveBg3dMarketplaceProvenance(
  pack: StudioCreatorPackDefinition,
  record?: CreatorMarketplaceResourceRecord,
): StudioBg3dMarketplaceProvenance | undefined {
  if (record && ALLOWED_BG3D_LICENSES.has(record.license)) {
    return {
      recordId: record.id,
      packageId: record.packageId,
      resourceVersion: record.resourceVersion,
      license: record.license,
      attributionText: record.attributionText ?? "",
      publisherName: record.publisher.name,
      title: record.name,
    };
  }
  const source = pack.marketplaceSource;
  const rawLicense = pack.metadata?.license?.id;
  if (
    !source
    || !rawLicense
    || !ALLOWED_BG3D_LICENSES.has(rawLicense as StudioBg3dMarketplaceProvenanceLicense)
  ) {
    return undefined;
  }
  const publisherName = pack.metadata.creator?.name?.trim() || "원저작자";
  const storedAttribution = readStoredPackAttributionText(pack);
  const requiresAttribution = rawLicense === "cc-by-4.0" || rawLicense === "cc-by-nc-4.0";
  return {
    recordId: source.releaseId,
    packageId: source.packageId,
    resourceVersion: pack.metadata.version,
    license: rawLicense as StudioBg3dMarketplaceProvenanceLicense,
    attributionText: storedAttribution || (requiresAttribution ? publisherName : ""),
    publisherName,
    title: pack.metadata.name,
  };
}

function resolveSurfaceMaterialFromRuntimeRef(runtimeRef: string) {
  const candidates = [
    runtimeRef,
    runtimeRef.replace(/^studio-bg3d-preset:surface-material\//u, ""),
    runtimeRef.replace(/^studio-bg3d-surface-material:/u, ""),
    runtimeRef.replace(/^studio-bg3d-preset:/u, ""),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const found = findStudioBg3dSurfaceMaterial(candidate);
    if (found) return found;
  }
  return null;
}

/** Keep delivery and cancellation outside the editor's render closure. */
export async function openStudioMarketplaceCatalog(
  pack: StudioCreatorPackDefinition,
  actions: CatalogActions,
  entryId?: string,
  record?: CreatorMarketplaceResourceRecord,
): Promise<StudioMarketplaceBundledCatalogOpenResult> {
  const resolveTarget = resolveStudioCreatorBundledCatalogTarget as BundledCatalogTargetResolver;
  const resolution = entryId !== undefined
    ? resolveTarget(pack, entryId)
    : resolveTarget(pack);
  if (resolution.status === "unsupported") return { status: "unsupported", message: resolution.reason };
  if (!actions.isCurrent() || !actions.canMutate()) return { status: "unsupported", message: "작업 대상이 바뀌어 소재 열기를 취소했어요." };
  const provenance = deriveBg3dMarketplaceProvenance(pack, record);
  if (resolution.target.kind === "scene-template-catalog") {
    actions.openTemplate(resolution.target.templateId);
    return { status: "opened", message: "장면 템플릿 카탈로그를 열었어요. 원하는 장면 카드를 눌러 현재 컷에 적용하세요." };
  }
  if (resolution.target.kind === "3d-asset-catalog") {
    const official3d = resolveOfficialStarter3dRecipeFromPack(pack, resolution.target.runtimeRef);
    if (official3d) {
      const { prepareStudioMarketplaceProceduralScene } = await import("../bg3d/studio-marketplace-procedural-scene");
      const scene = prepareStudioMarketplaceProceduralScene(official3d.runtimeRef, {
        isCurrent: () => actions.isCurrent() && actions.canMutate(),
        ...(provenance ? { provenance } : {}),
      });
      if (!actions.isCurrent() || !actions.canMutate()) {
        return { status: "unsupported", message: "작업 대상이 바뀌어 3D 소재 열기를 취소했어요." };
      }
      actions.openBackground3d();
      actions.setInitialScene(scene);
      return { status: "opened", message: `${official3d.name} 모델을 3D 편집기에 준비했어요. 구도를 확인하고 컷에 삽입하세요.` };
    }
    const { prepareStudioMarketplaceCc0ModelScene } = await import("./marketplace-cc0-model");
    const scene = await prepareStudioMarketplaceCc0ModelScene(
      resolution.target.runtimeRef,
      {
        isCurrent: () => actions.isCurrent() && actions.canMutate(),
        ...(provenance ? { provenance } : {}),
      },
    );
    if (!actions.isCurrent() || !actions.canMutate()) {
      return { status: "unsupported", message: "작업 대상이 바뀌어 3D 소재 열기를 취소했어요." };
    }
    actions.openBackground3d();
    actions.setInitialScene(scene);
    const modelName = scene.nodes.find((node) => node.kind === "model")?.name ?? "선택한";
    return { status: "opened", message: `${modelName} 모델을 3D 편집기에 불러왔어요. 렌더링을 확인하고 컷에 삽입하세요.` };
  }
  const surfaceMaterial = resolveSurfaceMaterialFromRuntimeRef(resolution.target.runtimeRef);
  if (surfaceMaterial) {
    actions.setInitialSurfaceMaterialId?.(surfaceMaterial.id);
    actions.openBackground3d();
    return {
      status: "opened",
      message: `${surfaceMaterial.labelKo} 3D 표면 재질을 3D 편집기에 준비했어요. 물체를 선택해 적용해 주세요.`,
    };
  }
  const normalizedRef = resolution.target.runtimeRef.replace(/^studio-bg3d-preset:/u, "");
  const isProceduralStarter = normalizedRef === STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID;
  const recipe = findCreatorMarketplaceProceduralRecipe(resolution.target.runtimeRef)
    ?? resolveOfficialStarter3dRecipeFromPack(pack, resolution.target.runtimeRef);
  if (recipe || isProceduralStarter) {
    if (actions.hasSelectedBg3dElement?.()) {
      actions.openBackground3d();
      const label = recipe?.name ?? pack.metadata?.name ?? "절차형 3D 스타터";
      return {
        status: "opened",
        message: `선택한 3D 컷 장면을 유지한 채 3D 편집기를 열었어요. ${label} 요소를 직접 추가할 수 있어요.`,
      };
    }
    const { prepareStudioMarketplaceProceduralScene } = await import("../bg3d/studio-marketplace-procedural-scene");
    const runtimeRef = recipe
      ? ("recipeId" in recipe ? recipe.recipeId : recipe.runtimeRef)
      : STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID;
    const scene = prepareStudioMarketplaceProceduralScene(
      runtimeRef,
      {
        isCurrent: () => actions.isCurrent() && actions.canMutate(),
        ...(provenance ? { provenance } : {}),
      },
    );
    if (!actions.isCurrent() || !actions.canMutate()) {
      return { status: "unsupported", message: "작업 대상이 바뀌어 3D 장면 열기를 취소했어요." };
    }
    actions.openBackground3d();
    actions.setInitialScene(scene);
    const label = recipe?.name ?? pack.metadata?.name ?? "절차형 3D 스타터";
    return { status: "opened", message: `${label} 장면을 3D 편집기에 준비했어요. 구도를 확인하고 컷에 삽입하세요.` };
  }
  actions.openBackground3d();
  return { status: "opened", message: "배경 3D 도형·절차형 카탈로그를 열었어요. 원하는 항목을 직접 선택해 장면에 추가하세요." };
}

export async function confirmStudioMarketplacePackSync(
  synchronize: () => Promise<{ message: string }>, guard: StudioMarketplaceInstallGuard,
  onSuccess: () => void, onFailure: (issue: string) => void,
): Promise<{ status: "synchronized"; message: string }> {
  guard.assertCurrent();
  try {
    const synchronized = await synchronize();
    guard.assertCurrent();
    onSuccess();
    return { status: "synchronized", message: synchronized.message };
  } catch (caught: unknown) {
    guard.assertCurrent();
    const issue = caught instanceof Error && caught.message.trim()
      ? caught.message : "계정 라이브러리의 설치 확인을 동기화하지 못했어요.";
    onFailure(issue);
    throw caught;
  }
}
