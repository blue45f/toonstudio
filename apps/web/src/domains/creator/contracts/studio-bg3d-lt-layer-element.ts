import { findLicensedStageModel, type LicensedStageModel } from "./studio-stage-licensed-models";
import { findAttributedStageModel, matchesAttributedPropRights, type AttributedStageModel } from "./studio-bg3d-attributed-props";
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
  readonly byteSize?: unknown;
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

interface Bg3dMarketplaceProvenanceLike {
  readonly recordId?: unknown;
  readonly packageId?: unknown;
  readonly resourceVersion?: unknown;
  readonly license?: unknown;
  readonly attributionText?: unknown;
  readonly publisherName?: unknown;
  readonly title?: unknown;
}

interface Bg3dSceneForRightsLike {
  readonly attachments?: unknown;
  readonly nodes?: unknown;
  readonly pinnedVersionedCut?: unknown;
  readonly marketplaceProvenance?: unknown;
}

export interface VerifiedBg3dCc0Rights {
  readonly kind: "procedural" | "attachments";
  readonly assetVersion: string;
  readonly licenseLabel: string;
  readonly attributionText: string;
}

export interface VerifiedBg3dSceneRights {
  readonly kind: "procedural" | "attachments" | "marketplace";
  readonly assetId?: string;
  readonly attributedModels?: readonly AttributedStageModel[];
  readonly assetVersion: string;
  readonly licenseId: "cc0-1.0" | "cc-by-4.0" | "cc-by-nc-4.0" | "toonstudio-standard";
  readonly licenseLabel: string;
  readonly licenseUrl: string | null;
  readonly attributionRequired: boolean;
  readonly attributionText: string;
  readonly commercialUse: "allowed" | "prohibited";
  readonly redistribution: "allowed" | "prohibited";
}

const STRICT_BG3D_CC0_LICENSE_PATTERN = /^\s*cc0(?:[\s-]*1\.0(?:\s+universal)?)?\s*$/iu;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

interface RegisteredSceneModels {
  readonly attributedModels?: readonly AttributedStageModel[];
  readonly licensedModels?: readonly LicensedStageModel[];
}

function verifyBg3dSceneStructureAndLicenses(
  scene: unknown,
  options?: { readonly hasVrmScene?: boolean },
): (VerifiedBg3dCc0Rights & RegisteredSceneModels) | null {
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
  const attributed = new Map<string, AttributedStageModel>();
  const licensed = new Map<string, LicensedStageModel>();
  const pendingReferences = new Set<string>();

  for (const rawAttachment of candidate.attachments) {
    if (!isPlainRecord(rawAttachment)) return null;
    const attachment = rawAttachment as Bg3dAttachmentLike;
    const rights = attachment.rights;
    if (!isPlainRecord(rights)) return null;
    // 첨부 ID는 장면 안에서만 유효하다. 등록 ID와 귀속문은 파일 해시로 확인한 원본에서 읽는다.
    const model = typeof attachment.hash === "string" ? findAttributedStageModel(attachment.hash) : undefined;
    const paid = typeof attachment.hash === "string" ? findLicensedStageModel(attachment.hash) : undefined;
    if (paid) {
      if (attachment.source !== paid.source || attachment.byteSize !== paid.byteSize
        || typeof attachment.id !== "string" || !attachment.id.trim()
        || rights.status !== "licensed" || rights.licenseName !== paid.license
        || rights.commercialUse !== true || rights.attributionRequired !== false
        || (rights.attribution !== undefined && rights.attribution !== "")) return null;
      pendingReferences.add(attachment.id);
      licensed.set(paid.sha256, paid);
    } else if (model) {
      if ((attachment.source !== "local-library" && attachment.source !== "bundled")
        || attachment.hash !== model.sha256 || attachment.byteSize !== model.byteSize
        || typeof attachment.id !== "string" || !attachment.id.trim()
        || !matchesAttributedPropRights(rights, model)) return null;
      pendingReferences.add(attachment.id);
      attributed.set(model.id, model);
    } else if (
      attachment.source !== "local-library" ||
      rights.status !== "public-domain" ||
      rights.commercialUse !== true ||
      rights.attributionRequired !== false ||
      typeof rights.licenseName !== "string" ||
      !STRICT_BG3D_CC0_LICENSE_PATTERN.test(rights.licenseName)
    ) {
      return null;
    }
    if (typeof attachment.id === "string" && attachment.id.trim().length > 0) {
      if (verifiedAttachmentIds.has(attachment.id)) return null;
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
      pendingReferences.delete(node.attachmentId);
    }
  }

  if (pendingReferences.size) return null;
  const attributedModels = [...attributed.values()];
  return {
    kind: "attachments",
    ...(attributedModels.length > 0 && { attributedModels }),
    ...(licensed.size > 0 && { licensedModels: [...licensed.values()] }),
    assetVersion: attributedModels.map(model => model.sha256).join("+") || firstHash || "bg3d-cc0:v1",
    licenseLabel: attributedModels[0]?.provenance.license ?? "CC0 1.0",
    attributionText: attributions.join(" · "),
  };
}

