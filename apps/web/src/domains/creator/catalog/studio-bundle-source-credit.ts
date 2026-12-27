import { requireStudioBundleSourceCredit, type StudioBundleSourceCredit } from "@toonstudio/contracts/studio-bundle-source-credit";

import { createStudioCommunityAssetCredit, type StudioCommunityAssetCredit } from "../workspace/community-asset-license";
import {
  peekSerialReverseAssetMetadata,
  readSerialReverseAssetMetadata,
  type SerialReverseAssetMetadata,
} from "../assets/serial-reverse-asset-store";
import type { StudioAsset, StudioAssetRightsMetadata } from "../assets/asset-library";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import type { StudioBundleAsset } from "../workspace/bundle-asset-delivery";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import type { El, FrameEl, ImageEl } from "../studio-element-model";

export { parseStudioBundleSourceCredit, requireStudioBundleSourceCredit, studioBundleCreditMatchesSource, type StudioBundleSourceCredit } from "@toonstudio/contracts/studio-bundle-source-credit";

export function createStudioBundleSourceCredit(asset: StudioBundleAsset, contentHash: string): StudioBundleSourceCredit {
  if (contentHash !== `sha256:${asset.sha256}`) throw new TypeError("번들 원본의 콘텐츠 해시가 달라요.");
  return requireStudioBundleSourceCredit({
    schema: "toonstudio.bundle-source-credit.v1", assetId: asset.id, ledgerPackId: asset.rights.ledgerPackId,
    contentHash, sourceUrl: asset.sourceUrl, provider: asset.provider,
    renderPath: `/assets/studio/bundle-renders-v1/${asset.path}`,
    licenseId: asset.licenseId, licenseUrl: asset.licenseUrl, licenseName: asset.rights.licenseName,
    serve: asset.rights.serve, status: asset.rights.status,
    commercialUse: asset.rights.commercialUse, attributionRequired: asset.rights.attributionRequired,
  });
}

/** 저장 입력과 SQLite 행이 같은 검증기를 사용하며 다른 바이트의 출처 기록을 붙이지 못한다. */
export function studioBundleAssetRights(credit: StudioBundleSourceCredit): StudioAssetRightsMetadata {
  return { sourceKind: "imported", sourceId: credit.assetId, licenseId: `creator-bundle-ledger:${credit.ledgerPackId}`,
    licenseLabel: credit.licenseName, licenseUrl: credit.licenseUrl, attributionRequired: credit.attributionRequired,
    attributionText: `${credit.provider} — ${credit.sourceUrl}`, rightsConfirmed: true };
}

export function studioBundleSourceCreditProperties(input: { readonly bundleSourceCredit?: unknown; readonly contentHash?: unknown; readonly rights?: unknown }): { readonly bundleSourceCredit?: StudioBundleSourceCredit } {
  if (input.bundleSourceCredit === undefined) return {};
  const credit = requireStudioBundleSourceCredit(input.bundleSourceCredit);
  if (input.contentHash !== credit.contentHash) throw new TypeError("번들 출처 기록과 이미지 콘텐츠 해시가 달라요.");
  const rights = input.rights;
  if (!rights || typeof rights !== "object" || Array.isArray(rights)
    || Object.entries(studioBundleAssetRights(credit)).some(([key, value]) => !Object.hasOwn(rights, key) || Reflect.get(rights, key) !== value)) throw new TypeError("번들 출처 기록과 소재 권리 메타데이터가 달라요.");
  return { bundleSourceCredit: credit };
}

export type StudioAssetInsertMetadataPatch =
  Pick<ImageEl, "bundleSourceCredit" | "communityAssetCredit" | "sourceRights" | "aiProvenance"> & { name?: string };

type AddImage = (
  src: string,
  width: number,
  height: number,
  provenance?: StudioPublishAiProvenance | undefined,
  animated?: boolean,
  patch?: StudioAssetInsertMetadataPatch,
) => boolean;

