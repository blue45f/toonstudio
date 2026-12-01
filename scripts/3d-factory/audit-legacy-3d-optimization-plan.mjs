#!/usr/bin/env node
/**
 * ToonStudio P0 0-크레딧 레거시 3D 에셋 최적화·중복 감사 오프라인 CLI.
 *
 * 기본 동작은 100% 읽기 전용·오프라인(외부 API 호출 0건, 유료 크레딧 0cr)이며
 * 바이너리 .glb/.vrm 헤더를 직접 파싱해 다음 병목을 실측 진단한다:
 *   1) 비압축 PNG/JPEG 텍스처(KHR_texture_basisu 누락) 및 추정 GPU VRAM (w * h * 4 * 1.33)
 *   2) EXT_meshopt_compression 미적용 지오메트리
 *   3) 과다 드로우콜 및 TEXCOORD_0 UV 누락 메시 (예: toonstudio_ecorche_mannequin_v3.glb)
 *   4) 근접 중복·퇴역 환경 팩 (expansion-v1 vs expansion-v2, hero-v1 vs hero-v2, 퇴역 mcp-free-v1)
 *   5) 우선순위화된 Blender 5.3 + glbforge P0 0크레딧 일괄 복구 계획 출력
 *
 * 사용법:
 *   node scripts/3d-factory/audit-legacy-3d-optimization-plan.mjs [--dry-run] [--json] [--fail-on-budget]
 *   node scripts/3d-factory/audit-legacy-3d-optimization-plan.mjs --root <dir> [--scan <rel1,rel2>] [--top 15]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const AUDIT_SCHEMA = "toonstudio.legacy-3d-optimization-plan/1";
export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DEFAULT_SCAN_DIRS = Object.freeze(["apps/web/public", "data"]);

const [GLB_MAGIC_UINT32, GLB_VERSION_2, CHUNK_JSON, CHUNK_BIN] = [0x46546c67, 2, 0x4e4f534a, 0x004e4942];
const MIB = 1024 * 1024;
const MIPMAP_OVERHEAD = 1.33;

export const LEGACY_3D_BUDGETS = Object.freeze({
  "mobile-hero@1": Object.freeze({ maxGpuVramBytes: 6 * MIB, maxDrawCalls: 4, maxFileBytes: 6 * MIB }),
  "vrm-hero@1": Object.freeze({ maxGpuVramBytes: 16 * MIB, maxDrawCalls: 12, maxFileBytes: 16 * MIB }),
  "desktop-hero@1": Object.freeze({ maxGpuVramBytes: 20 * MIB, maxDrawCalls: 8, maxFileBytes: 20 * MIB }),
});

export class UsageError extends Error {}

const toPosix = (p) => p.split(path.sep).join("/");
const compareLex = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const roundMb = (bytes) => Number((bytes / MIB).toFixed(2));

function readImageHeader(buf) {
  if (!buf || buf.length < 16) return null;
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: "image/png" };
  }
  if (buf.length >= 28 && buf[0] === 0xab && buf.subarray(1, 7).toString("ascii") === "KTX 20") {
    return { width: buf.readUInt32LE(20), height: buf.readUInt32LE(24), format: "image/ktx2" };
  }
  if (buf.length >= 30 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    const tag = buf.subarray(12, 16).toString("ascii");
    if (tag === "VP8X") {
      return {
        width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
        height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
        format: "image/webp",
      };
    }
    if (tag === "VP8L" && buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, format: "image/webp" };
    }
    if (tag === "VP8 ") {
      const sig = buf.indexOf(Buffer.from([0x9d, 0x01, 0x2a]), 20);
      if (sig >= 20 && sig + 7 <= buf.length) {
        return {
          width: buf.readUInt16LE(sig + 3) & 0x3fff,
          height: buf.readUInt16LE(sig + 5) & 0x3fff,
          format: "image/webp",
        };
      }
    }
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    for (let off = 2; off + 8 < buf.length && buf[off] === 0xff;) {
      const marker = buf[off + 1];
      const segLen = buf.readUInt16BE(off + 2);
      if (segLen < 2 || off + 2 + segLen > buf.length) break;
      if (marker === 0xc0 || marker === 0xc2) {
        return { width: buf.readUInt16BE(off + 7), height: buf.readUInt16BE(off + 5), format: "image/jpeg" };
      }
      off += 2 + segLen;
    }
  }
  return null;
}

export function estimateTextureVramBytes(width, height, format) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 0;
  const bytesPerTexel = format === "image/ktx2" ? 1 : 4;
  return Math.ceil(width * height * bytesPerTexel * MIPMAP_OVERHEAD);
}

export function inferAssetProfile(relPath) {
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".vrm") || lower.includes("/vrm/")) return "vrm-hero@1";
  if (lower.endsWith("-mobile.glb") || lower.endsWith("/mobile.glb")) return "mobile-hero@1";
  return "desktop-hero@1";
}

export function inspectGlbBinary(buf, relPath) {
  if (!Buffer.isBuffer(buf) || buf.length < 20) {
    return { relPath, valid: false, error: "GLB 최소 헤더 크기(20B) 미만" };
  }
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const declaredLength = buf.readUInt32LE(8);
  if (magic !== GLB_MAGIC_UINT32 || version !== GLB_VERSION_2 || declaredLength !== buf.length) {
    return { relPath, valid: false, error: `GLB v2 헤더 불일치(version=${version}, declared=${declaredLength}, actual=${buf.length})` };
  }

  let offset = 12;
  let doc = null;
  let binary = Buffer.alloc(0);
  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const end = offset + 8 + chunkLen;
    if (chunkLen % 4 !== 0 || end > buf.length) {
      return { relPath, valid: false, error: "GLB 청크 정렬/경계 오류" };
    }
    const payload = buf.subarray(offset + 8, end);
    if (chunkType === CHUNK_JSON && doc === null) {
      let trimEnd = payload.length;
      while (trimEnd > 0 && (payload[trimEnd - 1] === 0x20 || payload[trimEnd - 1] === 0x00)) trimEnd -= 1;
      try {
        doc = JSON.parse(payload.subarray(0, trimEnd).toString("utf8"));
      } catch (err) {
        return { relPath, valid: false, error: `GLB JSON 파싱 실패: ${err.message}` };
      }
    } else if (chunkType === CHUNK_BIN) {
      binary = payload;
    }
    offset = end;
  }
  if (!doc || typeof doc !== "object") {
    return { relPath, valid: false, error: "GLB JSON 청크 누락" };
  }

  const accessors = Array.isArray(doc.accessors) ? doc.accessors : [];
  const bufferViews = Array.isArray(doc.bufferViews) ? doc.bufferViews : [];
  const extensionsUsed = Array.isArray(doc.extensionsUsed) ? [...doc.extensionsUsed] : [];
  const extensionsRequired = Array.isArray(doc.extensionsRequired) ? [...doc.extensionsRequired] : [];
  const extSet = new Set([...extensionsUsed, ...extensionsRequired]);

  let triangles = 0;
  let drawCalls = 0;
  let missingUvPrimitives = 0;
  for (const mesh of Array.isArray(doc.meshes) ? doc.meshes : []) {
    for (const prim of Array.isArray(mesh.primitives) ? mesh.primitives : []) {
      drawCalls += 1;
      const attrs = prim.attributes ?? {};
      if (!Number.isInteger(attrs.TEXCOORD_0)) missingUvPrimitives += 1;
      const mode = Number.isInteger(prim.mode) ? prim.mode : 4;
      const posAcc = Number.isInteger(attrs.POSITION) ? accessors[attrs.POSITION] : null;
      const count = Number((Number.isInteger(prim.indices) ? accessors[prim.indices] : null)?.count ?? posAcc?.count ?? 0);
      if (mode === 4) triangles += Math.floor(count / 3);
      else if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);
    }
  }

  let imageCount = 0;
  let uncompressedPngJpegCount = 0;
  let webpTextureCount = 0;
  let ktx2TextureCount = 0;
  let maxTextureSize = 0;
  let textureFileBytes = 0;
  let estimatedGpuVramBytes = 0;
  let estimatedKtx2TargetVramBytes = 0;

  for (const image of Array.isArray(doc.images) ? doc.images : []) {
    imageCount += 1;
    const view = Number.isInteger(image.bufferView) ? bufferViews[image.bufferView] : null;
    let dim = null;
    if (view) {
      const start = Number(view.byteOffset ?? 0);
      const len = Number(view.byteLength ?? 0);
      if (start >= 0 && len >= 0 && start + len <= binary.length) {
        textureFileBytes += len;
        dim = readImageHeader(binary.subarray(start, start + len));
      }
    }
    const fmt = dim?.format ?? (typeof image.mimeType === "string" ? image.mimeType.toLowerCase() : "unknown");
    if (fmt === "image/ktx2") ktx2TextureCount += 1;
    else if (fmt === "image/webp") webpTextureCount += 1;
    else uncompressedPngJpegCount += 1;

    if (dim) {
      maxTextureSize = Math.max(maxTextureSize, dim.width, dim.height);
      estimatedGpuVramBytes += estimateTextureVramBytes(dim.width, dim.height, fmt);
      estimatedKtx2TargetVramBytes += estimateTextureVramBytes(dim.width, dim.height, "image/ktx2");
    }
  }

  const profile = inferAssetProfile(relPath);
  const budget = LEGACY_3D_BUDGETS[profile];
  const hasMeshopt = extSet.has("EXT_meshopt_compression");
  const hasKtx2 = extSet.has("KHR_texture_basisu") || (imageCount > 0 && ktx2TextureCount === imageCount);
  const hasDraco = extSet.has("KHR_draco_mesh_compression");
  const missingKtx2ForRaster = imageCount > 0 && !extSet.has("KHR_texture_basisu") && (uncompressedPngJpegCount > 0 || webpTextureCount > 0);
  const vramBudgetExceeded = estimatedGpuVramBytes > budget.maxGpuVramBytes;
  const highDrawCalls = drawCalls > budget.maxDrawCalls;
  const fileSizeExceeded = buf.length > budget.maxFileBytes;
  const missingUvs = drawCalls > 0 && missingUvPrimitives > 0;

  const issues = [];
  if (hasDraco) issues.push("forbidden-draco");
  if (missingKtx2ForRaster && uncompressedPngJpegCount > 0) issues.push("uncompressed-png-jpeg");
  if (vramBudgetExceeded) issues.push("gpu-vram-over-budget");
  if (!hasMeshopt) issues.push("missing-meshopt");
  if (highDrawCalls) issues.push("high-draw-calls");
  if (missingUvs) issues.push("missing-uvs");
  if (fileSizeExceeded) issues.push("file-size-over-budget");

  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  return {
    relPath,
    valid: true,
    profile,
    bytes: buf.length,
    sha256,
    triangles,
    drawCalls,
    materials: Array.isArray(doc.materials) ? doc.materials.length : 0,
    images: imageCount,
    uncompressedPngJpegCount,
    webpTextureCount,
    ktx2TextureCount,
    maxTextureSize,
    textureFileBytes,
    estimatedGpuVramBytes,
    estimatedKtx2TargetVramBytes,
    estimatedVramSavingsBytes: Math.max(0, estimatedGpuVramBytes - estimatedKtx2TargetVramBytes),
    missingUvPrimitives,
    hasMeshopt,
    hasKtx2,
    hasDraco,
    issues,
    budgetViolations: issues.filter(
      (code) => code === "forbidden-draco" || code === "gpu-vram-over-budget" || code === "high-draw-calls" || code === "missing-uvs" || code === "file-size-over-budget",
    ),
  };
}

function collectGlbVrmFiles(rootReal, scanDirs) {
  const files = [];
  const visitedDirs = new Set();
  const walk = (absDir) => {
    const realDir = fs.realpathSync(absDir);
    if (realDir !== rootReal && !realDir.startsWith(`${rootReal}${path.sep}`)) return;
    if (visitedDirs.has(realDir)) return;
    visitedDirs.add(realDir);
    const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => compareLex(a.name, b.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === ".git") continue;
        walk(full);
      } else if (entry.isFile() && /\.(?:glb|vrm)$/iu.test(entry.name)) {
        files.push(toPosix(path.relative(rootReal, full)));
      }
    }
  };
  for (const rel of scanDirs) {
    const abs = path.resolve(rootReal, rel);
    if (!fs.existsSync(abs)) continue;
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) walk(abs);
    else if (st.isFile() && /\.(?:glb|vrm)$/iu.test(abs)) {
      const realFile = fs.realpathSync(abs);
      if (realFile.startsWith(`${rootReal}${path.sep}`)) files.push(toPosix(path.relative(rootReal, realFile)));
    }
  }
  return [...new Set(files)].sort(compareLex);
}

/**
 * 근접 중복 환경 팩(expansion-v1 vs expansion-v2, hero-v1 vs hero-v2, 퇴역 mcp-free-v1 vs authored-v1)
 * 및 동일 SHA-256 바이너리 중복을 결정론적으로 검출한다.
 */