/**
 * 마켓 3D 프리셋·모델, 등록 모델과 절차형/CC0 장면에 대한 엄격한 fail-closed 권리 해석기.
 * 미검증 업로드, 연결된 VRM, 빈 스텁, 손상된 모델 참조는 null로 차단하며,
 * `cc-by-4.0`(저작자 표시 필수), `toonstudio-standard`(재배포 금지), `cc-by-nc-4.0`(상업 사용 금지)
 * 의 권리 조건을 Rights BOM과 출처 크레딧에 정확히 투영한다.
 */
export function resolveVerifiedBg3dSceneRights(
  scene: unknown,
  options?: { readonly hasVrmScene?: boolean },
): VerifiedBg3dSceneRights | null {
  const verifiedBase = verifyBg3dSceneStructureAndLicenses(scene, options);
  // 결제한 원본이 섞인 장면 전체에 CC BY나 CC0 권한을 부여하지 않는다.
  if (!verifiedBase || verifiedBase.licensedModels) return null;
  const candidate = scene as Bg3dSceneForRightsLike;

  const { attributedModels } = verifiedBase;
  if (attributedModels?.length) {
    if (candidate.marketplaceProvenance != null) return null;
    return {
      kind: "attachments",
      assetId: attributedModels.map(model => model.id).join("+"),
      attributedModels,
      assetVersion: verifiedBase.assetVersion,
      licenseId: "cc-by-4.0",
      licenseLabel: verifiedBase.licenseLabel,
      licenseUrl: attributedModels[0].provenance.licenseUrl,
      attributionRequired: true,
      attributionText: verifiedBase.attributionText,
      commercialUse: "allowed",
      redistribution: "allowed",
    };
  }
  if (candidate.marketplaceProvenance !== undefined && candidate.marketplaceProvenance !== null) {
    if (!isPlainRecord(candidate.marketplaceProvenance)) return null;
    const prov = candidate.marketplaceProvenance as Bg3dMarketplaceProvenanceLike;
    const recordId = nonEmptyTrimmedString(prov.recordId);
    const resourceVersion = nonEmptyTrimmedString(prov.resourceVersion);
    const publisherName = nonEmptyTrimmedString(prov.publisherName);
    const rawLicense = nonEmptyTrimmedString(prov.license);
    const explicitAttribution = nonEmptyTrimmedString(prov.attributionText);
    if (!recordId || !resourceVersion || !publisherName) return null;
    const combinedAttribution = explicitAttribution || publisherName;

    if (rawLicense === "cc0-1.0") {
      return {
        kind: "marketplace",
        assetId: `market-3d:${recordId}`,
        assetVersion: resourceVersion,
        licenseId: "cc0-1.0",
        licenseLabel: "CC0 1.0",
        licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
        attributionRequired: false,
        attributionText: explicitAttribution || verifiedBase.attributionText,
        commercialUse: "allowed",
        redistribution: "allowed",
      };
    }
    if (rawLicense === "cc-by-4.0") {
      if (!combinedAttribution) return null;
      return {
        kind: "marketplace",
        assetId: `market-3d:${recordId}`,
        assetVersion: resourceVersion,
        licenseId: "cc-by-4.0",
        licenseLabel: "CC BY 4.0",
        licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
        attributionRequired: true,
        attributionText: combinedAttribution,
        commercialUse: "allowed",
        redistribution: "allowed",
      };
    }
    if (rawLicense === "toonstudio-standard" || rawLicense === "toonspectrum-standard") {
      return {
        kind: "marketplace",
        assetId: `market-3d:${recordId}`,
        assetVersion: resourceVersion,
        licenseId: "toonstudio-standard",
        licenseLabel: "ToonStudio 표준 사용권",
        licenseUrl: null,
        attributionRequired: false,
        attributionText: combinedAttribution,
        commercialUse: "allowed",
        redistribution: "prohibited",
      };
    }
    if (rawLicense === "cc-by-nc-4.0") {
      return {
        kind: "marketplace",
        assetId: `market-3d:${recordId}`,
        assetVersion: resourceVersion,
        licenseId: "cc-by-nc-4.0",
        licenseLabel: "CC BY-NC 4.0",
        licenseUrl: "https://creativecommons.org/licenses/by-nc/4.0/",
        attributionRequired: true,
        attributionText: combinedAttribution,
        commercialUse: "prohibited",
        redistribution: "allowed",
      };
    }
    return null;
  }

  return {
    kind: verifiedBase.kind,
    assetVersion: verifiedBase.assetVersion,
    licenseId: "cc0-1.0",
    licenseLabel: verifiedBase.licenseLabel,
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    attributionRequired: false,
    attributionText: verifiedBase.attributionText,
    commercialUse: "allowed",
    redistribution: "allowed",
  };
}

