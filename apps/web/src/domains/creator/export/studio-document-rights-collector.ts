/**
 * 현재 열린 원고(PageState[])와 로컬 권리 저장소에서 실제 Rights BOM 소재 목록을 집계한다.
 *
 * - 소재 출처가 0건일 때 하드코딩 샘플을 절대 주입하지 않고 정직한 빈 상태를 반환한다.
 * - 연재 역자산화 자기 확인 기록(PanelImportRights)은 법률 인증이 아니므로 commercialAllowed=false,
 *   verified=false(상업 출고 차단 / 개인 백업 명시 확인 대상)로 유지한다.
 */

import type { AssetMetadataIR } from "@toonstudio/studio-project-model";

import type { StudioAssetMetadataRegistry } from "../assets/asset-metadata-registry";
import {
  peekSerialReverseAssetMetadata,
  readSerialReverseAssetMetadata,
  type SerialReverseAssetMetadata,
} from "../assets/serial-reverse-asset-store";
import type { StudioWorkflowPackRightsReceipt } from "../assistant/studio-workflow-pack-rights-receipt";
import type { PageState } from "../project/page-state";
import type {
  PreflightRightsBomAsset,
  RightsBomAssetCategory,
  RightsBomLicenseType,
} from "../publishing/platform-preflight/platform-publishing-specs";
import type { El, ImageEl } from "../studio-element-model";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { extractRestrictedAssetsFromNotes } from "./studio-unified-preflight-contract";

export type DocumentRightsSourceKind =
  | "serial-reverse-store"
  | "page-element"
  | "asset-metadata-registry"
  | "workflow-pack-receipt"
  | "third-party-note";

export interface DocumentRightsBomAsset extends PreflightRightsBomAsset {
  /** SPDX·워크플로 팩·출처 메모에 적힌 원본 라이선스 표기(GPL-3.0, AGPL-3.0 등 손실 없이 보존). */
  readonly rawLicenseCode?: string;
  readonly collectedFrom: DocumentRightsSourceKind;
  readonly aiProvenanceSummary?: string;
  readonly selfAttestedOnly?: boolean;
}

export interface CollectDocumentRightsInput {
  readonly pages: readonly PageState[];
  readonly assetIds?: readonly string[];
  readonly assetMetadataRegistry?: Pick<StudioAssetMetadataRegistry, "get" | "list"> | null;
  readonly assetMetadataEntries?: readonly AssetMetadataIR[];
  readonly workflowPackReceipt?: StudioWorkflowPackRightsReceipt | null;
  readonly thirdPartyAttributionNotes?: string;
}

export interface DocumentRightsCollectionResult {
  readonly assets: readonly DocumentRightsBomAsset[];
  readonly totalPagesScanned: number;
  readonly totalElementsScanned: number;
  readonly hasRealMetadata: boolean;
  readonly unverifiedCount: number;
  readonly emptyNoticeKo: string | null;
}

export const EMPTY_DOCUMENT_RIGHTS_NOTICE_KO =
  "점검할 소재 출처 메타데이터가 아직 없어요(통과로 간주하지 않음).";

const NON_COMMERCIAL_RE = /\b(CC-BY-NC-ND|CC-BY-NC-SA|CC-BY-NC|NON-COMMERCIAL|NC)\b|비상업|비영리/iu;
const EDITORIAL_RE = /\b(EDITORIAL-ONLY|EDITORIAL|PERSONAL-ONLY)\b|보도\s*전용|편집\s*전용/iu;
const COPYLEFT_RE = /\b(AGPL(?:-[\d.]+)?|GPL(?:-[\d.]+)?)\b/iu;
const NO_DERIVATIVES_RE = /\bCC-BY-ND(?:-[\d.]+)?\b|변경\s*금지/iu;
const CC0_RE = /\bCC0(?:-1\.0)?\b|PUBLIC\s*DOMAIN/iu;
const CC_BY_SA_RE = /\bCC-BY-SA(?:-[\d.]+)?\b/iu;
const CC_BY_RE = /\bCC-BY(?!(?:-(?:NC|ND|SA))\b)(?:-[\d.]+)?\b/iu;
const COMMERCIAL_SPDX_RE = /\b(MIT|APACHE-2\.0|BSD(?:-[\d.]+)?|ISC|OFL-1\.1|SIL|COMMERCIAL(?:-PERPETUAL)?)\b/iu;
const RENTAL_RE = /\bCOMMERCIAL-RENTAL\b|임대|대여|렌탈/iu;