export function detectDuplicateAndRetiredPacks(assets) {
  const validAssets = assets.filter((a) => a.valid);
  const packFindings = [];

  const groupByPrefix = (segment) =>
    validAssets.filter((a) => a.relPath.includes(`/environments/${segment}/`) || a.relPath.startsWith(`environments/${segment}/`));

  // 1) expansion-v1 vs expansion-v2 동일 파일명 근접 중복
  const expV1 = groupByPrefix("expansion-v1");
  const expV2 = groupByPrefix("expansion-v2");
  if (expV1.length > 0 && expV2.length > 0) {
    const v2ByName = new Map(expV2.map((a) => [path.posix.basename(a.relPath), a]));
    const overlapped = [];
    let reclaimableBytes = 0;
    for (const item of expV1) {
      const name = path.posix.basename(item.relPath);
      const twin = v2ByName.get(name);
      if (twin) {
        const sizeDeltaPct = Number(((Math.abs(item.bytes - twin.bytes) / Math.max(1, item.bytes)) * 100).toFixed(2));
        overlapped.push({ name, legacyPath: item.relPath, newerPath: twin.relPath, legacyBytes: item.bytes, newerBytes: twin.bytes, sizeDeltaPct });
        reclaimableBytes += item.bytes;
      }
    }
    if (overlapped.length > 0) {
      packFindings.push({
        id: "near-duplicate-expansion-v1-vs-v2",
        severity: "high",
        kind: "near-duplicate-pack",
        legacyPack: "environments/expansion-v1",
        supersedingPack: "environments/expansion-v2",
        overlapCount: overlapped.length,
        reclaimableBytes,
        reclaimableMb: roundMb(reclaimableBytes),
        items: overlapped,
        actionKo: "expansion-v1 중복 5종을 아카이브/제거하고 expansion-v2 정본에 Meshopt+KTX2 압축을 적용한다.",
      });
    }
  }

  // 2) 퇴역 mcp-free-v1 팩 (무료/비상업 레거시 + authored-v1과 모듈명 중복)
  const mcpFree = groupByPrefix("mcp-free-v1");
  const authoredV1 = groupByPrefix("authored-v1");
  if (mcpFree.length > 0) {
    const authoredNames = new Set(authoredV1.map((a) => path.posix.basename(a.relPath)));
    const overlapped = mcpFree
      .map((item) => ({
        name: path.posix.basename(item.relPath),
        legacyPath: item.relPath,
        legacyBytes: item.bytes,
        replacedByAuthoredV1: authoredNames.has(path.posix.basename(item.relPath)),
      }));
    const reclaimableBytes = mcpFree.reduce((sum, a) => sum + a.bytes, 0);
    packFindings.push({
      id: "retired-pack-mcp-free-v1",
      severity: "high",
      kind: "retired-pack",
      legacyPack: "environments/mcp-free-v1",
      supersedingPack: authoredV1.length > 0 ? "environments/authored-v1" : null,
      overlapCount: overlapped.filter((o) => o.replacedByAuthoredV1).length,
      totalRetiredFiles: mcpFree.length,
      reclaimableBytes,
      reclaimableMb: roundMb(reclaimableBytes),
      items: overlapped,
      actionKo: "퇴역한 mcp-free-v1 팩을 공개 배포 번들에서 제거하고 authored-v1 단일 정본으로 통합한다.",
    });
  }

  // 3) hero-v1 vs hero-v2 이중 히어로 환경 팩 + 루트 단일 GLB 중복 점검
  const heroV1 = groupByPrefix("hero-v1");
  const heroV2 = groupByPrefix("hero-v2");
  if (heroV1.length > 0 && heroV2.length > 0) {
    const heroV1Bytes = heroV1.reduce((sum, a) => sum + a.bytes, 0);
    const heroV2Bytes = heroV2.reduce((sum, a) => sum + a.bytes, 0);
    const rootSingleEnvs = validAssets.filter((a) =>
      /(?:^|\/)environments\/[^/]+\.glb$/u.test(a.relPath),
    );
    const heroV2SceneSlugs = new Set(
      heroV2.map((a) => {
        const parts = a.relPath.split("/");
        return parts[parts.length - 2] ?? "";
      }),
    );
    const supersededRootEnvs = rootSingleEnvs.filter((a) => {
      const stem = path.posix.basename(a.relPath, ".glb").replace(/^korean_/u, "kr_");
      return [...heroV2SceneSlugs].some((slug) => slug.includes(stem) || stem.includes(slug.replace(/^kr_/u, "")));
    });
    const reclaimableBytes = supersededRootEnvs.reduce((sum, a) => sum + a.bytes, 0);
    packFindings.push({
      id: "parallel-hero-v1-vs-hero-v2-pack",
      severity: "medium",
      kind: "pack-consolidation",
      legacyPack: "environments/hero-v1",
      supersedingPack: "environments/hero-v2",
      heroV1Files: heroV1.length,
      heroV2Files: heroV2.length,
      heroV1Mb: roundMb(heroV1Bytes),
      heroV2Mb: roundMb(heroV2Bytes),
      supersededRootFiles: supersededRootEnvs.map((a) => a.relPath),
      reclaimableBytes,
      reclaimableMb: roundMb(reclaimableBytes),
      actionKo: "hero-v1(플랫 레이아웃)과 hero-v2(desktop/mobile 폴더 레이아웃) 및 중복 루트 환경 GLB를 단일 표준 레이아웃 + KTX2/Meshopt로 통일한다.",
    });
  }

  // 4) 정확히 동일한 SHA-256 바이너리 중복
  const bySha = new Map();
  for (const asset of validAssets) {
    const list = bySha.get(asset.sha256) ?? [];
    list.push(asset);
    bySha.set(asset.sha256, list);
  }
  const exactByteDuplicates = [];
  for (const [sha256, list] of bySha.entries()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => compareLex(a.relPath, b.relPath));
    const wastedBytes = sorted.slice(1).reduce((sum, a) => sum + a.bytes, 0);
    exactByteDuplicates.push({
      sha256,
      count: sorted.length,
      wastedBytes,
      wastedMb: roundMb(wastedBytes),
      files: sorted.map((a) => a.relPath),
    });
  }
  exactByteDuplicates.sort((a, b) => b.wastedBytes - a.wastedBytes || compareLex(a.sha256, b.sha256));

  return { packFindings, exactByteDuplicates };
}

