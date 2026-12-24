/**
 * 납품 목록 만들기: 작가가 적은 소재 목록(Markdown)과 원고를 나눌 계획(JSON), 둘을 묶은 ZIP.
 *
 * - 그림은 담지 않는다. 장수와 용량은 적은 크기로 셈한 계획이고, 목록에도 그렇게 적는다.
 * - 소재는 작가가 적은 것만 본다. 상업 이용이 안 되거나, 확인되지 않았거나, 출처를 적지 않은
 *   소재가 하나라도 있으면 목록을 만들지 않는다.
 */

import { zipSync } from "fflate";

import {
  getDeliveryPlatformSpec,
  resolveDeliveryFormat,
  type DeliveryImageFormat,
  type DeliveryPlatformId,
} from "./platform-delivery-specs";
import {
  DELIVERY_BOM_CATEGORY_LABELS,
  validateDeliveryRightsBom,
  type DeliveryRightsBomAsset,
  type DeliveryRightsBomAuditReport,
} from "./rights-bom-validator";
import {
  planBatchEpisodeDelivery,
  type BatchEpisodeDeliveryPlan,
  type EpisodeSliceInput,
} from "./safe-slice-planner";

export const EPISODE_DELIVERY_MANIFEST_SCHEMA_VERSION = 2 as const;
export const MATERIAL_LIST_PATH = "material-list.md" as const;
export const DELIVERY_MANIFEST_PATH = "delivery-manifest.json" as const;

export interface BuildEpisodeDeliveryPackInput {
  readonly projectId: string;
  readonly seriesTitle: string;
  readonly authorName: string;
  readonly platformId: DeliveryPlatformId;
  readonly format?: DeliveryImageFormat;
  readonly episodes: readonly EpisodeSliceInput[];
  readonly rightsBomAssets: readonly DeliveryRightsBomAsset[];
  readonly generatedAt?: string;
}

/** ZIP에 실제로 담기는 파일. 그림은 담지 않으므로 여기에 적지 않는다. */
export interface DeliveryPackFileEntry {
  readonly zipPath: string;
  readonly fileName: string;
  readonly role: "material-list" | "manifest";
  readonly mimeType: string;
}

export interface EpisodeDeliveryManifest {
  readonly schemaVersion: typeof EPISODE_DELIVERY_MANIFEST_SCHEMA_VERSION;
  readonly generatedAt: string;
  readonly projectId: string;
  readonly seriesTitle: string;
  readonly authorName: string | null;
  readonly digest: string;
  readonly imagesIncluded: false;
  readonly platform: {
    readonly id: DeliveryPlatformId;
    readonly labelKo: string;
    readonly labelEn: string;
    readonly targetWidthPx: number;
    readonly maxSliceHeightPx: number;
    readonly maxSliceBytes: number;
    readonly maxEpisodeBytes: number;
    readonly format: DeliveryImageFormat;
    readonly colorSpace: "srgb";
    readonly officiallyConfirmed: boolean;
  };
  readonly materials: {
    /** 작가가 적은 소재만 담는다. 원고에 놓인 소재를 찾아 대조하지 않는다. */
    readonly listedBy: "author";
    readonly checkedAt: string;
    readonly totalCount: number;
    readonly attributionRequiredCount: number;
    readonly expiringSoonCount: number;
    readonly listPath: typeof MATERIAL_LIST_PATH;
    readonly attributionLines: readonly string[];
    readonly items: readonly {
      readonly id: string;
      readonly name: string;
      readonly category: DeliveryRightsBomAsset["category"];
      readonly licenseStatus: DeliveryRightsBomAsset["licenseStatus"];
      readonly licenseCode: string;
      readonly creatorOrVendor: string;
      readonly requiresAttribution: boolean;
      readonly attributionText: string | null;
      readonly sourceUrl: string | null;
      readonly licenseProofRef: string | null;
      readonly expiresAt: string | null;
    }[];
  };
  readonly summary: {
    readonly episodeCount: number;
    readonly totalSliceCount: number;
    readonly totalAdjustedCutCount: number;
    readonly totalEstimatedBytes: number;
  };
  readonly episodes: readonly {
    readonly episodeNumber: number;
    readonly episodeCode: string;
    readonly episodeTitle: string;
    readonly sourceWidthPx: number;
    readonly sourceHeightPx: number;
    readonly targetWidthPx: number;
    readonly scaledHeightPx: number;
    readonly sliceCount: number;
    readonly adjustedCutCount: number;
    readonly estimatedTotalBytes: number;
    readonly slices: readonly {
      readonly index: number;
      readonly fileName: string;
      readonly widthPx: number;
      readonly heightPx: number;
      readonly yStartPx: number;
      readonly yEndPx: number;
      readonly estimatedBytes: number;
      readonly adjusted: boolean;
      readonly avoidedZoneIds: readonly string[];
    }[];
  }[];
  readonly files: readonly DeliveryPackFileEntry[];
}