function classifyLicenseString(raw: string): {
  readonly licenseCode: RightsBomLicenseType;
  readonly commercialAllowed: boolean;
  readonly verified: boolean;
} {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toUpperCase() === "UNKNOWN") {
    return { licenseCode: "UNKNOWN", commercialAllowed: false, verified: false };
  }
  if (NON_COMMERCIAL_RE.test(trimmed)) {
    return { licenseCode: "CC-BY-NC", commercialAllowed: false, verified: true };
  }
  if (EDITORIAL_RE.test(trimmed)) {
    return { licenseCode: "EDITORIAL-ONLY", commercialAllowed: false, verified: true };
  }
  if (COPYLEFT_RE.test(trimmed) || NO_DERIVATIVES_RE.test(trimmed)) {
    return { licenseCode: "UNKNOWN", commercialAllowed: false, verified: false };
  }
  if (RENTAL_RE.test(trimmed)) {
    return { licenseCode: "COMMERCIAL-RENTAL", commercialAllowed: true, verified: true };
  }
  if (CC0_RE.test(trimmed)) {
    return { licenseCode: "CC0", commercialAllowed: true, verified: true };
  }
  if (CC_BY_SA_RE.test(trimmed)) {
    return { licenseCode: "CC-BY-SA", commercialAllowed: true, verified: true };
  }
  if (CC_BY_RE.test(trimmed)) {
    return { licenseCode: "CC-BY", commercialAllowed: true, verified: true };
  }
  if (COMMERCIAL_SPDX_RE.test(trimmed)) {
    return { licenseCode: "COMMERCIAL-PERPETUAL", commercialAllowed: true, verified: true };
  }
  return { licenseCode: "UNKNOWN", commercialAllowed: false, verified: false };
}

function mapMetadataKindToCategory(kind: AssetMetadataIR["kind"]): RightsBomAssetCategory {
  if (kind === "brush-program" || kind === "brush-stamp-fragment" || kind === "brush-tip") return "brush";
  if (kind === "image-material" || kind === "gradient-material" || kind === "screen-tone") return "texture";
  return "prop";
}

function formatAiProvenance(ai: StudioPublishAiProvenance | undefined): string | undefined {
  if (!ai) return undefined;
  const parts = [
    `AI(${ai.action})`,
    ai.provider,
    ai.model,
    ai.transport === "byok" ? "BYOK" : ai.transport === "server" ? "서버" : undefined,
  ].filter((part): part is string => Boolean(part));
  return parts.join(" · ");
}

function pushOrMerge(
  map: Map<string, DocumentRightsBomAsset>,
  candidate: DocumentRightsBomAsset,
): void {
  const existing = map.get(candidate.assetId);
  if (!existing) {
    map.set(candidate.assetId, Object.freeze({
      ...candidate,
      usedInCutIds: Object.freeze([...new Set(candidate.usedInCutIds)]),
    }));
    return;
  }
  const mergedCuts = Object.freeze([...new Set([...existing.usedInCutIds, ...candidate.usedInCutIds])]);
  const existingRestricted = !existing.commercialAllowed || !existing.verified;
  const candidateRestricted = !candidate.commercialAllowed || !candidate.verified;
  const stricter = candidateRestricted && !existingRestricted ? candidate : existing;
  map.set(candidate.assetId, Object.freeze({
    ...stricter,
    usedInCutIds: mergedCuts,
    rawLicenseCode: stricter.rawLicenseCode ?? existing.rawLicenseCode ?? candidate.rawLicenseCode,
    aiProvenanceSummary: stricter.aiProvenanceSummary ?? existing.aiProvenanceSummary ?? candidate.aiProvenanceSummary,
    selfAttestedOnly: Boolean(existing.selfAttestedOnly || candidate.selfAttestedOnly),
  }));
}

function elementCandidateIds(el: El): string[] {
  const ids: string[] = [el.id];
  if (el.type === "image") {
    if (el.builtinRasterAssetId) ids.push(el.builtinRasterAssetId);
    if (el.bundleSourceCredit?.assetId) ids.push(el.bundleSourceCredit.assetId);
    if (el.bundleSourceCredit?.contentHash) ids.push(el.bundleSourceCredit.contentHash);
    if (el.sourceRights?.source.sha256) ids.push(el.sourceRights.source.sha256);
    if (el.communityAssetCredit?.assetId) ids.push(el.communityAssetCredit.assetId);
  } else if (el.type === "frame" && el.bundleSourceCredit) {
    ids.push(el.bundleSourceCredit.assetId, el.bundleSourceCredit.contentHash);
  }
  return ids;
}

