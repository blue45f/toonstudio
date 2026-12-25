import type { StudioBg3dLtImageElementLike, StudioBg3dLtLayerRole, StudioBg3dLtPageElementLike, StudioBg3dLtRenderMode } from "../bg3d/studio-bg3d-lt-layer-plan";
import type { StudioBg3dLtLayerPresentation } from "../scene-3d/studio-3d-insert-contract";
import type { StudioCommunityAssetCredit } from "../workspace/community-asset-license";

interface NormalizedRaster extends StudioBg3dLtLayerPresentation { readonly role: StudioBg3dLtLayerRole; readonly pngDataUrl: string; }
interface CommonGeometry { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly rotation: number; readonly flipped: boolean; readonly flippedY: boolean; readonly skewX: number; readonly skewY: number; }

interface Bg3dAttachmentRightsLike {
  readonly status?: unknown;
  readonly commercialUse?: unknown;
  readonly attributionRequired?: unknown;
  readonly attribution?: unknown;
  readonly licenseName?: unknown;
}

interface Bg3dAttachmentLike {
  readonly id?: unknown;
  readonly source?: unknown;
  readonly hash?: unknown;
  readonly rights?: Bg3dAttachmentRightsLike;
}

interface Bg3dNodeLike {
  readonly kind?: unknown;
  readonly attachmentId?: unknown;
}

interface Bg3dPinnedVersionedCutLike {
  readonly source?: {
    readonly linkedVrm?: unknown;
  } | null;
}

interface Bg3dSceneForRightsLike {
  readonly attachments?: unknown;
  readonly nodes?: unknown;
  readonly pinnedVersionedCut?: unknown;
}

export interface VerifiedBg3dCc0Rights {
  readonly kind: "procedural" | "attachments";
  readonly assetVersion: string;
  readonly licenseLabel: string;
  readonly attributionText: string;
}

const STRICT_BG3D_CC0_LICENSE_PATTERN = /^\s*cc0(?:[\s-]*1\.0(?:\s+universal)?)?\s*$/iu;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Strict fail-closed CC0 verification shared by Rights BOM projection and LT layer generation.
 * Any upload/unknown attachment, loose license substring, missing commercial/attribution proof,
 * linked VRM scene, unattached custom model node, or empty/corrupt stub returns `null`.
 */
export function resolveVerifiedBg3dCc0Rights(
  scene: unknown,
  options?: { readonly hasVrmScene?: boolean },
): VerifiedBg3dCc0Rights | null {
  if (options?.hasVrmScene) return null;
  if (!isPlainRecord(scene)) return null;
  const candidate = scene as Bg3dSceneForRightsLike;

  if (candidate.pinnedVersionedCut !== undefined && candidate.pinnedVersionedCut !== null) {
    if (!isPlainRecord(candidate.pinnedVersionedCut)) return null;
    const cutSource = (candidate.pinnedVersionedCut as Bg3dPinnedVersionedCutLike).source;
    if (cutSource !== undefined && cutSource !== null) {
      if (!isPlainRecord(cutSource)) return null;
      if (cutSource.linkedVrm !== undefined && cutSource.linkedVrm !== null) return null;
    }
  }

  if (!Array.isArray(candidate.attachments) || !Array.isArray(candidate.nodes)) return null;

  if (candidate.attachments.length === 0) {
    if (candidate.nodes.length === 0) return null;
    const allProceduralPrimitives = candidate.nodes.every(
      (node) => isPlainRecord(node) && (node as Bg3dNodeLike).kind === "primitive",
    );
    if (!allProceduralPrimitives) return null;
    return {
      kind: "procedural",
      assetVersion: "bg3d-procedural:v1",
      licenseLabel: "CC0 1.0 (ToonStudio 3D 절차형 프리셋)",
      attributionText: "",
    };
  }

  const verifiedAttachmentIds = new Set<string>();
  const attributions: string[] = [];
  const seenAttributions = new Set<string>();
  let firstHash = "";

  for (const rawAttachment of candidate.attachments) {
    if (!isPlainRecord(rawAttachment)) return null;
    const attachment = rawAttachment as Bg3dAttachmentLike;
    if (attachment.source !== "local-library") return null;
    const rights = attachment.rights;
    if (!isPlainRecord(rights)) return null;
    if (
      rights.status !== "public-domain" ||
      rights.commercialUse !== true ||
      rights.attributionRequired !== false ||
      typeof rights.licenseName !== "string" ||
      !STRICT_BG3D_CC0_LICENSE_PATTERN.test(rights.licenseName)
    ) {
      return null;
    }
    if (typeof attachment.id === "string" && attachment.id.trim().length > 0) {
      verifiedAttachmentIds.add(attachment.id);
    }
    if (typeof rights.attribution === "string") {
      const trimmed = rights.attribution.trim();
      if (trimmed && !seenAttributions.has(trimmed)) {
        seenAttributions.add(trimmed);
        attributions.push(trimmed);
      }
    }
    if (!firstHash && typeof attachment.hash === "string" && attachment.hash.trim().length > 0) {
      firstHash = attachment.hash.trim();
    }
  }

  for (const rawNode of candidate.nodes) {
    if (!isPlainRecord(rawNode)) return null;
    const node = rawNode as Bg3dNodeLike;
    if (node.kind === "model") {
      if (typeof node.attachmentId !== "string" || !verifiedAttachmentIds.has(node.attachmentId)) {
        return null;
      }
    }
  }

  return {
    kind: "attachments",
    assetVersion: firstHash || "bg3d-cc0:v1",
    licenseLabel: "CC0 1.0",
    attributionText: attributions.join(" · "),
  };
}