/** 목록을 만들지 못한 까닭 한 줄. */
export interface DeliveryPackBlockReason {
  readonly ko: string;
  readonly en: string;
}

export interface EpisodeDeliveryPackBlockedResult {
  readonly ok: false;
  readonly blocked: true;
  readonly blockReasons: readonly DeliveryPackBlockReason[];
  readonly rightsReport: DeliveryRightsBomAuditReport;
  readonly batchPlan: BatchEpisodeDeliveryPlan;
  readonly digest: null;
  readonly materialListMarkdown: null;
  readonly manifest: null;
  readonly manifestJson: null;
  readonly files: readonly [];
}

export interface EpisodeDeliveryPackClearedResult {
  readonly ok: true;
  readonly blocked: false;
  readonly blockReasons: readonly [];
  readonly rightsReport: DeliveryRightsBomAuditReport;
  readonly batchPlan: BatchEpisodeDeliveryPlan;
  readonly digest: string;
  readonly materialListMarkdown: string;
  readonly manifest: EpisodeDeliveryManifest;
  readonly manifestJson: string;
  readonly files: readonly DeliveryPackFileEntry[];
}

export type EpisodeDeliveryPackResult =
  | EpisodeDeliveryPackBlockedResult
  | EpisodeDeliveryPackClearedResult;

const ZIP_FIXED_MTIME = new Date(Date.UTC(2026, 0, 1));
const textEncoder = new TextEncoder();

const DELIVERY_LIST_FILES: readonly DeliveryPackFileEntry[] = Object.freeze([
  Object.freeze({
    zipPath: MATERIAL_LIST_PATH,
    fileName: MATERIAL_LIST_PATH,
    role: "material-list",
    mimeType: "text/markdown;charset=utf-8",
  } as const),
  Object.freeze({
    zipPath: DELIVERY_MANIFEST_PATH,
    fileName: DELIVERY_MANIFEST_PATH,
    role: "manifest",
    mimeType: "application/json;charset=utf-8",
  } as const),
]);

function fnv1aHex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** 같은 목록인지 견주는 확인값. 서명이 아니다. */
function computeDeterministicDigest(payload: string): string {
  const partA = fnv1aHex(payload, 0x811c9dc5);
  const partB = fnv1aHex(`${payload.length}:${payload}`, 0x9e3779b1);
  return `tsbom-${partA}${partB}`;
}

function escapeMarkdownCell(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\r", " ").replaceAll("\n", " ").trim();
}

function formatLicenseStatusKo(status: DeliveryRightsBomAsset["licenseStatus"]): string {
  switch (status) {
    case "commercial-allowed":
      return "상업 허용";
    case "commercial-attribution":
      return "상업 허용(출처 필수)";
    case "non-commercial":
      return "비상업 전용(차단)";
    case "restricted":
      return "제한(차단)";
    case "unknown":
      return "미확인(차단)";
  }
}