function addSerialRecord(map: Map<string, DocumentRightsBomAsset>, meta: SerialReverseAssetMetadata, cutId: string): void {
  const category: RightsBomAssetCategory = meta.role === "serial-bg" ? "3d-bg" : "prop";
  const aiSummary = formatAiProvenance(meta.aiProvenance);
  pushOrMerge(map, {
    assetId: meta.assetId, name: meta.name, category, licenseCode: "UNKNOWN", rawLicenseCode: "SELF-ATTESTED-UNKNOWN",
    commercialAllowed: false, verified: false, usedInCutIds: cutId ? [cutId] : [], tags: meta.tags,
    attributionText: meta.sourceRights.note || `원본 ${meta.sourceRights.source.fileName}`,
    sourceOrigin: aiSummary ? `연재 역자산화 자기 확인(법률 인증 아님) · ${aiSummary}` : "연재 역자산화 자기 확인(법률 인증 아님)",
    collectedFrom: "serial-reverse-store", ...(aiSummary ? { aiProvenanceSummary: aiSummary } : {}), selfAttestedOnly: true,
  });
}

function addBundleCredit(map: Map<string, DocumentRightsBomAsset>, credit: NonNullable<ImageEl["bundleSourceCredit"]>, name: string | undefined, category: RightsBomAssetCategory, cutId: string): void {
  const classified = classifyLicenseString(credit.licenseId || credit.licenseName);
  const statusVerified = credit.status === "licensed" || credit.status === "public-domain";
  const commercialAllowed = credit.commercialUse && statusVerified && classified.commercialAllowed;
  pushOrMerge(map, {
    assetId: credit.assetId, name: name?.trim() || credit.licenseName, category,
    licenseCode: commercialAllowed ? classified.licenseCode : classified.commercialAllowed ? "UNKNOWN" : classified.licenseCode,
    rawLicenseCode: credit.licenseId || credit.licenseName, commercialAllowed, verified: statusVerified && classified.verified,
    usedInCutIds: [cutId], attributionText: `${credit.provider} — ${credit.sourceUrl}`,
    sourceOrigin: `번들 출처 원장(${credit.ledgerPackId})`, collectedFrom: "page-element",
  });
}

function addAiProvenanceAsset(map: Map<string, DocumentRightsBomAsset>, id: string, name: string | undefined, fallbackName: string, category: RightsBomAssetCategory, aiProvenance: StudioPublishAiProvenance, cutId: string): void {
  const aiSummary = formatAiProvenance(aiProvenance);
  pushOrMerge(map, {
    assetId: `ai-provenance:${id}`, name: name?.trim() || fallbackName, category, licenseCode: "UNKNOWN", rawLicenseCode: "AI-PROVENANCE-UNVERIFIED",
    commercialAllowed: false, verified: false, usedInCutIds: [cutId], sourceOrigin: aiSummary ?? "AI 생성·편집 이력(상업 권리 확인 필요)",
    collectedFrom: "page-element", ...(aiSummary ? { aiProvenanceSummary: aiSummary } : {}),
  });
}

