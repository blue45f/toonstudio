import { Suspense, useEffect } from "react";

import { completeStudioAssetInsertion } from "./assets/asset-insertion-outcome";
import { insertStudioAssetWithBundleCredit } from "./catalog/studio-bundle-source-credit";
import {
  StudioAssetMenuPanel,
} from "./studio-page-lazy-ui";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";
import { useStudioCommunityMarketplaceInitialView } from "./workspace/use-studio-community-marketplace-initial-view";

import type { StudioAsset } from "./assets/asset-library";
import type { StudioToolBeltContentProps } from "./StudioToolBeltContent";
import { useT } from "@/shared/lib/i18n";

export interface StudioAssetLegacyPanelProps {
  readonly toolBelt: StudioToolBeltContentProps;
}

export function StudioAssetLegacyPanel({
  toolBelt,
}: StudioAssetLegacyPanelProps) {
  const t = useT();
  const communityMarketplaceInitialView =
    useStudioCommunityMarketplaceInitialView();
  const {
    assetFavoriteOnly,
    assetFavoriteState,
    assetGenerating,
    assetPrompt,
    assetPromptName,
    assetPromptQuality,
    assetPromptSize,
    assets,
    assetSearchQuery,
    assetsLoading,
    assetSortOrder,
    assetTab,
    publishingId,
    renamingAssetId,
    renamingAssetName,
    setAssetFavoriteOnly,
    setAssetPrompt,
    setAssetPromptName,
    setAssetPromptQuality,
    setAssetPromptSize,
    setAssetSearchQuery,
    setAssetSortOrder,
    setAssetTab,
    setMenu,
    setRenamingAssetId,
    setRenamingAssetName,
    shared,
    sharedError,
    sharedHasMore,
    sharedLoading,
    sharedLoadingMore,
  } = toolBelt;
  const {
    addRenderedImage,
    insertSavedBg3dMaterial,
    handleRenameAsset,
    loadMoreSharedAssets,
    loadSharedAssets,
    onDeleteAsset,
    onDeleteSharedAsset,
    onGenerateAsset,
    onReportSharedAsset,
    onShareAsset,
    onUploadAsset, onSavedLocalAsset,
    onUseSharedAsset,
    toggleAssetFavorite,
  } = toolBelt.stableHandlers;

  useEffect(() => {
    void import("./assets/serial-reverse-asset-store")
      .then((mod) => mod.loadSerialReverseAssetCache())
      .catch(() => undefined);
  }, []);

  return (
    <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.assetLibrary", "소재 서재를 여는 중...")} />}>
      <StudioAssetMenuPanel
        assetTab={assetTab}
        setAssetTab={setAssetTab}
        communityMarketplaceInitialView={communityMarketplaceInitialView}
        onUploadAsset={onUploadAsset} onSavedLocalAsset={onSavedLocalAsset}
        assetPrompt={assetPrompt}
        setAssetPrompt={setAssetPrompt}
        assetPromptName={assetPromptName}
        setAssetPromptName={setAssetPromptName}
        assetPromptSize={assetPromptSize}
        setAssetPromptSize={setAssetPromptSize}
        assetPromptQuality={assetPromptQuality}
        setAssetPromptQuality={setAssetPromptQuality}
        assetGenerating={assetGenerating}
        onGenerateAsset={onGenerateAsset}
        assetSearchQuery={assetSearchQuery}
        setAssetSearchQuery={setAssetSearchQuery}
        assetSortOrder={assetSortOrder}
        setAssetSortOrder={setAssetSortOrder}
        favoriteState={assetFavoriteState}
        favoriteOnly={assetFavoriteOnly}
        setFavoriteOnly={setAssetFavoriteOnly}
        onToggleFavorite={toggleAssetFavorite}
        assets={assets}
        assetsLoading={assetsLoading}
        renamingAssetId={renamingAssetId}
        setRenamingAssetId={setRenamingAssetId}
        renamingAssetName={renamingAssetName}
        setRenamingAssetName={setRenamingAssetName}
        handleRenameAsset={handleRenameAsset}
        onUseLocalBg3dAsset={insertSavedBg3dMaterial
          ? (asset) => insertSavedBg3dMaterial(asset, { closeMenu: true }) : undefined}
        onUseLocalAsset={(asset: StudioAsset) => completeStudioAssetInsertion(
          () => insertStudioAssetWithBundleCredit(asset, addRenderedImage),
          () => setMenu(null),
        )}
        onShareAsset={onShareAsset}
        onDeleteAsset={onDeleteAsset}
        publishingId={publishingId}
        shared={shared}
        sharedLoading={sharedLoading}
        sharedLoadingMore={sharedLoadingMore}
        sharedHasMore={sharedHasMore}
        sharedError={sharedError}
        loadSharedAssets={loadSharedAssets}
        loadMoreSharedAssets={loadMoreSharedAssets}
        onUseSharedAsset={onUseSharedAsset}
        onDeleteSharedAsset={onDeleteSharedAsset}
        onReportSharedAsset={onReportSharedAsset}
      />
    </Suspense>
  );
}
