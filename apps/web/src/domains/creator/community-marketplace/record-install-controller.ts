import { useLayoutEffect, type MutableRefObject, type RefObject } from "react";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import type { StudioAsset } from "../assets/asset-library";
import {
  createStudioMarketplaceRecordProvenance,
  type StudioMarketplaceImageAsset,
  type StudioMarketplaceRecordProvenance,
} from "../assets/marketplace-assets";
import type { StudioCreatorPackInstallState } from "../studio-creator-pack-runtime";
import { restoreButtonFocusIfUnclaimed } from "./marketplace-constants";

/**
 * 작업이 끝나면 누른 단추로 초점을 되돌린다. 단추가 켜진 화면이 그려지는 즉시 돌아야 한다. 화면을 그린 뒤에 늦게 돌면,
 * 켜지자마자 누른 작업의 표시를 누르기 전 화면의 값으로 지워 버린다.
 */
export function useRecordFocusRestoreEffects({
  installFocusRestoreRef,
  installPending,
  cloudSyncPending,
  publicActionPending,
  installActionButtonRef,
  installState,
  refreshToken,
  cloudSyncFocusRestoreRef,
  cloudSyncSucceededRef,
  cloudSyncButtonRef,
  cloudSyncFocusOriginRef,
  cloudSyncIssue,
  assetFocusRestoreRef,
  assetActionButtonRef,
}: {
  readonly installFocusRestoreRef: MutableRefObject<boolean>;
  readonly installPending: boolean;
  readonly cloudSyncPending: boolean;
  readonly publicActionPending: "asset" | "install" | null;
  readonly installActionButtonRef: RefObject<HTMLButtonElement | null>;
  readonly installState: StudioCreatorPackInstallState | null;
  readonly refreshToken: number;
  readonly cloudSyncFocusRestoreRef: MutableRefObject<boolean>;
  readonly cloudSyncSucceededRef: MutableRefObject<boolean>;
  readonly cloudSyncButtonRef: RefObject<HTMLButtonElement | null>;
  readonly cloudSyncFocusOriginRef: MutableRefObject<HTMLButtonElement | null>;
  readonly cloudSyncIssue: string | null;
  readonly assetFocusRestoreRef: MutableRefObject<boolean>;
  readonly assetActionButtonRef: RefObject<HTMLButtonElement | null>;
}) {
  useLayoutEffect(() => {
    if (!installFocusRestoreRef.current || installPending || cloudSyncPending || publicActionPending !== null) return;
    const button = installActionButtonRef.current;
    if (!button?.isConnected || button.disabled) return;
    restoreButtonFocusIfUnclaimed(button);
    installFocusRestoreRef.current = false;
  }, [
    cloudSyncPending,
    installActionButtonRef,
    installFocusRestoreRef,
    installPending,
    installState,
    publicActionPending,
    refreshToken,
  ]);

  useLayoutEffect(() => {
    if (!cloudSyncFocusRestoreRef.current || cloudSyncPending || installPending) return;
    const button = cloudSyncSucceededRef.current ? installActionButtonRef.current : cloudSyncButtonRef.current;
    if (!button?.isConnected || button.disabled) return;
    const active = document.activeElement;
    if (active === cloudSyncFocusOriginRef.current && active !== button) button.focus();
    else restoreButtonFocusIfUnclaimed(button);
    cloudSyncFocusRestoreRef.current = false;
    cloudSyncFocusOriginRef.current = null;
  }, [
    cloudSyncButtonRef,
    cloudSyncFocusOriginRef,
    cloudSyncFocusRestoreRef,
    cloudSyncIssue,
    cloudSyncPending,
    cloudSyncSucceededRef,
    installActionButtonRef,
    installPending,
  ]);

  useLayoutEffect(() => {
    if (!assetFocusRestoreRef.current || publicActionPending !== null) return;
    const button = assetActionButtonRef.current;
    if (!button?.isConnected || button.disabled) return;
    restoreButtonFocusIfUnclaimed(button);
    assetFocusRestoreRef.current = false;
  }, [assetActionButtonRef, assetFocusRestoreRef, publicActionPending]);
}

export interface InstallActionResult {
  readonly status: string;
  readonly message: string;
}

