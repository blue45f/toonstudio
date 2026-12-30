/**
 * 어시스턴트 인계용 '작품 역자산 키트 ZIP' 로컬 번들러 (100% 온디바이스 · 동적 fflate).
 *
 * - `fflate` 의 `zipSync` 는 동적 `import("fflate")` 로만 불러와 스튜디오 진입 번들을 오염시키지 않는다.
 * - 트랙 L `evaluateExportRightsGate(mode: "commercial" | "personal-backup")` 로 fail-closed 판정한다.
 *   자기 확인 기록(PanelImportRights)만 있는 역자산은 법률 인증이 아니므로 상업 출고(`commercial`)를 차단하고
 *   개인 백업(`personal-backup`) 모드에서는 명시 확인 체크박스와 감사 기록을 요구한다.
 * - 모든 수록 파일의 실제 SHA-256 해시를 `manifest.json` 에 기록한다.
 */

import type { Zippable } from "fflate";

import {
  ExportRightsGateBlockedError,
  evaluateExportRightsGate,
  recordExportRightsOverrideAudit,
  type ExportRightsAuditStorage,
  type ExportRightsGateAsset,
  type ExportRightsGateMode,
  type ExportRightsGateResult,
} from "../export/studio-export-rights-gate";
import type { PanelImportRights } from "../panel-detect/panel-import-rights";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import type { SerialReverseAssetRole } from "../assets/serial-reverse-asset-store";
import { sha256PrefixedBytes } from "./slimsam-prop-extractor";
import type { ExtractedPropResult } from "./slimsam-prop-extractor";
import type { RecurringLocationRecord } from "./recurring-location-bank-store";
import type { UserPosePresetRecord } from "./user-pose-preset-store";

const DATA_URL_BASE64_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/iu;
const FIXED_ZIP_MTIME = new Date(Date.UTC(2026, 0, 1));
const STORE_ONLY_EXT_RE = /\.(?:png|jpe?g|webp|zip)$/iu;
const MAX_ZIP_FILES = 1_000;
const MAX_ZIP_TOTAL_BYTES = 250_000_000;

export interface KitRasterAssetInput {
  readonly assetId: string;
  readonly name: string;
  readonly role: SerialReverseAssetRole;
  readonly dataUrl: string;
  readonly sourceRights?: PanelImportRights | null;
  readonly contentHash?: `sha256:${string}`;
  readonly aiProvenance?: StudioPublishAiProvenance;
  /** 외부 CC0/상업 영수증으로 별도 검증된 경우에만 명시 지정한다. */
  readonly licenseCode?: string;
  readonly commercialAllowed?: boolean;
  readonly verified?: boolean;
  readonly episode?: string;
  readonly paletteHex?: readonly string[];
  readonly tags?: readonly string[];
}

export interface KitPoseInput {
  readonly preset: UserPosePresetRecord;
  readonly referenceOverlayDataUrl?: string;
  readonly referenceOverlayRights?: PanelImportRights | null;
}

export interface ReverseAssetKitInput {
  readonly workTitle: string;
  readonly episodeRange?: string;
  readonly mode: ExportRightsGateMode;
  readonly personalBackupAcknowledged?: boolean;
  readonly requireMetadataForCommercial?: boolean;
  readonly assets?: readonly KitRasterAssetInput[];
  readonly stamps?: readonly ExtractedPropResult[];
  readonly locations?: readonly RecurringLocationRecord[];
  readonly poses?: readonly KitPoseInput[];
  readonly worldviewMarkdown?: string | null;
  readonly nowIso?: string;
  readonly auditStorage?: ExportRightsAuditStorage | null;
}

export interface ReverseAssetKitManifestEntry {
  readonly path: string;
  readonly sizeBytes: number;
  readonly sha256: `sha256:${string}`;
  readonly role?: string;
}

