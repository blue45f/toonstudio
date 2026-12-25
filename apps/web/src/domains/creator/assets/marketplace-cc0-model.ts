import { STUDIO_CC0_DELIVERY_ROOT, studioCc0AssetUrl } from "./cc0-asset-delivery";
import { findStudioMarketplaceCc0Asset } from "./marketplace-cc0-assets";

import type {
  StudioBg3dMarketplaceProvenance,
  StudioBg3dSceneDocument,
} from "../bg3d/studio-bg3d-scene-document";

export interface StudioMarketplaceModelImportScope {
  readonly isCurrent: () => boolean;
  readonly signal?: AbortSignal;
  readonly provenance?: StudioBg3dMarketplaceProvenance;
}

export interface StudioMarketplaceCc0ManifestDescriptor {
  readonly id: string;
  readonly title?: string;
  readonly name?: string;
  readonly glbUrl?: string;
  readonly relativePath?: string;
  readonly path?: string;
  readonly license?: string;
  readonly author?: string;
  readonly provider?: string;
  readonly bytes?: number;
  readonly sha256?: string;
}

interface VerifiedCc0ModelSource {
  readonly id: string;
  readonly name: string;
  readonly relativePath: string;
  readonly provider: string;
  readonly licenseName: string;
  readonly bytes?: number;
  readonly sha256?: string;
}

export const STUDIO_MARKET_CC0_MODEL_NODE_ID = "market-cc0-model" as const;

const MAX_MANIFEST_GLB_BYTES = 64 * 1024 * 1024;
const CC0_ID_RE = /^[a-z0-9-]{1,200}$/u;
const SHA256_RE = /^[a-f0-9]{64}$/u;

function assertCurrent(scope: StudioMarketplaceModelImportScope): void {
  scope.signal?.throwIfAborted();
  if (!scope.isCurrent()) throw new DOMException("마켓 모델 가져오기를 취소했어요.", "AbortError");
}