function deriveVerifiedBg3dLtCommunityCredit(
  scene: unknown,
  bundleId: string,
  hasVrmScene: boolean,
): StudioCommunityAssetCredit | null {
  const verified = resolveVerifiedBg3dCc0Rights(scene, { hasVrmScene });
  if (!verified) return null;
  if (verified.kind === "procedural") {
    return {
      assetId: `bg3d:procedural:${bundleId}`,
      assetVersion: verified.assetVersion,
      authorName: "ToonStudio",
      licenseId: "cc0-1.0",
      licenseLabel: "CC0 1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      attributionText: "",
      attributionRequired: false,
      commercialUse: true,
      containsAi: false,
    };
  }
  return {
    assetId: `bg3d:${bundleId}`,
    assetVersion: verified.assetVersion,
    authorName: verified.attributionText || "CC0 Library",
    licenseId: "cc0-1.0",
    licenseLabel: "CC0 1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    attributionText: verified.attributionText,
    attributionRequired: false,
    commercialUse: true,
    containsAi: false,
  };
}

function hasDerivedBg3dCommunityCredit(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const assetId = (value as { readonly assetId?: unknown }).assetId;
  return typeof assetId === "string" && assetId.startsWith("bg3d:");
}

function setOptionalTransform(
  record: Record<string, unknown>,
  key: "flipped" | "flippedY" | "skewX" | "skewY",
  value: boolean | number,
  identity: boolean | number
): void {
  if (value === identity) {
    Reflect.deleteProperty(record, key);
  } else {
    record[key] = value;
  }
}

export function makeStudioBg3dLtLayerElement<
  TElement extends StudioBg3dLtPageElementLike,
  TScene,
>(
  base: TElement & StudioBg3dLtImageElementLike<TScene>,
  layer: NormalizedRaster,
  elementId: string,
  bundleId: string,
  groupId: string,
  mode: StudioBg3dLtRenderMode,
  geometry: CommonGeometry,
  anchorRole: StudioBg3dLtLayerRole,
  scene: TScene,
  layerName: string,
  applyPresentation: boolean
): TElement {
  const next = { ...base } as unknown as Record<string, unknown>;
  const derivedCredit = deriveVerifiedBg3dLtCommunityCredit(
    scene,
    bundleId,
    Boolean((base as unknown as { readonly vrmScene?: unknown }).vrmScene),
  );
  Reflect.deleteProperty(next, "bg3dScene");
  next.id = elementId;
  next.type = "image";
  next.src = layer.pngDataUrl;
  next.x = geometry.x;
  next.y = geometry.y;
  next.width = geometry.width;
  next.height = geometry.height;
  next.rotation = geometry.rotation;
  setOptionalTransform(next, "flipped", geometry.flipped, false);
  setOptionalTransform(next, "flippedY", geometry.flippedY, false);
  setOptionalTransform(next, "skewX", geometry.skewX, 0);
  setOptionalTransform(next, "skewY", geometry.skewY, 0);
  next.groupId = groupId;
  next.name = layerName;
  next.layerRole = layer.role === "color" ? "color" : ["tone", "shadow", "depth"].includes(layer.role) ? "tone" : "lineart";
  next.bg3dLtBundleId = bundleId;
  next.bg3dLtRole = layer.role;
  next.bg3dLtRenderMode = mode;
  if (applyPresentation && layer.blendMode !== undefined) next.blendMode = layer.blendMode;
  if (applyPresentation && layer.opacity !== undefined) next.opacity = layer.opacity;
  if (applyPresentation && layer.visible !== undefined) next.hidden = !layer.visible;
  if (layer.role === anchorRole) {
    next.bg3dScene = scene;
    if (hasDerivedBg3dCommunityCredit(next.communityAssetCredit)) {
      Reflect.deleteProperty(next, "communityAssetCredit");
    }
  } else if (derivedCredit) {
    next.communityAssetCredit = derivedCredit;
  } else if (hasDerivedBg3dCommunityCredit(next.communityAssetCredit)) {
    Reflect.deleteProperty(next, "communityAssetCredit");
  }
  return next as unknown as TElement;
}