export interface ReverseAssetKitManifest {
  readonly schema: "toonstudio.reverse-asset-kit";
  readonly version: 1;
  readonly workTitle: string;
  readonly episodeRange: string;
  readonly generatedAtUtc: string;
  readonly mode: ExportRightsGateMode;
  readonly commercialCleared: boolean;
  readonly rightsDecision: ExportRightsGateResult["decision"];
  readonly metadataStatus: ExportRightsGateResult["metadataStatus"];
  readonly counts: {
    readonly assets: number;
    readonly stamps: number;
    readonly locations: number;
    readonly poses: number;
    readonly worldviewIncluded: boolean;
  };
  readonly files: readonly ReverseAssetKitManifestEntry[];
  readonly warnings: readonly string[];
}

export interface ReverseAssetKitPlan {
  readonly gate: ExportRightsGateResult;
  readonly estimatedFileCount: number;
  readonly estimatedBytes: number;
  readonly unverifiedRightsCount: number;
  readonly warnings: readonly string[];
  readonly suggestedFileName: string;
}

export interface ReverseAssetKitBundleResult {
  readonly zipBytes: Uint8Array;
  readonly fileName: string;
  readonly manifest: ReverseAssetKitManifest;
  readonly gate: ExportRightsGateResult;
  readonly totalBytes: number;
  readonly fileCount: number;
}

function safeFileSlug(raw: string, fallback: string): string {
  const ascii = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48);
  return ascii || fallback;
}

function assertSafeZipPath(path: string): void {
  if (!/^[A-Za-z0-9_./-]+$/u.test(path) || path.startsWith("/") || path.split("/").includes("..")) {
    throw new Error(`안전하지 않은 ZIP 내부 경로예요: ${path}`);
  }
}

function decodeDataUrl(dataUrl: string): { readonly bytes: Uint8Array; readonly ext: string; readonly mimeType: string } {
  const match = DATA_URL_BASE64_RE.exec(dataUrl.trim());
  if (!match) {
    throw new Error("PNG, JPEG, WebP data URL 이미지 데이터만 키트에 담을 수 있어요.");
  }
  const mimeType = match[1]!.toLowerCase();
  const binary = atob(match[2]!);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const ext = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
  return { bytes, ext, mimeType };
}

function roleFolder(role: SerialReverseAssetRole): "fg" | "bg" | "props" {
  if (role === "serial-fg") return "fg";
  if (role === "serial-bg") return "bg";
  return "props";
}

function buildGateAssets(input: ReverseAssetKitInput): readonly ExportRightsGateAsset[] {
  const out: ExportRightsGateAsset[] = [];
  for (const asset of input.assets ?? []) {
    const isExplicitlyCleared = asset.verified === true && asset.commercialAllowed === true && Boolean(asset.licenseCode);
    out.push({
      assetId: asset.assetId,
      name: asset.name,
      licenseCode: isExplicitlyCleared ? asset.licenseCode! : "UNKNOWN",
      rawLicenseCode: isExplicitlyCleared
        ? asset.licenseCode!
        : asset.sourceRights
          ? "SELF-ATTESTED-UNKNOWN"
          : "UNKNOWN",
      commercialAllowed: isExplicitlyCleared,
      verified: isExplicitlyCleared,
      sourceOrigin: asset.sourceRights ? "연재 역자산 자기 확인(법률 인증 아님)" : "출처 기록 없음",
    });
  }
  for (const stamp of input.stamps ?? []) {
    out.push({
      assetId: stamp.stampId,
      name: stamp.name,
      licenseCode: "UNKNOWN",
      rawLicenseCode: "SELF-ATTESTED-UNKNOWN",
      commercialAllowed: false,
      verified: false,
      sourceOrigin: "SlimSAM 추출 스탬프 자기 확인(법률 인증 아님)",
    });
  }
  for (const pose of input.poses ?? []) {
    if (!pose.referenceOverlayDataUrl) continue;
    out.push({
      assetId: `pose-ref:${pose.preset.id}`,
      name: `${pose.preset.name} 참고 오버레이`,
      licenseCode: "UNKNOWN",
      rawLicenseCode: pose.referenceOverlayRights ? "SELF-ATTESTED-UNKNOWN" : "UNKNOWN",
      commercialAllowed: false,
      verified: false,
      sourceOrigin: "포저 배경 참고 오버레이(법률 인증 아님)",
    });
  }
  return Object.freeze(out);
}