export async function runAssetInsertAction({
  selectedAsset,
  onUseAsset,
  publicActionPending,
  publicActionControllerRef,
  assetFocusRestoreRef,
  assetActionButtonRef,
  publicActionGenerationRef,
  setPublicActionPending,
  revalidateExactPublicRecord,
  createAssetRecord,
  onStatus,
  formatSuccessMessage,
  formatRejectedMessage,
  formatErrorMessage,
}: {
  readonly selectedAsset: StudioMarketplaceImageAsset | null;
  readonly onUseAsset?: (asset: StudioAsset) => boolean;
  readonly publicActionPending: "asset" | "install" | null;
  readonly publicActionControllerRef: MutableRefObject<AbortController | null>;
  readonly assetFocusRestoreRef: MutableRefObject<boolean>;
  readonly assetActionButtonRef: RefObject<HTMLButtonElement | null>;
  readonly publicActionGenerationRef: MutableRefObject<number>;
  readonly setPublicActionPending: (next: "asset" | "install" | null) => void;
  readonly revalidateExactPublicRecord: (
    controller: AbortController,
    generation: number,
  ) => Promise<CreatorMarketplaceResourceRecord | null>;
  readonly createAssetRecord: (
    asset: StudioMarketplaceImageAsset,
    signal: AbortSignal,
    provenance?: StudioMarketplaceRecordProvenance,
  ) => Promise<StudioAsset>;
  readonly onStatus: (message: string, error: boolean) => void;
  readonly formatSuccessMessage: (asset: StudioMarketplaceImageAsset) => string;
  readonly formatRejectedMessage: (asset: StudioMarketplaceImageAsset) => string;
  readonly formatErrorMessage: (caught: unknown) => string;
}): Promise<void> {
  if (!selectedAsset || !onUseAsset || publicActionPending || publicActionControllerRef.current) return;
  assetFocusRestoreRef.current = document.activeElement === assetActionButtonRef.current;
  const generation = publicActionGenerationRef.current + 1;
  publicActionGenerationRef.current = generation;
  const controller = new AbortController();
  publicActionControllerRef.current = controller;
  setPublicActionPending("asset");
  try {
    const current = await revalidateExactPublicRecord(controller, generation);
    if (!current) return;
    const provenance = createStudioMarketplaceRecordProvenance(current);
    const asset = await createAssetRecord(selectedAsset, controller.signal, provenance);
    if (controller.signal.aborted || publicActionGenerationRef.current !== generation) return;
    const inserted = onUseAsset(asset);
    onStatus(inserted ? formatSuccessMessage(selectedAsset) : formatRejectedMessage(selectedAsset), !inserted);
  } catch (caught: unknown) {
    if (controller.signal.aborted || publicActionGenerationRef.current !== generation) return;
    onStatus(formatErrorMessage(caught), true);
  } finally {
    if (publicActionControllerRef.current === controller) publicActionControllerRef.current = null;
    if (publicActionGenerationRef.current === generation) setPublicActionPending(null);
  }
}

export async function runCloudConfirmationRetry({
  canRetry,
  cloudSyncButtonRef,
  cloudSyncFocusOriginRef,
  cloudSyncFocusRestoreRef,
  cloudSyncSucceededRef,
  cloudOperationGenerationRef,
  setCloudSyncPending,
  setCloudSyncIssue,
  verifyInstalled,
  synchronizeVerifiedLocalInstall,
  recordName,
  onStatus,
  formatSyncIssue,
  formatKeptSyncFailed,
}: {
  readonly canRetry: boolean;
  readonly cloudSyncButtonRef: RefObject<HTMLButtonElement | null>;
  readonly cloudSyncFocusOriginRef: MutableRefObject<HTMLButtonElement | null>;
  readonly cloudSyncFocusRestoreRef: MutableRefObject<boolean>;
  readonly cloudSyncSucceededRef: MutableRefObject<boolean>;
  readonly cloudOperationGenerationRef: MutableRefObject<number>;
  readonly setCloudSyncPending: (next: boolean) => void;
  readonly setCloudSyncIssue: (next: string | null) => void;
  readonly verifyInstalled: () => Promise<void>;
  readonly synchronizeVerifiedLocalInstall: () => Promise<string>;
  readonly recordName: string;
  readonly onStatus: (message: string, error: boolean) => void;
  readonly formatSyncIssue: (caught: unknown) => string;
  readonly formatKeptSyncFailed: (issue: string) => string;
}): Promise<void> {
  if (!canRetry) return;
  cloudSyncFocusOriginRef.current = cloudSyncButtonRef.current;
  cloudSyncFocusRestoreRef.current = document.activeElement === cloudSyncFocusOriginRef.current;
  cloudSyncSucceededRef.current = false;
  const generation = cloudOperationGenerationRef.current + 1;
  cloudOperationGenerationRef.current = generation;
  setCloudSyncPending(true);
  setCloudSyncIssue(null);
  try {
    await verifyInstalled();
    const synchronized = await synchronizeVerifiedLocalInstall();
    if (cloudOperationGenerationRef.current !== generation) return;
    cloudSyncSucceededRef.current = true;
    onStatus(`${recordName} · ${synchronized}`, false);
  } catch (caught: unknown) {
    if (cloudOperationGenerationRef.current !== generation) return;
    const issue = formatSyncIssue(caught);
    setCloudSyncIssue(issue);
    onStatus(formatKeptSyncFailed(issue), true);
  } finally {
    if (cloudOperationGenerationRef.current === generation) setCloudSyncPending(false);
  }
}

