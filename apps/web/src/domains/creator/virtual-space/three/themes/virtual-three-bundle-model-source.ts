import { prepareVerifiedBg3dModelRecord } from "../../../bg3d/bg3d-model-library";
import { loadStudioBg3dBundleThemePackRecord, studioBg3dBundleAssetRights } from "../../../bg3d/studio-bg3d-bundle-asset-loader";
import {
  findStudioBg3dBundleAsset,
  getLoadedStudioBg3dBundleThemePacks,
  getStudioBg3dBundleThemePacksPublicationRevision,
  loadStudioBg3dBundleThemePacks,
  studioBg3dBundleAssetUrl,
  type StudioBg3dBundleThemePackAsset,
  type StudioBg3dBundleThemePacks,
} from "../../../bg3d/studio-bg3d-bundle-theme-packs";
import type { StudioBg3dAttachmentRights } from "../../../bg3d/studio-bg3d-scene-document";
import { assertActive, awaitForCaller } from "./virtual-three-model-load-guard";
import type { VirtualThreeVerifiedThemeModelSource } from "./virtual-three-theme-model-source";
import type { VirtualThreeThemeModelRefBundle } from "./virtual-three-theme-types";

/** 묶음 상품을 선택한 시점의 권리와 실제 설치할 모델의 발행 세대를 함께 확인한다. */
export async function loadBundleSource(
  ref: VirtualThreeThemeModelRefBundle,
  signal?: AbortSignal,
): Promise<VirtualThreeVerifiedThemeModelSource> {
  assertActive(signal);
  const data = await awaitForCaller(loadStudioBg3dBundleThemePacks(), signal);
  assertActive(signal);
  const asset = data.assets.find((candidate) => candidate.id === ref.assetId);
  const pack = asset ? data.packs[asset.packIndex] : undefined;
  if (!asset || asset.sha256 !== ref.expectedSha256 || asset.bytes !== ref.byteLength
    || !pack?.catalogIds.includes(ref.catalogId) || pack.rights?.commercialUse !== true) {
    throw new TypeError("3D 테마 모델의 현재 팩, 권리, 해시, 크기가 카탈로그와 달라요.");
  }
  const identityOf = (snapshot: StudioBg3dBundleThemePacks, item: StudioBg3dBundleThemePackAsset) => JSON.stringify([
    item.id, item.sha256, item.bytes, item.path, studioBg3dBundleAssetUrl(item, snapshot),
    snapshot.packs[item.packIndex]?.catalogIds, snapshot.packs[item.packIndex]?.ingestPackIds,
    studioBg3dBundleAssetRights(item, snapshot),
  ]);
  const rightsIdentity = (rights: StudioBg3dAttachmentRights) => JSON.stringify([
    rights.status, rights.commercialUse, rights.attributionRequired, rights.licenseName ?? null,
    rights.attribution ?? null,
  ]);
  const expectedRights = rightsIdentity(studioBg3dBundleAssetRights(asset, data));
  const expectedIdentity = identityOf(data, asset);
  let admittedPublicationRevision: number | null = null;
  const assertCurrent = () => {
    const current = findStudioBg3dBundleAsset(ref.assetId);
    const snapshot = getLoadedStudioBg3dBundleThemePacks();
    if (!current || !snapshot || (admittedPublicationRevision !== null
      && getStudioBg3dBundleThemePacksPublicationRevision() !== admittedPublicationRevision)
      || identityOf(snapshot, current) !== expectedIdentity) {
      throw new TypeError("3D 테마 모델을 준비하는 동안 출처 또는 권리가 변경됐어요.");
    }
  };
  const record = await awaitForCaller(loadStudioBg3dBundleThemePackRecord(
    ref.assetId, signal, "worker", prepareVerifiedBg3dModelRecord,
  ), signal);
  assertActive(signal);
  if (!record || record.contentHash !== ref.expectedSha256 || record.byteSize !== ref.byteLength
    || record.blob.size !== ref.byteLength || record.rights.commercialUse !== true
    || rightsIdentity(record.rights) !== expectedRights) {
    throw new TypeError("3D 테마 모델의 검증된 바이트가 현재 참조와 달라요.");
  }
  // record loader의 정상 카탈로그 재조회까지 끝난 최종 발행 세대를 설치 대기 기준으로 고정한다.
  admittedPublicationRevision = getStudioBg3dBundleThemePacksPublicationRevision();
  assertCurrent();
  return {
    ref, blob: record.blob, contentHash: record.contentHash,
    byteLength: record.byteSize, metrics: record.validatorMetrics, rights: record.rights, assertCurrent,
  };
}