/**
 * Strict fail-closed CC0 verification shared by Rights BOM projection and LT layer generation.
 * Any upload/unknown attachment, non-CC0 marketplace license, loose license substring,
 * missing commercial/attribution proof, linked VRM scene, unattached custom model node,
 * or empty/corrupt stub returns `null`.
 */
export function resolveVerifiedBg3dCc0Rights(
  scene: unknown,
  options?: { readonly hasVrmScene?: boolean },
): VerifiedBg3dCc0Rights | null {
  const verified = resolveVerifiedBg3dSceneRights(scene, options);
  if (!verified || verified.licenseId !== "cc0-1.0") return null;
  const base = verifyBg3dSceneStructureAndLicenses(scene, options);
  if (!base) return null;
  return {
    kind: base.kind,
    assetVersion: verified.assetVersion,
    licenseLabel: verified.licenseLabel,
    attributionText: verified.attributionText,
  };
}

/** 각 모델을 따로 검증한다. 미확인 원본·마켓·연계 VRM이 섞이면 원고 전체를 단일 사용권으로 판정하지 않는다. */
export function resolveRegisteredStageModels(
  scene: unknown, options?: { readonly hasVrmScene?: boolean },
): RegisteredSceneModels | undefined {
  if (!isPlainRecord(scene) || scene.marketplaceProvenance != null) return;
  const verified = verifyBg3dSceneStructureAndLicenses(scene, options);
  if (!verified?.licensedModels && !verified?.attributedModels) return;
  return { attributedModels: verified.attributedModels, licensedModels: verified.licensedModels };
}

function attributedLayerCredit(models: readonly AttributedStageModel[], bundleId: string) {
  return {
    assetId: `bg3d:${models.map(model => model.id).join("+")}:${bundleId}`,
    authorName: [...new Set(models.map(model => model.provenance.author))].join(" · "),
    attributionText: models.map(model => model.provenance.attribution).join(" · "),
  };
}

