/** 소재를 원고에 넣은 기록. 정렬에만 쓰고 이 기기에만, 계정마다 따로 남긴다. */
import { useSyncExternalStore } from "react";

import {
  createMaterialUsageLedger,
  loadMaterialUsageLedger,
  materialUsageStorageKey,
  recordMaterialUse,
  saveMaterialUsageLedger,
  type MaterialKind,
  type MaterialUsageLedger,
  type MaterialUsageStorage,
} from "../workspace/material-usage";

import type { StudioAsset } from "./asset-library";

import { getAuthUserId, listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";

export type StudioAssetUseOrigin = "local" | "community";

const EMPTY_LEDGER = createMaterialUsageLedger();
const subscribers = new Set<() => void>();
let snapshot: { readonly key: string; readonly ledger: MaterialUsageLedger } | null = null;

/** 찜 목록과 같은 모양의 id. 내 소재와 공유 소재의 id가 같아도 섞이지 않는다. */
export function studioAssetUseId(origin: StudioAssetUseOrigin, assetId: string): string {
  return `${origin}:${assetId}`;
}

function browserStorage(): MaterialUsageStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readLedger(): MaterialUsageLedger {
  const userId = getAuthUserId();
  const key = materialUsageStorageKey(userId);
  if (snapshot?.key !== key) snapshot = { key, ledger: loadMaterialUsageLedger(browserStorage(), userId) };
  return snapshot.ledger;
}

export function recordStudioAssetUse(
  origin: StudioAssetUseOrigin,
  assetId: string,
  kind: MaterialKind = "image",
): void {
  const userId = getAuthUserId();
  const storage = browserStorage();
  // 다른 탭이 그사이 남긴 기록을 덮지 않게 저장된 것부터 다시 읽는다.
  const previous = storage ? loadMaterialUsageLedger(storage, userId) : readLedger();
  const next = recordMaterialUse(previous, studioAssetUseId(origin, assetId), kind);
  snapshot = { key: materialUsageStorageKey(userId), ledger: saveMaterialUsageLedger(storage, userId, next) };
  for (const notify of subscribers) notify();
}

/** 원고에 넣은 그림이 내 소재면 기록한다. 누르기·끌어 놓기·3D 소재가 모두 그림 주소만 남기므로 주소로 찾는다. */
export function recordStudioLocalAssetUse(assets: readonly StudioAsset[], src: string): void {
  const asset = assets.find((candidate) => candidate.dataUrl === src);
  if (asset) recordStudioAssetUse("local", asset.id, asset.kind === "bg3d" ? "3d" : "image");
}

function subscribe(notify: () => void): () => void {
  // 아무도 보지 않는 동안 다른 탭이 남긴 기록은 창을 다시 열 때 읽는다. 저장소가 막혀 있으면 기억해 둔 것이 전부다.
  if (subscribers.size === 0 && browserStorage()) snapshot = null;
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== snapshot?.key) return;
    snapshot = null;
    notify();
  };
  subscribers.add(notify);
  authListeners.add(notify);
  window.addEventListener("storage", onStorage);
  return () => {
    subscribers.delete(notify);
    authListeners.delete(notify);
    window.removeEventListener("storage", onStorage);
  };
}

/** 지금 계정의 기록. 소재를 넣거나 계정이 바뀌면 다시 그린다. */
export function useStudioAssetUsage(): MaterialUsageLedger {
  return useSyncExternalStore(subscribe, readLedger, () => EMPTY_LEDGER);
}