export function buildP0RemediationPlan(assets, duplicates) {
  const valid = assets.filter((a) => a.valid);
  const dracoAssets = valid.filter((a) => a.hasDraco);
  const pngJpegAssets = valid
    .filter((a) => a.uncompressedPngJpegCount > 0 && !a.hasKtx2)
    .sort((a, b) => b.estimatedVramSavingsBytes - a.estimatedVramSavingsBytes || compareLex(a.relPath, b.relPath));
  const missingMeshoptAssets = valid
    .filter((a) => !a.hasMeshopt)
    .sort((a, b) => b.bytes - a.bytes || compareLex(a.relPath, b.relPath));
  const uvAndDrawCallAssets = valid
    .filter((a) => a.missingUvPrimitives > 0 || a.issues.includes("high-draw-calls"))
    .sort((a, b) => (b.missingUvPrimitives - a.missingUvPrimitives) || (b.drawCalls - a.drawCalls) || compareLex(a.relPath, b.relPath));

  const totalPackReclaimBytes = duplicates.packFindings.reduce((s, p) => s + (p.reclaimableBytes ?? 0), 0)
    + duplicates.exactByteDuplicates.reduce((s, d) => s + d.wastedBytes, 0);
  const totalVramSavingsBytes = pngJpegAssets.reduce((s, a) => s + a.estimatedVramSavingsBytes, 0);
  const totalUncompressedMeshBytes = missingMeshoptAssets.reduce((s, a) => s + a.bytes, 0);

  const steps = [];
  if (duplicates.packFindings.length > 0 || duplicates.exactByteDuplicates.length > 0) {
    steps.push({
      priority: "P0-1",
      titleKo: "중복·퇴역 환경 팩 정리 (expansion-v1 / mcp-free-v1 / hero-v1·v2)",
      paidCredits: 0,
      tool: "git-rm + manifest-sync (0cr)",
      affectedCount: duplicates.packFindings.length + duplicates.exactByteDuplicates.length,
      estimatedDiskReclaimMb: roundMb(totalPackReclaimBytes),
      commandTemplate: "node scripts/3d-factory/audit-legacy-3d-optimization-plan.mjs --json # 중복 목록 확인 후 레거시 팩 참조 정리",
      sampleTargets: duplicates.packFindings.map((p) => p.legacyPack),
    });
  }
  if (pngJpegAssets.length > 0) {
    steps.push({
      priority: "P0-2",
      titleKo: "비압축 PNG/JPEG 텍스처 → KHR_texture_basisu(KTX2) 일괄 트랜스코딩",
      paidCredits: 0,
      tool: "glbforge optimize_glb (KHR_texture_basisu UASTC/ETC1S, 0cr)",
      affectedCount: pngJpegAssets.length,
      estimatedGpuVramSavingsMb: roundMb(totalVramSavingsBytes),
      commandTemplate: "glbforge optimize_glb --profile desktop-hero@1 --texture-codec ktx2 --meshopt <input.glb> <output.glb>",
      sampleTargets: pngJpegAssets.slice(0, 8).map((a) => a.relPath),
    });
  }
  if (missingMeshoptAssets.length > 0) {
    steps.push({
      priority: "P0-3",
      titleKo: "EXT_meshopt_compression 미적용 GLB/VRM 일괄 지오메트리 압축",
      paidCredits: 0,
      tool: "glbforge optimize_glb (EXT_meshopt_compression, 0cr)",
      affectedCount: missingMeshoptAssets.length,
      currentTotalMb: roundMb(totalUncompressedMeshBytes),
      commandTemplate: "glbforge optimize_glb --meshopt --keep-vrm-extensions <input.glb|vrm> <output.glb|vrm>",
      sampleTargets: missingMeshoptAssets.slice(0, 8).map((a) => a.relPath),
    });
  }
  if (uvAndDrawCallAssets.length > 0) {
    steps.push({
      priority: "P0-4",
      titleKo: "UV 누락(TEXCOORD_0) 복구 및 과다 드로우콜 재질 슬롯 병합",
      paidCredits: 0,
      tool: "Blender 5.3 headless (Smart UV Project + material batch join, 0cr)",
      affectedCount: uvAndDrawCallAssets.length,
      missingUvFilesCount: valid.filter((a) => a.missingUvPrimitives > 0).length,
      highDrawCallFilesCount: valid.filter((a) => a.issues.includes("high-draw-calls")).length,
      commandTemplate: "/Users/hjunkim/.local/bin/blender --background --factory-startup --python-exit-code 42 --python tools/blender/batch_uv_and_drawcall_merge.py -- --input <target.glb> --uv-margin 0.02 --merge-by-material",
      sampleTargets: uvAndDrawCallAssets.slice(0, 8).map((a) => a.relPath),
    });
  }
  if (dracoAssets.length > 0) {
    steps.push({
      priority: "P0-5",
      titleKo: "금지 코덱(KHR_draco_mesh_compression) 제거 및 Meshopt 재인코딩",
      paidCredits: 0,
      tool: "glbforge optimize_glb (Draco decode -> EXT_meshopt_compression, 0cr)",
      affectedCount: dracoAssets.length,
      commandTemplate: "glbforge optimize_glb --strip-draco --meshopt <input.glb> <output.glb>",
      sampleTargets: dracoAssets.slice(0, 8).map((a) => a.relPath),
    });
  }

  return {
    totalPaidCredits: 0,
    externalApiCalls: 0,
    steps,
  };
}