function buildKitWarnings(input: ReverseAssetKitInput, gate: ExportRightsGateResult): readonly string[] {
  const warnings: string[] = [];
  if (gate.metadataStatus === "empty") {
    warnings.push("포함된 이미지 소재가 없어 권리 통과로 간주하지 않았어요.");
  }
  if (gate.blockedItems.length > 0) {
    warnings.push(`상업 이용 미확인·제한 항목 ${gate.blockedItems.length}건이 포함돼 있어요. 외부 공개·상업 납품 전 반드시 권리 증빙을 확인하세요.`);
  }
  if ((input.poses?.length ?? 0) > 0) {
    warnings.push("포즈 프리셋은 화면의 카메라·관절 보정·체형·표정·조명 설정과 선택적 온디바이스 3D 추정 관절을 함께 기록해요. 가려진 부위는 포저에서 보정 여부를 확인하세요.");
  }
  return Object.freeze(warnings);
}

function buildReadmeText(input: ReverseAssetKitInput, gate: ExportRightsGateResult, warnings: readonly string[]): string {
  const lines: string[] = [
    `ToonStudio 작품 역자산 인계 키트`,
    `작품명: ${input.workTitle.trim() || "제목 없음"}`,
    `회차 범위: ${input.episodeRange?.trim() || "미지정"}`,
    `출력 모드: ${input.mode === "commercial" ? "상업 출고 점검 통과" : "개인 백업 / 내부 인계 전용(상업 게시 금지 확인 필요)"}`,
    `상업 출고 승인 여부: ${gate.decision === "allow" && gate.metadataStatus === "verified" ? "YES (권리 게이트 통과)" : "NO (미확인·제한 또는 빈 목록)"}`,
    "",
  ];
  if (gate.blockedItems.length > 0) {
    lines.push("!!! 경고: 비상업 또는 권리 미확인 자산이 포함되어 있어요 !!!");
    lines.push("이 패키지는 개인 백업·어시스턴트 내부 참고용으로만 보관하고 상업 게시하지 마세요.");
    for (const item of gate.blockedItems) {
      lines.push(`- ${item.name} (${item.licenseCode}): ${item.reasonsKo.join(" / ")}`);
    }
    lines.push("");
  }
  lines.push("[폴더 구성]");
  lines.push("- manifest.json: 수록 파일 목록, 실제 SHA-256 해시, 권리 판정 요약");
  lines.push("- assets/fg|bg|props/: 역할별 역자산 이미지 및 .rights.json 출처 사이드카");
  lines.push("- stamps/: SlimSAM 온디바이스 추출 소품 스탬프 PNG 및 .rights.json");
  lines.push("- locations/locations.json: 반복 로케이션 뱅크 및 팔레트·조명 메모");
  lines.push("- poses/: /studio/poser 사용자 저장 포즈 프리셋 JSON(+ 참고 오버레이)");
  if (input.worldviewMarkdown?.trim()) {
    lines.push("- bible/worldview-summary.md: 역세계관 분석 바이블 요약");
  }
  if (warnings.length > 0) {
    lines.push("", "[주의 사항]");
    warnings.forEach((warning) => lines.push(`- ${warning}`));
  }
  return `${lines.join("\n")}\n`;
}