export function stageModelLayerCredit(
  models: readonly AttributedStageModel[], bundleId: string,
): StudioCommunityAssetCredit {
  const first = models[0].provenance;
  return {
    ...attributedLayerCredit(models, bundleId),
    assetVersion: models.map(model => model.sha256).join("+"),
    licenseId: "cc-by-4.0", licenseLabel: first.license, licenseUrl: first.licenseUrl,
    attributionRequired: true, commercialUse: true, containsAi: true,
  };
}

function deriveVerifiedBg3dLtCommunityCredit(
  scene: unknown,
  bundleId: string,
  hasVrmScene: boolean,
  models: RegisteredSceneModels | undefined,
): StudioCommunityAssetCredit | null {
  // 귀속문에는 표시 의무가 있는 원본만 넣고 유료 모델의 사용 제한은 별도로 보존한다.
  if (models?.attributedModels) return stageModelLayerCredit(models.attributedModels, bundleId);
  if (models?.licensedModels) return null;
  const verified = resolveVerifiedBg3dSceneRights(scene, { hasVrmScene });
  if (!verified) return null;
  const source = {
    assetId: verified.assetId ? `bg3d:${verified.assetId}:${bundleId}`
      : verified.kind === "procedural" ? `bg3d:procedural:${bundleId}` : `bg3d:${bundleId}`,
    authorName: verified.attributionText || (verified.kind === "procedural" ? "ToonStudio" : "CC0 Library"),
    attributionText: verified.attributionText,
  };
  return {
    ...source,
    assetVersion: verified.assetVersion,
    licenseId: verified.licenseId,
    licenseLabel: verified.licenseLabel,
    ...(verified.licenseUrl ? { licenseUrl: verified.licenseUrl } : {}),
    attributionRequired: verified.attributionRequired,
    commercialUse: verified.commercialUse === "allowed",
    containsAi: false,
  };
}

/** 등록 모델과 무관하면 undefined, 등록 모델의 출처가 맞지 않으면 null을 반환한다. */
export function resolveAttributedStageLayerModels(
  credit: unknown, bundleId: string | undefined,
): readonly AttributedStageModel[] | null | undefined {
  if (!isPlainRecord(credit) || typeof credit.assetId !== "string"
    || !hasDerivedBg3dCommunityCredit(credit) || credit.assetId.startsWith("bg3d:market-3d:")) return;
  if (!credit.containsAi && credit.licenseId === "cc0-1.0"
    && (!bundleId || credit.assetId === `bg3d:${bundleId}` || credit.assetId === `bg3d:procedural:${bundleId}`)) return;
  if (!bundleId || credit.containsAi !== true || credit.commercialUse !== true || credit.attributionRequired !== true
    || credit.licenseId !== "cc-by-4.0" || typeof credit.assetVersion !== "string") return null;
  const models: AttributedStageModel[] = [];
  for (const hash of credit.assetVersion.split("+")) {
    const model = findAttributedStageModel(hash);
    if (!model || hash !== model.sha256 || models.includes(model) || credit.licenseLabel !== model.provenance.license
      || credit.licenseUrl !== model.provenance.licenseUrl) return null;
    models.push(model);
  }
  const expected = attributedLayerCredit(models, bundleId);
  return credit.assetId === expected.assetId && credit.authorName === expected.authorName
    && credit.attributionText === expected.attributionText ? models : null;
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
  const hasVrmScene = Boolean(next.vrmScene);
  const models = resolveRegisteredStageModels(scene, { hasVrmScene });
  const derivedCredit = deriveVerifiedBg3dLtCommunityCredit(scene, bundleId, hasVrmScene, models);
  Reflect.deleteProperty(next, "bg3dLtLicensedModelHashes");
  if (layer.role !== anchorRole && models?.licensedModels) {
    next.bg3dLtLicensedModelHashes = models.licensedModels.map(model => model.sha256);
  }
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