function buildMaterialListMarkdown(params: {
  readonly projectId: string;
  readonly seriesTitle: string;
  readonly authorName: string | null;
  readonly generatedAt: string;
  readonly digest: string;
  readonly rightsReport: DeliveryRightsBomAuditReport;
  readonly assets: readonly DeliveryRightsBomAsset[];
  readonly batchPlan: BatchEpisodeDeliveryPlan;
}): string {
  const { projectId, seriesTitle, authorName, generatedAt, digest, rightsReport, assets, batchPlan } = params;
  const spec = batchPlan.platformSpec;
  const episodeCodes = batchPlan.episodes.map((ep) => ep.episodeCode).join(", ");
  const lines: string[] = [
    "# 납품 소재 목록",
    "",
    "작가가 적은 소재만 정리했어요. 원고에 놓인 소재를 찾아 대조하지 않았고, 권리를 보장하는 문서도 아니에요. 그림 파일은 들어 있지 않아요.",
    "",
    `- **작품명**: ${escapeMarkdownCell(seriesTitle)}`,
    `- **작가 / 제작사**: ${authorName ? escapeMarkdownCell(authorName) : "적지 않음"}`,
    `- **프로젝트 ID**: \`${escapeMarkdownCell(projectId)}\``,
    `- **올릴 곳**: ${spec.labelKo} (${spec.labelEn}), 가로 ${spec.targetWidthPx}px · 한 장 세로 최대 ${spec.maxSliceHeightPx}px · ${batchPlan.format.toUpperCase()}`,
    `- **규격 값**: ${spec.officiallyConfirmed ? "공식 안내에서 확인한 값" : "연재처가 공개한 안내를 찾지 못해 앱이 적어 둔 값"}`,
    `- **회차**: ${episodeCodes} (${batchPlan.episodeCount}화 · ${batchPlan.totalSliceCount}조각으로 나눌 계획)`,
    `- **만든 시각(UTC)**: ${generatedAt}`,
    `- **내용 확인값**: \`${digest}\` (서명이 아니에요)`,
    "",
    "## 1. 적은 소재",
    "",
  ];

  if (assets.length === 0) {
    lines.push("적은 소재가 없어요. 소재를 쓰지 않았다는 뜻은 아니에요.", "");
  } else {
    lines.push(
      `소재 ${rightsReport.totalAssetCount}개 · 출처를 적어야 하는 소재 ${rightsReport.attributionRequiredCount}개 · 30일 안에 사용권이 끝나는 소재 ${rightsReport.warningCount}개`,
      "",
      "| ID | 구분 | 소재명 | 사용권 | 사용 조건 | 권리자 / 제작사 | 출처 표기 | 증빙 / 만료일 |",
      "| --- | --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const asset of assets) {
      const catLabel = DELIVERY_BOM_CATEGORY_LABELS[asset.category].ko;
      const attribution = asset.attributionText?.trim() || (asset.requiresAttribution ? "필수" : "불필요");
      const proofParts: string[] = [];
      if (asset.licenseProofRef?.trim()) proofParts.push(asset.licenseProofRef.trim());
      if (asset.expiresAt?.trim()) proofParts.push(`만료 ${asset.expiresAt.slice(0, 10)}`);
      const proofText = proofParts.length > 0 ? proofParts.join(" · ") : "—";
      lines.push(
        `| \`${escapeMarkdownCell(asset.id)}\` | ${catLabel} | ${escapeMarkdownCell(asset.name)} | \`${escapeMarkdownCell(asset.licenseCode)}\` | ${formatLicenseStatusKo(asset.licenseStatus)} | ${escapeMarkdownCell(asset.creatorOrVendor || "적지 않음")} | ${escapeMarkdownCell(attribution)} | ${escapeMarkdownCell(proofText)} |`,
      );
    }
    lines.push("");
  }

  lines.push("## 2. 함께 적어야 하는 출처", "");
  if (rightsReport.attributionLines.length === 0) {
    lines.push("- 적은 소재 가운데 출처를 적어야 하는 것이 없어요.", "");
  } else {
    for (const credit of rightsReport.attributionLines) {
      lines.push(`- ${credit}`);
    }
    lines.push("");
  }

  lines.push("## 3. 회차별로 나눌 계획", "");
  lines.push("적어 둔 원고 크기로 셈했어요. 용량은 가로와 세로로 어림한 값이에요.", "");
  lines.push("| 회차 | 원고 크기 | 폭을 맞춘 크기 | 조각 수 | 옮긴 자리 | 어림 용량 |");
  lines.push("| --- | --- | --- | ---: | ---: | ---: |");
  for (const episode of batchPlan.episodes) {
    const mb = (episode.estimatedTotalBytes / (1024 * 1024)).toFixed(2);
    lines.push(
      `| ${episode.episodeCode} (${escapeMarkdownCell(episode.episodeTitle)}) | ${episode.sourceWidthPx}×${episode.sourceHeightPx}px | ${episode.targetWidthPx}×${episode.scaledHeightPx}px | ${episode.sliceCount} | ${episode.adjustedCutCount}곳 | 약 ${mb}MB |`,
    );
  }

  lines.push(
    "",
    "---",
    "",
    "> 계약하기 전에 소재마다 원본 사용권과 구매 기록을 확인하세요.",
    "",
  );

  return lines.join("\n");
}