export function auditLegacy3dAssets({ root = DEFAULT_ROOT, scanDirs = DEFAULT_SCAN_DIRS, dryRun = true } = {}) {
  const resolvedRoot = path.resolve(root);
  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    throw new UsageError(`루트 디렉터리가 존재하지 않습니다: ${resolvedRoot}`);
  }
  const rootReal = fs.realpathSync(resolvedRoot);
  const relFiles = collectGlbVrmFiles(rootReal, scanDirs);
  const assets = [];
  for (const rel of relFiles) {
    const buf = fs.readFileSync(path.join(rootReal, rel));
    assets.push(inspectGlbBinary(buf, rel));
  }

  const valid = assets.filter((a) => a.valid);
  const invalid = assets.filter((a) => !a.valid);
  const duplicates = detectDuplicateAndRetiredPacks(valid);
  const remediationPlan = buildP0RemediationPlan(valid, duplicates);

  const totalBytes = valid.reduce((s, a) => s + a.bytes, 0);
  const totalGpuVramBytes = valid.reduce((s, a) => s + a.estimatedGpuVramBytes, 0);
  const totalKtx2TargetVramBytes = valid.reduce((s, a) => s + a.estimatedKtx2TargetVramBytes, 0);
  const missingMeshoptCount = valid.filter((a) => !a.hasMeshopt).length;
  const uncompressedPngJpegAssets = valid.filter((a) => a.uncompressedPngJpegCount > 0 && !a.hasKtx2).length;
  const missingUvAssets = valid.filter((a) => a.missingUvPrimitives > 0).length;
  const highDrawCallAssets = valid.filter((a) => a.issues.includes("high-draw-calls")).length;
  const vramOverBudgetAssets = valid.filter((a) => a.issues.includes("gpu-vram-over-budget")).length;
  const dracoAssets = valid.filter((a) => a.hasDraco).length;
  const budgetViolationCount =
    invalid.length +
    valid.filter((a) => a.budgetViolations.length > 0).length +
    duplicates.packFindings.filter((p) => p.severity === "high").length;

  const topVramOffenders = [...valid]
    .filter((a) => a.estimatedGpuVramBytes > 0)
    .sort((a, b) => b.estimatedGpuVramBytes - a.estimatedGpuVramBytes || compareLex(a.relPath, b.relPath))
    .slice(0, 15)
    .map((a) => ({
      relPath: a.relPath,
      profile: a.profile,
      bytesMb: roundMb(a.bytes),
      estimatedGpuVramMb: roundMb(a.estimatedGpuVramBytes),
      ktx2TargetVramMb: roundMb(a.estimatedKtx2TargetVramBytes),
      uncompressedPngJpegCount: a.uncompressedPngJpegCount,
      hasMeshopt: a.hasMeshopt,
    }));

  const topDrawCallAndUvOffenders = [...valid]
    .filter((a) => a.missingUvPrimitives > 0 || a.issues.includes("high-draw-calls"))
    .sort((a, b) => (b.missingUvPrimitives - a.missingUvPrimitives) || (b.drawCalls - a.drawCalls) || compareLex(a.relPath, b.relPath))
    .slice(0, 15)
    .map((a) => ({
      relPath: a.relPath,
      profile: a.profile,
      bytesMb: roundMb(a.bytes),
      drawCalls: a.drawCalls,
      missingUvPrimitives: a.missingUvPrimitives,
      materials: a.materials,
      hasMeshopt: a.hasMeshopt,
    }));

  return {
    schema: AUDIT_SCHEMA,
    readOnly: true,
    dryRun: Boolean(dryRun),
    paidCredits: 0,
    externalApiCalls: 0,
    root: rootReal,
    scanDirs: [...scanDirs],
    budgets: LEGACY_3D_BUDGETS,
    budgetPassed: budgetViolationCount === 0,
    summary: {
      totalFiles: assets.length,
      validFiles: valid.length,
      invalidFiles: invalid.length,
      totalDiskMb: roundMb(totalBytes),
      estimatedTotalGpuVramMb: roundMb(totalGpuVramBytes),
      estimatedKtx2TargetVramMb: roundMb(totalKtx2TargetVramBytes),
      estimatedVramSavingsMb: roundMb(Math.max(0, totalGpuVramBytes - totalKtx2TargetVramBytes)),
      missingMeshoptCount,
      uncompressedPngJpegAssets,
      missingUvAssets,
      highDrawCallAssets,
      vramOverBudgetAssets,
      dracoAssets,
      duplicatePackFindings: duplicates.packFindings.length,
      exactByteDuplicateGroups: duplicates.exactByteDuplicates.length,
      budgetViolationCount,
    },
    duplicates,
    topVramOffenders,
    topDrawCallAndUvOffenders,
    invalidAssets: invalid,
    remediationPlan,
    assets,
  };
}