export async function runInstallPackAction({
  canRun,
  installed,
  cloudAuthenticated,
  recordName,
  installActionButtonRef,
  installFocusRestoreRef,
  cloudOperationGenerationRef,
  publicActionGenerationRef,
  publicActionControllerRef,
  setPublicActionPending,
  setInstallPending,
  setCloudSyncPending,
  setCloudSyncIssue,
  revalidateExactPublicRecord,
  executePackMutation,
  synchronizeVerifiedLocalInstall,
  onStatus,
  onInstallStateChanged,
  formatSyncIssue,
  formatAltKeptSyncFailed,
  formatCaughtError,
}: {
  readonly canRun: boolean;
  readonly installed: boolean;
  readonly cloudAuthenticated: boolean;
  readonly recordName: string;
  readonly installActionButtonRef: RefObject<HTMLButtonElement | null>;
  readonly installFocusRestoreRef: MutableRefObject<boolean>;
  readonly cloudOperationGenerationRef: MutableRefObject<number>;
  readonly publicActionGenerationRef: MutableRefObject<number>;
  readonly publicActionControllerRef: MutableRefObject<AbortController | null>;
  readonly setPublicActionPending: (next: "asset" | "install" | null) => void;
  readonly setInstallPending: (next: boolean) => void;
  readonly setCloudSyncPending: (next: boolean) => void;
  readonly setCloudSyncIssue: (next: string | null) => void;
  readonly revalidateExactPublicRecord: (
    controller: AbortController,
    generation: number,
  ) => Promise<CreatorMarketplaceResourceRecord | null>;
  readonly executePackMutation: (removing: boolean) => Promise<InstallActionResult>;
  readonly synchronizeVerifiedLocalInstall: () => Promise<string>;
  readonly onStatus: (message: string, error: boolean) => void;
  readonly onInstallStateChanged: () => void;
  readonly formatSyncIssue: (caught: unknown) => string;
  readonly formatAltKeptSyncFailed: (message: string, issue: string) => string;
  readonly formatCaughtError: (caught: unknown) => string;
}): Promise<void> {
  if (!canRun) return;
  installFocusRestoreRef.current = document.activeElement === installActionButtonRef.current;
  const removing = installed;
  const operationGeneration = cloudOperationGenerationRef.current + 1;
  cloudOperationGenerationRef.current = operationGeneration;
  const publicGeneration = removing ? null : publicActionGenerationRef.current + 1;
  const publicController = removing ? null : new AbortController();
  if (publicGeneration !== null && publicController) {
    publicActionGenerationRef.current = publicGeneration;
    publicActionControllerRef.current = publicController;
    setPublicActionPending("install");
  }
  setInstallPending(true);
  setCloudSyncIssue(null);
  try {
    if (publicGeneration !== null && publicController) {
      const current = await revalidateExactPublicRecord(publicController, publicGeneration);
      if (!current || cloudOperationGenerationRef.current !== operationGeneration) return;
    }
    const result = await executePackMutation(removing);
    if (cloudOperationGenerationRef.current !== operationGeneration) return;
    const localFailure = ["invalid", "conflict", "full", "storage-error"].includes(result.status);
    if (removing) {
      onStatus(`${recordName} · ${result.message} 계정 라이브러리 멤버십과 과거 설치 확인은 그대로 남아요.`, localFailure);
    } else if ((result.status === "installed" || result.status === "already-installed") && cloudAuthenticated) {
      try {
        setCloudSyncPending(true);
        const synchronized = await synchronizeVerifiedLocalInstall();
        if (cloudOperationGenerationRef.current !== operationGeneration) return;
        onStatus(`${recordName} · ${result.message} ${synchronized}`, false);
      } catch (caught: unknown) {
        if (cloudOperationGenerationRef.current !== operationGeneration) return;
        const issue = formatSyncIssue(caught);
        setCloudSyncIssue(issue);
        onStatus(formatAltKeptSyncFailed(result.message, issue), true);
      } finally {
        if (cloudOperationGenerationRef.current === operationGeneration) setCloudSyncPending(false);
      }
    } else {
      onStatus(
        `${recordName} · ${result.message}${result.status === "installed" && !cloudAuthenticated ? " 로그인하지 않아서 계정 라이브러리에는 기록하지 않았어요." : ""}`,
        localFailure,
      );
    }
    onInstallStateChanged();
  } catch (caught: unknown) {
    if (cloudOperationGenerationRef.current !== operationGeneration) return;
    onStatus(formatCaughtError(caught), true);
  } finally {
    if (publicActionControllerRef.current === publicController) publicActionControllerRef.current = null;
    if (publicGeneration !== null && publicActionGenerationRef.current === publicGeneration) setPublicActionPending(null);
    if (cloudOperationGenerationRef.current === operationGeneration) setInstallPending(false);
  }
}