/**
 * 적은 소재를 살펴보고 원고를 나눌 계획을 세워 납품 목록을 만든다.
 * 고칠 것이 하나라도 있으면 목록 대신 까닭을 돌려준다.
 */
export function buildEpisodeDeliveryPack(
  input: BuildEpisodeDeliveryPackInput,
): EpisodeDeliveryPackResult {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  if (!Number.isFinite(Date.parse(generatedAt))) {
    throw new Error("납품 목록을 만든 시각(generatedAt)이 올바른 ISO 날짜 형식이 아니에요.");
  }

  const projectId = input.projectId.trim();
  const seriesTitle = input.seriesTitle.trim() || "제목 없는 웹툰";
  const authorName = input.authorName.trim() || null;
  const format = resolveDeliveryFormat(input.platformId, input.format);
  const spec = getDeliveryPlatformSpec(input.platformId);

  const rightsReport = validateDeliveryRightsBom(input.rightsBomAssets, {
    evaluatedAt: generatedAt,
  });
  const batchPlan = planBatchEpisodeDelivery(input.episodes, {
    platformId: input.platformId,
    format,
  });

  const blockReasons: DeliveryPackBlockReason[] = [];
  if (!projectId) {
    blockReasons.push({ ko: "작품을 찾지 못했어요. 작품 목록에서 다시 열어 주세요.", en: "The project could not be found. Open it again from your projects." });
  }
  if (input.episodes.length === 0) {
    blockReasons.push({ ko: "적을 회차가 없어요.", en: "There are no episodes to list." });
  }
  for (const blocker of rightsReport.blockers) {
    blockReasons.push({ ko: blocker.messageKo, en: blocker.messageEn });
  }
  for (const diag of batchPlan.diagnostics) {
    if (diag.severity === "blocker") blockReasons.push({ ko: diag.messageKo, en: diag.messageEn });
  }

  if (blockReasons.length > 0 || !rightsReport.clearedForDelivery || !batchPlan.valid) {
    return Object.freeze({
      ok: false,
      blocked: true,
      blockReasons: Object.freeze(blockReasons),
      rightsReport,
      batchPlan,
      digest: null,
      materialListMarkdown: null,
      manifest: null,
      manifestJson: null,
      files: Object.freeze([] as const),
    });
  }

  const digest = computeDeterministicDigest(JSON.stringify({
    projectId,
    seriesTitle,
    platformId: input.platformId,
    format,
    generatedAt,
    assets: input.rightsBomAssets.map((a) => [a.id, a.licenseStatus, a.licenseCode, a.attributionText ?? ""]),
    episodes: batchPlan.episodes.map((ep) => [
      ep.episodeCode,
      ep.slices.map((s) => [s.fileName, s.widthPx, s.heightPx, s.yStartPx, s.yEndPx]),
    ]),
  }));

  const materialListMarkdown = buildMaterialListMarkdown({
    projectId,
    seriesTitle,
    authorName,
    generatedAt,
    digest,
    rightsReport,
    assets: input.rightsBomAssets,
    batchPlan,
  });

  const manifest: EpisodeDeliveryManifest = Object.freeze({
    schemaVersion: EPISODE_DELIVERY_MANIFEST_SCHEMA_VERSION,
    generatedAt,
    projectId,
    seriesTitle,
    authorName,
    digest,
    imagesIncluded: false,
    platform: Object.freeze({
      id: spec.id,
      labelKo: spec.labelKo,
      labelEn: spec.labelEn,
      targetWidthPx: spec.targetWidthPx,
      maxSliceHeightPx: spec.maxSliceHeightPx,
      maxSliceBytes: spec.maxSliceBytes,
      maxEpisodeBytes: spec.maxEpisodeBytes,
      format,
      colorSpace: spec.colorSpace,
      officiallyConfirmed: spec.officiallyConfirmed,
    }),
    materials: Object.freeze({
      listedBy: "author",
      checkedAt: rightsReport.evaluatedAt,
      totalCount: rightsReport.totalAssetCount,
      attributionRequiredCount: rightsReport.attributionRequiredCount,
      expiringSoonCount: rightsReport.warningCount,
      listPath: MATERIAL_LIST_PATH,
      attributionLines: rightsReport.attributionLines,
      items: Object.freeze(
        input.rightsBomAssets.map((asset) =>
          Object.freeze({
            id: asset.id,
            name: asset.name,
            category: asset.category,
            licenseStatus: asset.licenseStatus,
            licenseCode: asset.licenseCode,
            creatorOrVendor: asset.creatorOrVendor,
            requiresAttribution: asset.requiresAttribution,
            attributionText: asset.attributionText?.trim() || null,
            sourceUrl: asset.sourceUrl?.trim() || null,
            licenseProofRef: asset.licenseProofRef?.trim() || null,
            expiresAt: asset.expiresAt?.trim() || null,
          }),
        ),
      ),
    }),
    summary: Object.freeze({
      episodeCount: batchPlan.episodeCount,
      totalSliceCount: batchPlan.totalSliceCount,
      totalAdjustedCutCount: batchPlan.totalAdjustedCutCount,
      totalEstimatedBytes: batchPlan.totalEstimatedBytes,
    }),
    episodes: Object.freeze(
      batchPlan.episodes.map((episode) =>
        Object.freeze({
          episodeNumber: episode.episodeNumber,
          episodeCode: episode.episodeCode,
          episodeTitle: episode.episodeTitle,
          sourceWidthPx: episode.sourceWidthPx,
          sourceHeightPx: episode.sourceHeightPx,
          targetWidthPx: episode.targetWidthPx,
          scaledHeightPx: episode.scaledHeightPx,
          sliceCount: episode.sliceCount,
          adjustedCutCount: episode.adjustedCutCount,
          estimatedTotalBytes: episode.estimatedTotalBytes,
          slices: Object.freeze(
            episode.slices.map((slice) =>
              Object.freeze({
                index: slice.index,
                fileName: slice.fileName,
                widthPx: slice.widthPx,
                heightPx: slice.heightPx,
                yStartPx: slice.yStartPx,
                yEndPx: slice.yEndPx,
                estimatedBytes: slice.estimatedBytes,
                adjusted: slice.adjusted,
                avoidedZoneIds: slice.avoidedZoneIds,
              }),
            ),
          ),
        }),
      ),
    ),
    files: DELIVERY_LIST_FILES,
  });

  return Object.freeze({
    ok: true,
    blocked: false,
    blockReasons: Object.freeze([] as const),
    rightsReport,
    batchPlan,
    digest,
    materialListMarkdown,
    manifest,
    manifestJson: `${JSON.stringify(manifest, null, 2)}\n`,
    files: DELIVERY_LIST_FILES,
  });
}

/** 소재 목록과 나눌 계획 두 파일을 ZIP으로 묶는다. 같은 입력이면 늘 같은 ZIP이 나온다. */
export function createEpisodeDeliveryPackZip(pack: EpisodeDeliveryPackResult): Uint8Array {
  if (!pack.ok) {
    throw new Error(`납품 목록을 만들 수 없어요: ${pack.blockReasons[0]?.ko ?? "고칠 것이 남아 있어요."}`);
  }
  const options = { level: 6, mtime: ZIP_FIXED_MTIME } as const;
  return zipSync({
    [MATERIAL_LIST_PATH]: [textEncoder.encode(pack.materialListMarkdown), options],
    [DELIVERY_MANIFEST_PATH]: [textEncoder.encode(pack.manifestJson), options],
  });
}