export function buildReverseAssetKitPlan(input: ReverseAssetKitInput): ReverseAssetKitPlan {
  const gateAssets = buildGateAssets(input);
  const gate = evaluateExportRightsGate({
    mode: input.mode,
    assets: gateAssets,
    personalBackupAcknowledged: input.personalBackupAcknowledged,
    requireMetadataForCommercial: input.requireMetadataForCommercial,
  });
  const warnings = buildKitWarnings(input, gate);
  let estimatedFileCount = 3; // manifest.json + locations/locations.json + README-HANDOFF.txt
  let estimatedBytes = 4_096;
  for (const asset of input.assets ?? []) {
    estimatedFileCount += 2;
    estimatedBytes += Math.floor((asset.dataUrl.length * 3) / 4) + 512;
  }
  for (const stamp of input.stamps ?? []) {
    estimatedFileCount += 2;
    estimatedBytes += Math.floor((stamp.dataUrl.length * 3) / 4) + 512;
  }
  for (const pose of input.poses ?? []) {
    estimatedFileCount += pose.referenceOverlayDataUrl ? 2 : 1;
    estimatedBytes += 512 + (pose.referenceOverlayDataUrl ? Math.floor((pose.referenceOverlayDataUrl.length * 3) / 4) : 0);
  }
  if (input.worldviewMarkdown?.trim()) {
    estimatedFileCount += 1;
    estimatedBytes += input.worldviewMarkdown.length * 2;
  }
  const slug = safeFileSlug(input.workTitle, "toonstudio-kit");
  return Object.freeze({
    gate,
    estimatedFileCount,
    estimatedBytes,
    unverifiedRightsCount: gate.blockedItems.length,
    warnings,
    suggestedFileName: `${slug}-reverse-asset-kit.zip`,
  });
}

/**
 * 권리 게이트를 통과한 경우에만 실제 SHA-256 manifest 와 함께 로컬 ZIP 바이트를 생성한다.
 */