function deriveRightsMetadataPatch(input: {
  readonly id?: string;
  readonly createdAt?: number;
  readonly contentHash?: unknown;
  readonly rights?: StudioAssetRightsMetadata;
}): Pick<ImageEl, "communityAssetCredit" | "aiProvenance"> {
  const rights = input.rights;
  if (!rights) return {};
  const patch: {
    communityAssetCredit?: StudioCommunityAssetCredit;
    aiProvenance?: StudioPublishAiProvenance;
  } = {};
  if (rights.sourceKind === "ai-generated") {
    const parts = rights.attributionText.split("·").map((segment) => segment.trim()).filter(Boolean);
    patch.aiProvenance = {
      ...(rights.sourceId ? { assetId: rights.sourceId } : {}),
      action: "generated",
      ...(parts[1] ? { provider: parts[1] } : {}),
      ...(parts[2] ? { model: parts[2] } : {}),
      ...(typeof input.createdAt === "number" && Number.isFinite(input.createdAt)
        ? { createdAt: new Date(input.createdAt).toISOString() }
        : {}),
    };
  }
  if (rights.rightsConfirmed && typeof rights.licenseId === "string" && rights.licenseId.trim()) {
    const normalizedLicense = rights.licenseId.trim().toLowerCase();
    const mappedLicense = normalizedLicense === "toonstudio-first-party-generated"
      ? "toonstudio-standard"
      : normalizedLicense;
    const authorFromAttribution = rights.attributionText.split(/[—·]/u)[0]?.trim() || "";
    const resolvedVersion =
      (typeof rights.version === "string" && rights.version.trim())
      || (typeof input.contentHash === "string" && input.contentHash.trim())
      || "1.0.0";
    const credit = createStudioCommunityAssetCredit({
      assetId: rights.sourceId ?? input.id ?? "studio-asset",
      assetVersion: resolvedVersion,
      authorName: authorFromAttribution || "ToonStudio",
      license: mappedLicense,
      licenseLabel: rights.licenseLabel,
      licenseUrl: rights.licenseUrl ?? undefined,
      attributionText: rights.attributionText,
      containsAi: rights.sourceKind === "ai-generated",
    });
    if (credit) patch.communityAssetCredit = credit;
  }
  return patch;
}

/** 번들 출처가 없어도 소재 이름과 확인된 권리·AI 출처 메타데이터를 캔버스 이미지 요소로 보존한다. */
export function studioAssetInsertMetadataPatch(input: {
  readonly id?: string;
  readonly name?: unknown;
  readonly createdAt?: number;
  readonly contentHash?: unknown;
  readonly bundleSourceCredit?: unknown;
  readonly rights?: StudioAssetRightsMetadata;
  readonly communityAssetCredit?: StudioCommunityAssetCredit;
  readonly aiProvenance?: StudioPublishAiProvenance;
}): StudioAssetInsertMetadataPatch {
  const trimmedName = typeof input.name === "string" ? input.name.trim() : "";
  if (input.bundleSourceCredit !== undefined) {
    const properties = studioBundleSourceCreditProperties(input);
    return { ...(trimmedName ? { name: trimmedName } : {}), ...properties };
  }
  const derived = deriveRightsMetadataPatch(input);
  const communityAssetCredit = input.communityAssetCredit ?? derived.communityAssetCredit;
  const aiProvenance = input.aiProvenance ?? derived.aiProvenance;
  return {
    ...(trimmedName ? { name: trimmedName } : {}),
    ...(communityAssetCredit ? { communityAssetCredit } : {}),
    ...(aiProvenance ? { aiProvenance } : {}),
  };
}

function serialMetadataPatch(
  meta: SerialReverseAssetMetadata | null,
): (Pick<ImageEl, "sourceRights" | "aiProvenance"> & { name?: string }) | null {
  if (!meta) return null;
  return {
    name: meta.name,
    sourceRights: meta.sourceRights,
    ...(meta.aiProvenance ? { aiProvenance: meta.aiProvenance } : {}),
  };
}