export function parseCliArgs(argv) {
  const opts = {
    root: DEFAULT_ROOT,
    scanDirs: [...DEFAULT_SCAN_DIRS],
    json: false,
    dryRun: true,
    failOnBudget: false,
    top: 10,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const take = () => {
      const val = argv[++i];
      if (val === undefined || val.startsWith("--")) throw new UsageError(`${arg} 옵션에는 값이 필요합니다.`);
      return val;
    };
    if (arg === "--json") opts.json = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--fail-on-budget") opts.failOnBudget = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--root") opts.root = path.resolve(take());
    else if (arg.startsWith("--root=")) opts.root = path.resolve(arg.slice("--root=".length));
    else if (arg === "--scan") opts.scanDirs = take().split(",").map((s) => s.trim()).filter(Boolean);
    else if (arg.startsWith("--scan=")) opts.scanDirs = arg.slice("--scan=".length).split(",").map((s) => s.trim()).filter(Boolean);
    else if (arg === "--top" || arg.startsWith("--top=")) {
      const raw = arg === "--top" ? take() : arg.slice("--top=".length);
      const parsed = Number(raw);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 100) {
        throw new UsageError("--top 옵션은 1~100 사이의 정수여야 합니다.");
      }
      opts.top = parsed;
    } else {
      throw new UsageError(`알 수 없는 옵션입니다: ${arg}`);
    }
  }
  return opts;
}