function collectImageElementRights(
  map: Map<string, DocumentRightsBomAsset>,
  el: ImageEl,
  cutId: string,
  serialLookup: (idOrHash: string) => SerialReverseAssetMetadata | null,
): void {
  const matchedSerial = elementCandidateIds(el)
    .map((key) => serialLookup(key))
    .find((item): item is SerialReverseAssetMetadata => item !== null);
  if (matchedSerial) {
    addSerialRecord(map, matchedSerial, cutId);
  } else if (el.sourceRights) {
    const aiSummary = formatAiProvenance(el.aiProvenance);
    pushOrMerge(map, {
      assetId: `source-rights:${el.sourceRights.source.sha256.slice(0, 16)}`,
      name: el.name?.trim() || el.sourceRights.source.fileName,
      category: "prop",
      licenseCode: "UNKNOWN",
      rawLicenseCode: "SELF-ATTESTED-UNKNOWN",
      commercialAllowed: false,
      verified: false,
      usedInCutIds: [cutId],
      attributionText: el.sourceRights.note || `원본 ${el.sourceRights.source.fileName}`,
      sourceOrigin: aiSummary
        ? `이미지 자기 확인 권리(법률 인증 아님) · ${aiSummary}`
        : "이미지 자기 확인 권리(법률 인증 아님)",
      collectedFrom: "page-element",
      ...(aiSummary ? { aiProvenanceSummary: aiSummary } : {}),
      selfAttestedOnly: true,
    });
  } else if (el.aiProvenance) {
    addAiProvenanceAsset(map, el.id, el.name, `AI 이력 이미지 (${el.id})`, "prop", el.aiProvenance, cutId);
  }

  if (el.bundleSourceCredit) {
    addBundleCredit(map, el.bundleSourceCredit, el.name, "prop", cutId);
  }

  if (el.communityAssetCredit) {
    const credit = el.communityAssetCredit;
    const classified = classifyLicenseString(credit.licenseId || credit.licenseLabel);
    const commercialAllowed = credit.commercialUse && classified.commercialAllowed;
    pushOrMerge(map, {
      assetId: `community:${credit.assetId}`, name: el.name?.trim() || `커뮤니티 소재 (${credit.authorName})`, category: "prop",
      licenseCode: commercialAllowed ? classified.licenseCode : credit.commercialUse ? "UNKNOWN" : "CC-BY-NC",
      rawLicenseCode: credit.licenseId || credit.licenseLabel, commercialAllowed, verified: commercialAllowed && !credit.containsAi,
      usedInCutIds: [cutId], attributionText: credit.attributionText || credit.authorName,
      sourceOrigin: credit.containsAi ? `커뮤니티 소재(${credit.licenseLabel} · AI 포함)` : `커뮤니티 소재(${credit.licenseLabel})`,
      collectedFrom: "page-element",
    });
  }
  if (el.stockImageCredit) {
    const credit = el.stockImageCredit;
    pushOrMerge(map, {
      assetId: `stock:${el.id}`, name: el.name?.trim() || `스톡 사진 (${credit.photographerName})`, category: "prop",
      licenseCode: "COMMERCIAL-PERPETUAL", rawLicenseCode: "UNSPLASH-LICENSE", commercialAllowed: true, verified: true,
      usedInCutIds: [cutId], attributionText: `${credit.photographerName} (${credit.unsplashPhotoPageUrl})`,
      sourceOrigin: "스톡 사진 출처 기록(Unsplash)", collectedFrom: "page-element",
    });
  }
}

function collectMetadataEntry(map: Map<string, DocumentRightsBomAsset>, entry: AssetMetadataIR, usedInCutIds: readonly string[]): void {
  const spdx = entry.license?.spdx ?? "";
  const classified = classifyLicenseString(spdx);
  pushOrMerge(map, {
    assetId: entry.id, name: entry.name, category: mapMetadataKindToCategory(entry.kind),
    licenseCode: classified.licenseCode, rawLicenseCode: spdx || "UNKNOWN", commercialAllowed: classified.commercialAllowed,
    verified: classified.verified, usedInCutIds, attributionText: entry.license?.attribution,
    sourceOrigin: entry.provenance?.sourceFileName ? `에셋 메타데이터 레지스트리(${entry.provenance.sourceFileName})` : "에셋 메타데이터 레지스트리",
    collectedFrom: "asset-metadata-registry",
  });
}

function collectWorkflowReceipt(map: Map<string, DocumentRightsBomAsset>, receipt: StudioWorkflowPackRightsReceipt | null | undefined): void {
  if (!receipt) return;
  if (receipt.assets.length === 0 && !receipt.clearedForCommercialExport) {
    pushOrMerge(map, {
      assetId: `workflow-pack-receipt:${receipt.packId}`, name: `${receipt.packName} Rights BOM 영수증`, category: "prop",
      licenseCode: "UNKNOWN", rawLicenseCode: receipt.blockedLicenses.join(", ") || "UNVERIFIED",
      commercialAllowed: false, verified: false, usedInCutIds: [], sourceOrigin: receipt.summary, collectedFrom: "workflow-pack-receipt",
    });
    return;
  }
  receipt.assets.forEach((item, index) => {
    const classified = classifyLicenseString(item.license);
    const cleared = item.commercialStatus === "cleared" && classified.commercialAllowed;
    pushOrMerge(map, {
      assetId: `workflow-pack:${receipt.packId}:${index + 1}`, name: item.assetLabel, category: "prop",
      licenseCode: cleared ? classified.licenseCode : classified.commercialAllowed ? "UNKNOWN" : classified.licenseCode,
      rawLicenseCode: item.license, commercialAllowed: cleared, verified: item.commercialStatus === "cleared" && classified.verified,
      usedInCutIds: [], sourceOrigin: `워크플로 팩 영수증(${receipt.packName})`, collectedFrom: "workflow-pack-receipt",
    });
  });
}