function normalizeRuntimeRefId(runtimeRef: string): string {
  return runtimeRef
    .replace(/^studio-3d-asset:cc0\//u, "")
    .replace(/^studio-3d-asset:/u, "");
}

function validateManifestDescriptor(
  runtimeRef: string,
  descriptor: StudioMarketplaceCc0ManifestDescriptor,
): VerifiedCc0ModelSource {
  const id = descriptor.id.trim();
  if (!CC0_ID_RE.test(id)) {
    throw new Error("검증된 마켓 3D 모델 식별자가 아니에요.");
  }
  const refId = normalizeRuntimeRefId(runtimeRef);
  if (refId !== id) {
    throw new Error("요청한 3D 모델과 매니페스트 항목이 일치하지 않아요.");
  }
  const rawLocation = (descriptor.glbUrl ?? descriptor.relativePath ?? descriptor.path ?? "").trim();
  if (!rawLocation || rawLocation.includes("..") || rawLocation.includes("\\") || rawLocation.includes("?") || rawLocation.includes("#")) {
    throw new Error("허용되지 않은 CC0 3D 모델 경로예요.");
  }
  const relativePath = rawLocation.startsWith(STUDIO_CC0_DELIVERY_ROOT)
    ? rawLocation.slice(STUDIO_CC0_DELIVERY_ROOT.length)
    : rawLocation;
  const resolvedUrl = studioCc0AssetUrl(relativePath);
  if (!resolvedUrl.startsWith(STUDIO_CC0_DELIVERY_ROOT) || !resolvedUrl.endsWith(".glb") || resolvedUrl.includes("..")) {
    throw new Error("허용되지 않은 CC0 3D 모델 URL이에요.");
  }
  if (descriptor.bytes !== undefined && (!Number.isSafeInteger(descriptor.bytes) || descriptor.bytes <= 0 || descriptor.bytes > MAX_MANIFEST_GLB_BYTES)) {
    throw new Error("3D 모델 파일 크기 정보가 올바르지 않아요.");
  }
  if (descriptor.sha256 !== undefined && !SHA256_RE.test(descriptor.sha256)) {
    throw new Error("3D 모델 무결성 해시 형식이 올바르지 않아요.");
  }
  const name = (descriptor.title ?? descriptor.name ?? id).trim() || id;
  const provider = (descriptor.author ?? descriptor.provider ?? "CC0 Library").trim() || "CC0 Library";
  const licenseName = (descriptor.license ?? "CC0 1.0").trim() || "CC0 1.0";
  return {
    id,
    name,
    relativePath,
    provider,
    licenseName,
    bytes: descriptor.bytes,
    sha256: descriptor.sha256,
  };
}

function resolveModelSource(
  runtimeRef: string,
  manifestAsset?: StudioMarketplaceCc0ManifestDescriptor,
): VerifiedCc0ModelSource {
  const pinned = findStudioMarketplaceCc0Asset(runtimeRef);
  if (pinned && pinned.kind === "model") {
    return {
      id: pinned.id,
      name: pinned.name,
      relativePath: pinned.path,
      provider: pinned.provider,
      licenseName: "CC0 1.0",
      bytes: pinned.bytes,
      sha256: pinned.sha256,
    };
  }
  if (manifestAsset) {
    return validateManifestDescriptor(runtimeRef, manifestAsset);
  }
  throw new Error("검증된 마켓 3D 모델 참조가 아니에요.");
}

/** Fetch only the immutable, same-origin catalog file, with a streaming byte cap. */
async function readModelBytes(
  path: string,
  expectedBytes: number | undefined,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const url = studioCc0AssetUrl(path);
  if (!url.startsWith(STUDIO_CC0_DELIVERY_ROOT) || !url.endsWith(".glb")) {
    throw new Error("허용되지 않은 CC0 3D 모델 URL이에요.");
  }
  const byteCap = expectedBytes ?? MAX_MANIFEST_GLB_BYTES;
  const response = await fetch(url, { signal, credentials: "same-origin", redirect: "error" });
  const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (!response.ok || !response.body
    || (mime !== "model/gltf-binary" && mime !== "application/octet-stream")
    || Number(response.headers.get("content-length") ?? 0) > byteCap) {
    await response.body?.cancel();
    throw new Error("마켓 모델 파일을 불러오지 못했어요.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let offset = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.byteLength > byteCap - offset) throw new Error("모델 파일 크기가 맞지 않아요.");
      chunks.push(chunk.value);
      offset += chunk.value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (offset === 0 || (expectedBytes !== undefined && offset !== expectedBytes)) {
    throw new Error("모델 파일 크기가 맞지 않아요.");
  }
  const bytes = new Uint8Array(offset);
  let cursor = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return bytes;
}

/** Prepare an independent scene, never overwrite the currently edited 3D document. */
export async function prepareStudioMarketplaceCc0ModelScene(
  runtimeRef: string,
  scope: StudioMarketplaceModelImportScope,
  manifestAsset?: StudioMarketplaceCc0ManifestDescriptor,
): Promise<StudioBg3dSceneDocument> {
  assertCurrent(scope);
  const asset = resolveModelSource(runtimeRef, manifestAsset);
  const [library, documents, bytes] = await Promise.all([
    import("../bg3d/bg3d-model-library"),
    import("../bg3d/studio-bg3d-scene-document"),
    readModelBytes(asset.relativePath, asset.bytes, scope.signal),
  ]);
  assertCurrent(scope);
  const disposition = await library.importVerifiedBg3dModelsAtomicallyWithDispositionV12([{
    file: new File([bytes], `${asset.name}.glb`, { type: "model/gltf-binary" }),
    ...(asset.sha256 ? { expectedSha256: asset.sha256 } : {}),
    rights: {
      status: "public-domain",
      commercialUse: true,
      attributionRequired: false,
      licenseName: asset.licenseName,
      attribution: asset.provider,
    },
  }], { profile: "mobile", executionBackend: "worker", signal: scope.signal });
  try {
    assertCurrent(scope);
    const model = disposition.records[0];
    const hashMismatch = asset.sha256 !== undefined && model?.contentHash !== `sha256:${asset.sha256}`;
    if (!model || hashMismatch || model.byteSize !== bytes.byteLength) {
      throw new Error("저장된 마켓 모델의 무결성 값이 맞지 않아요.");
    }
    const attachment = library.createStudioBg3dModelAttachment(model);
    const scene = documents.normalizeStudioBg3dSceneDocument({
      ...documents.createDefaultStudioBg3dSceneDocument(),
      attachments: [attachment],
      nodes: [{
        id: STUDIO_MARKET_CC0_MODEL_NODE_ID, name: asset.name, kind: "model", attachmentId: attachment.id,
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        visible: true, locked: false, castsShadow: true, receivesShadow: true,
      }],
      ...(scope.provenance ? { marketplaceProvenance: scope.provenance } : {}),
    });
    if (scene.nodes.length !== 1 || scene.attachments.length !== 1) throw new Error("모델 장면 구성이 올바르지 않아요.");
    assertCurrent(scope);
    return scene;
  } catch (error) {
    // Compensates this operation's exact newly created records only. Existing/shared rows survive.
    await library.compensateImportedBg3dModelsIfCreationMatchesV12(disposition);
    throw error;
  }
}