export function formatTextReport(report, topLimit = 10) {
  const s = report.summary;
  const lines = [
    `[3d-legacy-audit] P0 0-크레딧 레거시 3D 에셋 감사 완료 (읽기 전용 · 유료 크레딧 0cr · 외부 API 0건)`,
    `- 스캔 대상: ${s.validFiles.toLocaleString("en-US")}개 유효 GLB/VRM (손상 ${s.invalidFiles}건 · 총 ${s.totalDiskMb} MiB)`,
    `- 텍스처 GPU VRAM(RGBA8×1.33 추정): ${s.estimatedTotalGpuVramMb} MiB → KTX2 전환 시 ${s.estimatedKtx2TargetVramMb} MiB (절감 ${s.estimatedVramSavingsMb} MiB)`,
    `- 병목 집계: EXT_meshopt_compression 미적용 ${s.missingMeshoptCount}건 · 비압축 PNG/JPEG ${s.uncompressedPngJpegAssets}건 · VRAM 초과 ${s.vramOverBudgetAssets}건 · 과다 드로우콜 ${s.highDrawCallAssets}건 · UV 누락 ${s.missingUvAssets}건 · 금지 Draco ${s.dracoAssets}건`,
    `- 중복·퇴역 팩: 팩 이슈 ${s.duplicatePackFindings}건 · 동일 바이트 중복 그룹 ${s.exactByteDuplicateGroups}건`,
    "",
    "우선순위 P0 0크레딧 복구 계획 (Blender 5.3 + glbforge):",
  ];
  for (const step of report.remediationPlan.steps) {
    lines.push(`  [${step.priority}] ${step.titleKo} — 대상 ${step.affectedCount}건 (비용 ${step.paidCredits}cr)`);
    lines.push(`      도구: ${step.tool}`);
    lines.push(`      명령: ${step.commandTemplate}`);
  }
  if (report.topDrawCallAndUvOffenders.length > 0) {
    lines.push("", `상위 UV 누락·과다 드로우콜 에셋 (상위 ${Math.min(topLimit, report.topDrawCallAndUvOffenders.length)}건):`);
    for (const item of report.topDrawCallAndUvOffenders.slice(0, topLimit)) {
      lines.push(`  • ${item.relPath} (${item.bytesMb} MiB · drawCalls=${item.drawCalls} · missingUV=${item.missingUvPrimitives} · meshopt=${item.hasMeshopt})`);
    }
  }
  return lines.join("\n");
}

export function runCli(argv = process.argv.slice(2), { log = console.log, error = console.error } = {}) {
  try {
    const opts = parseCliArgs(argv);
    if (opts.help) {
      log(
        "사용법:\n  node scripts/3d-factory/audit-legacy-3d-optimization-plan.mjs [--dry-run] [--json] [--fail-on-budget] [--root <dir>] [--scan <dirs>] [--top <n>]",
      );
      return 0;
    }
    const report = auditLegacy3dAssets({
      root: opts.root,
      scanDirs: opts.scanDirs,
      dryRun: opts.dryRun,
    });
    if (opts.json) {
      const compactReport = { ...report };
      delete compactReport.assets;
      log(JSON.stringify(compactReport, null, 2));
    } else {
      log(formatTextReport(report, opts.top));
    }
    if (opts.failOnBudget && !report.budgetPassed) return 1;
    return 0;
  } catch (err) {
    error(`[3d-legacy-audit] ${err instanceof Error ? err.message : String(err)}`);
    return err instanceof UsageError ? 2 : 1;
  }
}

function isMainEntrypoint() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
  } catch {
    return false;
  }
}

if (isMainEntrypoint()) {
  process.exitCode = runCli();
}