function collectWithSerialLookup(
  input: CollectDocumentRightsInput,
  serialLookup: (idOrHash: string) => SerialReverseAssetMetadata | null,
): DocumentRightsCollectionResult {
  const collected = new Map<string, DocumentRightsBomAsset>();
  const referencedIds = new Set<string>(input.assetIds ?? []);
  let totalElementsScanned = 0;

  for (const page of input.pages) {
    const cutId = page.id || page.name || "page";
    for (const el of page.elements) {
      totalElementsScanned += 1;
      for (const candidateId of elementCandidateIds(el)) {
        referencedIds.add(candidateId);
      }
      if (el.type === "image") {
        collectImageElementRights(collected, el, cutId, serialLookup);
      } else if (el.type === "frame") {
        if (el.aiProvenance) {
          addAiProvenanceAsset(collected, el.id, el.name, `AI 배경 프레임 (${el.id})`, "3d-bg", el.aiProvenance, cutId);
        }
        if (el.bundleSourceCredit) {
          addBundleCredit(collected, el.bundleSourceCredit, el.name, "3d-bg", cutId);
        }
      }
    }
  }

  for (const id of input.assetIds ?? []) {
    const serial = serialLookup(id);
    if (serial) addSerialRecord(collected, serial, "");
  }

  if (input.assetMetadataRegistry) {
    for (const id of referencedIds) {
      const entry = input.assetMetadataRegistry.get(id);
      if (entry) collectMetadataEntry(collected, entry, []);
    }
  }
  for (const entry of input.assetMetadataEntries ?? []) {
    if (referencedIds.size === 0 || referencedIds.has(entry.id)) {
      collectMetadataEntry(collected, entry, []);
    }
  }

  collectWorkflowReceipt(collected, input.workflowPackReceipt);

  const rawNotes = extractRestrictedAssetsFromNotes(input.thirdPartyAttributionNotes);
  for (const r of rawNotes) {
    const classified = classifyLicenseString(r.licenseCode);
    pushOrMerge(collected, {
      assetId: r.assetId, name: r.name, category: "prop", licenseCode: classified.licenseCode,
      rawLicenseCode: r.licenseCode, commercialAllowed: false, verified: classified.verified,
      usedInCutIds: [], sourceOrigin: "제3자 출처 메모", collectedFrom: "third-party-note",
    });
  }

  const assets = Object.freeze([...collected.values()].sort((a, b) => a.assetId.localeCompare(b.assetId)));
  const hasRealMetadata = assets.length > 0;
  return Object.freeze({
    assets,
    totalPagesScanned: input.pages.length,
    totalElementsScanned,
    hasRealMetadata,
    unverifiedCount: assets.filter((asset) => !asset.verified || !asset.commercialAllowed).length,
    emptyNoticeKo: hasRealMetadata ? null : EMPTY_DOCUMENT_RIGHTS_NOTICE_KO,
  });
}

/** 동기 수집: 메모리 캐시에 로드된 연재 역자산화 메타데이터 + 페이지 요소 + 레지스트리 + 영수증 + 출처 메모. */
export function collectDocumentRightsAssets(
  input: CollectDocumentRightsInput,
): DocumentRightsCollectionResult {
  return collectWithSerialLookup(input, peekSerialReverseAssetMetadata);
}

/** 비동기 수집: 로컬 SQLite KV 저장소의 연재 역자산화 메타데이터까지 조회한 뒤 집계한다. */
export async function collectDocumentRightsAssetsAsync(
  input: CollectDocumentRightsInput,
  serialStore?: StudioAsyncKeyValueStore,
): Promise<DocumentRightsCollectionResult> {
  const keys = new Set<string>(input.assetIds ?? []);
  for (const page of input.pages) {
    for (const el of page.elements) {
      for (const candidateId of elementCandidateIds(el)) keys.add(candidateId);
    }
  }
  const resolved = new Map<string, SerialReverseAssetMetadata | null>();
  for (const key of keys) {
    const record = await readSerialReverseAssetMetadata(key, serialStore);
    resolved.set(key, record);
    if (record) {
      resolved.set(record.assetId, record);
      resolved.set(record.contentHash, record);
    }
  }
  return collectWithSerialLookup(input, (idOrHash) => resolved.get(idOrHash) ?? peekSerialReverseAssetMetadata(idOrHash));
}