function peekSerialMetadataForAsset(asset: StudioAsset): SerialReverseAssetMetadata | null {
  return peekSerialReverseAssetMetadata(asset.id)
    ?? (asset.contentHash ? peekSerialReverseAssetMetadata(asset.contentHash) : null);
}

function mergeInsertPatch(
  base: StudioAssetInsertMetadataPatch,
  serial: (Pick<ImageEl, "sourceRights" | "aiProvenance"> & { name?: string }) | null,
): StudioAssetInsertMetadataPatch {
  if (!serial) return base;
  return {
    ...base,
    ...(serial.name ? { name: serial.name } : {}),
    sourceRights: serial.sourceRights,
    ...(serial.aiProvenance ? { aiProvenance: serial.aiProvenance } : {}),
  };
}

/** 번들 출처·권리·역자산화 메타데이터를 함께 보존해 캔버스에 이미지를 삽입한다. */
export function insertStudioAssetWithBundleCredit(asset: StudioAsset, addImage: AddImage): boolean {
  const serialPatch = serialMetadataPatch(peekSerialMetadataForAsset(asset));
  const patch = mergeInsertPatch(studioAssetInsertMetadataPatch(asset), serialPatch);
  if (Object.keys(patch).length === 0) return addImage(asset.dataUrl, asset.width, asset.height);
  return addImage(asset.dataUrl, asset.width, asset.height, serialPatch?.aiProvenance, false, patch);
}

/** 저장소에서 연재 역자산화 메타데이터를 읽은 뒤 name·sourceRights·aiProvenance를 복원해 삽입한다. */
export async function insertStudioAssetWithProvenance(
  asset: StudioAsset,
  addImage: AddImage,
  store?: StudioAsyncKeyValueStore,
): Promise<boolean> {
  const serialMeta = (await readSerialReverseAssetMetadata(asset.id, store))
    ?? (asset.contentHash ? await readSerialReverseAssetMetadata(asset.contentHash, store) : null);
  const serialPatch = serialMetadataPatch(serialMeta);
  const patch = mergeInsertPatch(studioAssetInsertMetadataPatch(asset), serialPatch);
  if (Object.keys(patch).length === 0) return addImage(asset.dataUrl, asset.width, asset.height);
  return addImage(asset.dataUrl, asset.width, asset.height, serialPatch?.aiProvenance, false, patch);
}

export function canonicalizeStudioBundleCreditElement(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("bundleSourceCredit" in value) || value.bundleSourceCredit === undefined) return value;
  if (!("type" in value) || (value.type !== "image" && value.type !== "frame")) throw new TypeError("번들 출처는 이미지·프레임 배경에만 기록할 수 있어요.");
  const credit = requireStudioBundleSourceCredit(value.bundleSourceCredit);
  const source = value.type === "image" && "src" in value ? value.src : "bg" in value ? value.bg : undefined;
  if (typeof source !== "string" || !source) throw new TypeError("번들 출처에 연결된 이미지가 없어요.");
  return { ...value, bundleSourceCredit: credit };
}

export function studioBundleFrameBackgroundPatch(source: { readonly bundleSourceCredit?: StudioBundleSourceCredit }, bg: string): Pick<FrameEl, "bg" | "bundleSourceCredit" | "aiProvenance"> {
  return { bg, bundleSourceCredit: source.bundleSourceCredit === undefined ? undefined : requireStudioBundleSourceCredit(source.bundleSourceCredit),
    ...(source.bundleSourceCredit ? { aiProvenance: undefined } : {}) };
}

/** 프레임의 배경 소스를 바꿀 때 이전 번들 권리 기록을 같은 커밋에서 해제한다. */
export function applyStudioBundleSourcePatch(element: El, patch: Partial<El>): El {
  const replacesBackground = element.type === "frame" && Object.hasOwn(patch, "bg")
    && Reflect.get(patch, "bg") !== element.bg && !Object.hasOwn(patch, "bundleSourceCredit");
  return { ...element, ...patch, ...(replacesBackground ? { bundleSourceCredit: undefined } : {}) } as El;
}