export async function bundleReverseAssetKitZip(
  input: ReverseAssetKitInput,
): Promise<ReverseAssetKitBundleResult> {
  const gateAssets = buildGateAssets(input);
  const gate = evaluateExportRightsGate({
    mode: input.mode,
    assets: gateAssets,
    personalBackupAcknowledged: input.personalBackupAcknowledged,
    requireMetadataForCommercial: input.requireMetadataForCommercial,
  });
  if (!gate.canExport) {
    throw new ExportRightsGateBlockedError(gate);
  }
  if (gate.decision === "require-override" && gate.overrideSatisfied) {
    recordExportRightsOverrideAudit(gate, {
      storage: input.auditStorage,
      nowIso: input.nowIso,
    });
  }

  const encoder = new TextEncoder();
  const rawFiles: Record<string, { readonly bytes: Uint8Array; readonly role?: string }> = {};
  const addText = (path: string, text: string, role?: string) => {
    assertSafeZipPath(path);
    rawFiles[path] = { bytes: encoder.encode(text), role };
  };
  const addBinary = (path: string, bytes: Uint8Array, role?: string) => {
    assertSafeZipPath(path);
    rawFiles[path] = { bytes, role };
  };

  (input.assets ?? []).forEach((asset, index) => {
    const decoded = decodeDataUrl(asset.dataUrl);
    const folder = roleFolder(asset.role);
    const base = `assets/${folder}/${String(index + 1).padStart(2, "0")}-${safeFileSlug(asset.name || asset.assetId, "asset")}`;
    addBinary(`${base}.${decoded.ext}`, decoded.bytes, asset.role);
    addText(`${base}.rights.json`, JSON.stringify({
      assetId: asset.assetId,
      name: asset.name,
      role: asset.role,
      contentHash: asset.contentHash ?? null,
      aiProvenance: asset.aiProvenance ?? null,
      episode: asset.episode ?? "",
      paletteHex: asset.paletteHex ?? [],
      tags: asset.tags ?? [],
      licenseCode: asset.verified && asset.commercialAllowed ? asset.licenseCode ?? "UNKNOWN" : "UNKNOWN",
      commercialAllowed: Boolean(asset.verified && asset.commercialAllowed),
      verified: Boolean(asset.verified && asset.commercialAllowed),
      sourceRights: asset.sourceRights ?? null,
    }, null, 2), "rights-sidecar");
  });

  (input.stamps ?? []).forEach((stamp, index) => {
    const decoded = decodeDataUrl(stamp.dataUrl);
    const base = `stamps/${String(index + 1).padStart(2, "0")}-${safeFileSlug(stamp.name || stamp.stampId, "stamp")}`;
    addBinary(`${base}.${decoded.ext}`, decoded.bytes, stamp.role);
    addText(`${base}.rights.json`, JSON.stringify({
      stampId: stamp.stampId,
      name: stamp.name,
      role: stamp.role,
      width: stamp.width,
      height: stamp.height,
      paletteHex: stamp.palette.map((s) => s.hex),
      sourceContentHash: stamp.contentHash,
      verified: false,
      commercialAllowed: false,
      sourceRights: stamp.sourceRights,
    }, null, 2), "rights-sidecar");
  });

  addText("locations/locations.json", JSON.stringify(input.locations ?? [], null, 2), "locations");

  (input.poses ?? []).forEach((entry, index) => {
    const base = `poses/${String(index + 1).padStart(2, "0")}-${safeFileSlug(entry.preset.name || entry.preset.id, "pose")}`;
    addText(`${base}.json`, JSON.stringify(entry.preset, null, 2), "pose-preset");
    if (entry.referenceOverlayDataUrl) {
      const decoded = decodeDataUrl(entry.referenceOverlayDataUrl);
      addBinary(`${base}.ref.${decoded.ext}`, decoded.bytes, "pose-ref");
    }
  });

  const worldviewIncluded = Boolean(input.worldviewMarkdown?.trim());
  if (worldviewIncluded) {
    addText("bible/worldview-summary.md", `${input.worldviewMarkdown!.trim()}\n`, "worldview-bible");
  }

  const warnings = buildKitWarnings(input, gate);
  addText("README-HANDOFF.txt", buildReadmeText(input, gate, warnings), "readme");

  const manifestEntries: ReverseAssetKitManifestEntry[] = [];
  const sortedPaths = Object.keys(rawFiles).sort();
  if (sortedPaths.length + 1 > MAX_ZIP_FILES) {
    throw new Error("키트에 담을 파일 수가 안전 상한(1,000개)을 넘었어요.");
  }
  let totalBytes = 0;
  for (const path of sortedPaths) {
    const item = rawFiles[path]!;
    totalBytes += item.bytes.byteLength;
    if (totalBytes > MAX_ZIP_TOTAL_BYTES) {
      throw new Error("키트 총 용량이 250MB 상한을 넘었어요.");
    }
    const sha256 = await sha256PrefixedBytes(item.bytes);
    manifestEntries.push(Object.freeze({
      path,
      sizeBytes: item.bytes.byteLength,
      sha256,
      ...(item.role ? { role: item.role } : {}),
    }));
  }

  const manifest: ReverseAssetKitManifest = Object.freeze({
    schema: "toonstudio.reverse-asset-kit",
    version: 1,
    workTitle: input.workTitle.trim() || "제목 없음",
    episodeRange: input.episodeRange?.trim() || "미지정",
    generatedAtUtc: input.nowIso ?? new Date().toISOString(),
    mode: input.mode,
    commercialCleared: gate.decision === "allow" && gate.metadataStatus === "verified",
    rightsDecision: gate.decision,
    metadataStatus: gate.metadataStatus,
    counts: {
      assets: input.assets?.length ?? 0,
      stamps: input.stamps?.length ?? 0,
      locations: input.locations?.length ?? 0,
      poses: input.poses?.length ?? 0,
      worldviewIncluded,
    },
    files: Object.freeze(manifestEntries),
    warnings,
  });

  const manifestBytes = encoder.encode(JSON.stringify(manifest, null, 2));
  totalBytes += manifestBytes.byteLength;

  const zippable: Zippable = {};
  for (const path of sortedPaths) {
    zippable[path] = [rawFiles[path]!.bytes, { level: STORE_ONLY_EXT_RE.test(path) ? 0 : 6, mtime: FIXED_ZIP_MTIME }];
  }
  zippable["manifest.json"] = [manifestBytes, { level: 6, mtime: FIXED_ZIP_MTIME }];

  const { zipSync } = await import("fflate");
  const zipBytes = zipSync(zippable);
  const fileName = `${safeFileSlug(input.workTitle, "toonstudio-kit")}-reverse-asset-kit.zip`;
  return Object.freeze({
    zipBytes,
    fileName,
    manifest,
    gate,
    totalBytes,
    fileCount: sortedPaths.length + 1,
  });
}
