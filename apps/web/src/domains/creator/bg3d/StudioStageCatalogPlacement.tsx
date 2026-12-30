"use no memo";
import { useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StageGenreChoice } from "./studio-stage-genre";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import type { StudioStagePreviewSurface } from "./StudioStageScenePreview";
import { StudioStageCatalogShelf } from "./StudioStageCatalogShelf";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { recoverStageBundle } from "./studio-stage-bundle-recovery";
import { isStageSetLocation, planStageBundleLayout } from "./studio-stage-bundle-layout";
import { captureStageBundleSelection, placedStageCatalogEntries, type StudioStageCatalogHost } from "./studio-stage-catalog-selection";
import {
  resolveGenreStarterBundleSpawnPlan,
  type StudioStageGenreStarterBundle,
  type StudioStageVerifiedMcpAssetEntry,
} from "./studio-stage-mcp-asset-packs";

export type AddStudioStageModels = (label: string, models: readonly StageSpawnSpec[], isCurrent?: () => boolean) => Promise<void>;

interface Props {
  readonly h: StudioStageCatalogHost;
  readonly busy: boolean;
  readonly genre?: StageGenreChoice | null;
  readonly profile: "desktop" | "mobile";
  readonly onNotice: (message: string) => void;
  readonly onSpawnProp?: (prop: StudioStageActorCatalogEntry) => Promise<boolean>;
  readonly onSpawnBundle: (label: string, models: readonly StageSpawnSpec[], isCurrent: () => boolean) => Promise<void>;
  readonly placed?: readonly StudioStageVerifiedMcpAssetEntry[];
  readonly preview?: StudioStagePreviewSurface | null;
  readonly browse?: "sets" | "props";
}

/** 두 편집 화면 모두 같은 묶음과 누락 기준을 사용하고, 내려받는 중 바뀐 원고에는 추가하지 않는다. */
export function StudioStageCatalogPlacement({
  h, busy, genre = null, profile, onNotice, onSpawnProp, onSpawnBundle, placed = placedStageCatalogEntries(h), preview, browse,
}: Props) {
  const bt = useBilingual("StudioStageCatalogPlacement");
  const [includeExisting, setIncludeExisting] = useState(false);
  const placementPending = useRef(false);
  const handleSpawnMcpAsset = async (item: StudioStageVerifiedMcpAssetEntry) => {
    if (busy || placementPending.current) return;
    if (isStageSetLocation(item)) {
      const { isCurrent } = captureStageBundleSelection(h);
      return placeSet(bt(item.labelKo, item.labelEn), [item], isCurrent);
    }
    placementPending.current = true;
    try {
      if (onSpawnProp) await onSpawnProp(item);
      else await onSpawnBundle(bt(item.labelKo, item.labelEn), [{ entry: item }], captureStageBundleSelection(h).isCurrent);
    } finally {
      placementPending.current = false;
    }
  };

  const handleSpawnGenreBundle = async (bundle: StudioStageGenreStarterBundle) => {
    if (busy || placementPending.current) return;
    const selection = captureStageBundleSelection(h);
    const plan = resolveGenreStarterBundleSpawnPlan(bundle.id, includeExisting ? [] : selection.ids, profile);
    if (plan.length === 0) {
      onNotice(bt("이 묶음의 소재가 모두 있어요. 한 세트 더 놓으려면 ‘묶음에 이미 있는 소재도 추가’를 켜세요.",
        "All items are in the scene. Turn on “Include existing items when adding sets” to add another set."));
      return;
    }
    return placeSet(bt(bundle.labelKo, bundle.labelEn), plan, selection.isCurrent,
      includeExisting ? undefined : resolveGenreStarterBundleSpawnPlan(bundle.id, [], profile));
  };

  const placeSet = async (
    label: string, plan: readonly StudioStageVerifiedMcpAssetEntry[], isCurrent: () => boolean,
    full?: readonly StudioStageVerifiedMcpAssetEntry[],
  ) => {
    placementPending.current = true;
    try {
      if (!isCurrent()) {
        onNotice(bt("편집이 끝나면 묶음을 다시 골라 주세요.", "Finish editing before placing this set."));
        return;
      }
      const recovery = full && recoverStageBundle(h, full, plan);
      if (recovery === null) {
        onNotice(bt("원래 자리를 확인할 수 없어 그대로 두었어요. 받침 하나를 보이게 선택하고 자리를 비워 주세요.",
          "Set unchanged. Select one visible support and clear its surface, then try again."));
        return;
      }
      const models = recovery?.models ?? planStageBundleLayout(plan);
      if (models.length !== plan.length) {
        onNotice(bt("빈자리를 확인하지 못해 묶음을 놓지 않았어요.", "Couldn’t place this set safely. The scene is unchanged."));
        return;
      }
      let changed = false;
      const current = () => {
        if (!isCurrent() || !recovery?.isCurrent()) changed = true;
        return !changed;
      };
      await onSpawnBundle(label, models, recovery ? current : isCurrent);
      if (changed) onNotice(bt("장면이 바뀌어 추가하지 않았어요. 받침을 확인하고 묶음을 다시 골라 주세요.",
        "The scene changed. Check the support and try again."));
    } catch {
      onNotice(bt("묶음을 불러오지 못했어요. 장면을 확인한 뒤 다시 골라 주세요.",
        "Couldn’t load the set. Check the scene and try again."));
    } finally {
      placementPending.current = false;
    }
  };

  return <StudioStageCatalogShelf genre={genre} busy={busy} onItem={handleSpawnMcpAsset} onBundle={handleSpawnGenreBundle}
    profile={profile} placed={placed.map(entry => entry.id)} includeExisting={includeExisting}
    onIncludeExisting={setIncludeExisting} preview={preview} browse={browse} />;
}
