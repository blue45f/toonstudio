#!/usr/bin/env node
/**
 * ToonStudio 오프라인 MCP 3D 에셋 공장 배치 계획·GLB/Rights BOM 검증·R2 매니페스트 빌더.
 * Meshy MCP + Tripo MCP(P2/H3.1/v3.1/tripo3d) + Blender 5.3 + glbforge(desktop-hero@1/mobile-hero@1).
 * 모든 실행은 100% 오프라인 결정론 모드이며 외부 API를 호출하거나 크레딧을 차감하지 않는다.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyAssetReleaseEvidence } from "./asset-release-evidence.mjs";
import { inspectGlbGeometry } from "./glb-geometry-validation.mjs";

export const DEFAULT_BUDGET_CREDITS = 3145;
export const MANIFEST_SCHEMA = "toonstudio.mcp-3d-r2-catalog-manifest/1";

const [GLB_MAGIC_UINT32, GLB_BINARY_VERSION, CHUNK_TYPE_JSON, CHUNK_TYPE_BIN] = [0x46546c67, 2, 0x4e4f534a, 0x004e4942];
const SHA256_HEX_RE = /^(?:sha256:)?([0-9a-f]{64})$/iu;
const ASSET_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/u;
const R2_PREFIX_RE = /^[a-z0-9][a-z0-9/_-]{0,127}$/u;

export const MESHY_CREDIT_RATES = Object.freeze({
  smartTopologyMeshOnly: 5, smartTopologyTextured: 15, multiImageMeshOnly: 20, multiImageTextured: 30,
  retextureStandard: 10, retextureUltra8k: 15, rig: 5, uvUnwrap: 5,
  creativeLabGeneral: 36, creativeLabKeycap: 62, printabilityAnalyze: 0, printabilityRepair: 10, multicolorThreeMf: 10,
});

export const CREATIVE_LAB_PRODUCTS = Object.freeze(["figure", "lamp", "keychain", "fridge-magnet", "vinyl-figure", "brick-figure", "keycap"]);
const CREATIVE_LAB_PRODUCT_SET = new Set(CREATIVE_LAB_PRODUCTS);

export const TRIPO_COMPANION_PROFILES = Object.freeze({
  P2: Object.freeze({ model: "tripo-p2", role: "쿼드 프리뷰·건축/소품 토폴로지 보조" }),
  "H3.1": Object.freeze({ model: "tripo-h3.1", role: "고디테일 히어로 메시 합성 보조" }),
  "v3.1": Object.freeze({ model: "tripo-v3.1", role: "표준 프로덕션 3D 생성 폴백" }),
  tripo3d: Object.freeze({ addon: "tripo3d", blenderVersion: "5.3", role: "Blender 5.3 직접 임포트·스테이징 브리지" }),
});

/** Tripo Studio 0크레딧 전처리·보수 단계 카탈로그 (오프라인 배치 계획에 비용 0cr로 결합). */
export const TRIPO_ZERO_CREDIT_PREPROCESS_STAGES = Object.freeze({
  tripo_generate_multiview_images: Object.freeze({
    tool: "tripo_generate_multiview_images",
    credits: 0,
    roleKo: "정면 1장 캐릭터·굿즈 시안을 4방향 정합 멀티뷰 시트로 0크레딧 확장",
  }),
  tripo_split_image: Object.freeze({
    tool: "tripo_split_image",
    credits: 0,
    roleKo: "복합 웹툰 배경·소품 시트 이미지를 개별 오브젝트 컷으로 0크레딧 분리",
  }),
  tripo_complete_model: Object.freeze({
    tool: "tripo_complete_model",
    credits: 0,
    roleKo: "분할된 파츠 내부 빈 면·개방 경계를 0크레딧으로 수밀 보수",
  }),
});

export const BLENDER_POSTPROCESS_STANDARD = Object.freeze({
  blenderVersion: "5.3", groundingZ0: true, metricScaleMeters: 1.0, delightAlbedo: true, partPivotHierarchy: true,
  manifoldGate: Object.freeze({ nonManifoldEdges: 0, looseVertices: 0, zeroAreaFaces: 0 }),
});

const SHARED_CODEC_POLICY = Object.freeze({
  meshCompression: "EXT_meshopt_compression", textureCodecs: Object.freeze(["image/webp", "image/ktx2"]),
  multiLod: Object.freeze(["lod0-hero", "lod1-mid", "lod2-far"]), forbiddenExtensions: Object.freeze(["KHR_draco_mesh_compression"]),
});

const MIB = 1024 * 1024;

export const GLBFORGE_BUDGET_PROFILES = Object.freeze({
  "desktop-hero@1": Object.freeze({
    profile: "desktop-hero@1", maxTriangles: 500_000, maxDrawCalls: 8, maxMaterials: 4,
    maxTextureSize: 4096, maxTextureBytes: 12_582_912, maxFileBytes: 20_971_520,
    maxGpuVramBytes: 20 * MIB, ...SHARED_CODEC_POLICY,
  }),
  "mobile-hero@1": Object.freeze({
    profile: "mobile-hero@1", maxTriangles: 150_000, maxDrawCalls: 4, maxMaterials: 2,
    maxTextureSize: 2048, maxTextureBytes: 4_194_304, maxFileBytes: 6_291_456,
    maxGpuVramBytes: 6 * MIB, ...SHARED_CODEC_POLICY,
  }),
  "vrm-hero@1": Object.freeze({
    profile: "vrm-hero@1", maxTriangles: 120_000, maxDrawCalls: 12, maxMaterials: 10,
    maxTextureSize: 2048, maxTextureBytes: 8_388_608, maxFileBytes: 16_777_216,
    maxGpuVramBytes: 16 * MIB, ...SHARED_CODEC_POLICY,
  }),
});

const packDef = (id, titleKo, assetCount, meshyTools, tripoCompanions, tripoPreprocessStages, blenderSteps, jobs) => Object.freeze({
  id, titleKo, assetCount, meshyTools: Object.freeze(meshyTools), tripoCompanions: Object.freeze(tripoCompanions),
  tripoPreprocessStages: Object.freeze(tripoPreprocessStages.map((tool) => TRIPO_ZERO_CREDIT_PREPROCESS_STAGES[tool])),
  blenderSteps: Object.freeze(blenderSteps),
  glbforgeProfiles: Object.freeze(id === "rigged-characters" ? ["vrm-hero@1", "desktop-hero@1", "mobile-hero@1"] : ["desktop-hero@1", "mobile-hero@1"]),
  jobs: Object.freeze(jobs.map((j) => Object.freeze(j))),
});

export const MASTER_BATCH_PACKS = Object.freeze([
  packDef("korean-webtoon-bg-props", "한국 웹툰 배경·소품 120종", 120, ["meshy_image_to_3d"], ["P2", "v3.1", "tripo3d"],
    ["tripo_split_image", "tripo_complete_model"],
    ["ground-z0", "metric-scale-1m", "delight-albedo", "part-pivot"], [
      { label: "스마트 토폴로지 텍스처 배경·소품 (meshy-t2)", kind: "smart-topology", textured: true, quantity: 110 },
      { label: "스마트 토폴로지 무텍스처 구조 소품 (meshy-t2)", kind: "smart-topology", textured: false, quantity: 10 },
    ]),
  packDef("rigged-characters", "리깅 캐릭터 10종", 10, ["meshy_multi_image_to_3d", "meshy_rig"], ["H3.1", "v3.1", "tripo3d"],
    ["tripo_generate_multiview_images"],
    ["ground-z0", "metric-scale-1m", "delight-albedo", "rig-pivot-check"], [
      { label: "멀티뷰 T-Pose 캐릭터 텍스처 생성 (meshy-7)", kind: "multi-image", textured: true, quantity: 10 },
      { label: "자동 스켈레탈 리깅 (걷기·달리기 무료 포함)", kind: "rig", quantity: 10 },
    ]),
  packDef("season-style-skins", "계절/화풍 스킨 24종", 24, ["meshy_retexture"], ["v3.1", "tripo3d"],
    ["tripo_complete_model"], ["delight-albedo", "pbr-texture-pack"], [
      { label: "계절 변주 리텍스처 2K/4K", kind: "retexture", resolution: "4k", quantity: 17 },
      { label: "플래그십 화풍 리텍스처 8K", kind: "retexture", resolution: "8k", quantity: 7 },
    ]),
  packDef("uv-white-models", "UV 화이트모델 40종", 40, ["meshy_image_to_3d", "meshy_uv_unwrap"], ["P2", "tripo3d"],
    ["tripo_split_image", "tripo_complete_model"],
    ["ground-z0", "metric-scale-1m", "uv-seam-check", "part-pivot"], [
      { label: "스마트 토폴로지 무텍스처 화이트모델 베이스", kind: "smart-topology", textured: false, quantity: 40 },
      { label: "비겹침 UV 언랩 (≤40k faces)", kind: "uv-unwrap", quantity: 40 },
    ]),
  packDef("merch-prototypes", "3D 굿즈 시제품 8종", 8, ["meshy_creative_lab", "meshy_analyze_printability", "meshy_process_multicolor"], ["H3.1", "tripo3d"],
    ["tripo_generate_multiview_images", "tripo_complete_model"],
    ["ground-z0", "metric-scale-1m", "watertight-manifold-check"], [
      { label: "크리에이티브 랩 일반 6종 (피규어·램프·키체인·자석·바이닐·브릭)", kind: "creative-lab", product: "figure", quantity: 6 },
      { label: "크리에이티브 랩 기계식 키캡 (cherry-mx-1x1-r1)", kind: "creative-lab", product: "keycap", quantity: 2 },
      { label: "FDM 출력성·매니폴드 자동 진단 (무료)", kind: "printability", quantity: 8 },
      { label: "멀티컬러 3MF 슬라이서 색분할", kind: "multicolor-3mf", quantity: 8 },
    ]),
]);

const FORBIDDEN_SECRET_KEYS = new Set([
  "apikey", "api_key", "meshyapikey", "tripoapikey", "accesstoken", "access_token",
  "secretkey", "secret_key", "authorization", "downloadurl", "download_url",
  "signedurl", "signed_url", "presignedurl", "presigned_url", "model_urls", "texture_urls",
]);

const SENSITIVE_VALUE_RULES = Object.freeze([
  { id: "meshy-api-key", pattern: /\bmsy_[A-Za-z0-9_-]{12,}\b/u },
  { id: "tripo-api-key", pattern: /\btsk_[A-Za-z0-9_-]{12,}\b/u },
  { id: "cloudflare-token", pattern: /\bcfat_[A-Za-z0-9_-]{20,}\b/u },
  { id: "provider-secret-key", pattern: /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}\b/u },
  { id: "aws-access-key-id", pattern: /\bAKIA[0-9A-Z]{16}\b/u },
  { id: "bearer-credential", pattern: /\bBearer\s+[A-Za-z0-9._-]{16,}\b/iu },
  { id: "jwt-token", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/u },
  { id: "presigned-url-query", pattern: /https?:\/\/[^\s"'`]+[?&](?:X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token|Signature|Expires|api_key|access_token|token|sig)=/iu },
  { id: "provider-download-host", pattern: /https?:\/\/(?:assets\.meshy\.ai|api\.meshy\.ai|api\.tripo3d\.ai|tripo-data[^/\s"'`]*|[a-z0-9.-]+\.r2\.cloudflarestorage\.com)\//iu },
]);

export class UsageError extends Error {}
export class BudgetError extends Error {}
export class VerificationError extends Error {}

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const sha256Prefixed = (buf) => `sha256:${crypto.createHash("sha256").update(buf).digest("hex")}`;
const arrLen = (v) => (Array.isArray(v) ? v.length : 0);

export function parseBudgetCredits(raw) {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || !Number.isSafeInteger(raw) || raw < 0) throw new BudgetError("예산 크레딧(--budget-credits)은 0 이상의 유한한 정수여야 합니다.");
    return raw;
  }
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!/^\d+$/u.test(trimmed)) throw new BudgetError(`유효하지 않은 예산 크레딧 입력입니다: ${trimmed || "(빈 값)"}`);
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new BudgetError("예산 크레딧이 안전한 정수 범위를 벗어났습니다.");
  return parsed;
}

export function calculateJobUnitCredits(job) {
  if (!isPlainObject(job) || typeof job.kind !== "string") throw new BudgetError("작업 단가 정의가 올바른 객체가 아닙니다.");
  const fixed = { rig: MESHY_CREDIT_RATES.rig, "uv-unwrap": MESHY_CREDIT_RATES.uvUnwrap, printability: MESHY_CREDIT_RATES.printabilityAnalyze, "printability-repair": MESHY_CREDIT_RATES.printabilityRepair, "multicolor-3mf": MESHY_CREDIT_RATES.multicolorThreeMf };
  if (Object.hasOwn(fixed, job.kind)) return fixed[job.kind];
  if (job.kind === "smart-topology") return job.textured === false ? MESHY_CREDIT_RATES.smartTopologyMeshOnly : MESHY_CREDIT_RATES.smartTopologyTextured;
  if (job.kind === "multi-image") return job.textured === false ? MESHY_CREDIT_RATES.multiImageMeshOnly : MESHY_CREDIT_RATES.multiImageTextured;
  if (job.kind === "retexture") {
    const res = String(job.resolution ?? "2k").toLowerCase();
    if (res === "8k") return MESHY_CREDIT_RATES.retextureUltra8k;
    if (res === "2k" || res === "4k") return MESHY_CREDIT_RATES.retextureStandard;
    throw new BudgetError(`지원하지 않는 리텍스처 해상도입니다: ${String(job.resolution)}`);
  }
  if (job.kind === "creative-lab") {
    const product = String(job.product ?? "");
    if (!CREATIVE_LAB_PRODUCT_SET.has(product)) throw new BudgetError(`지원하지 않는 크리에이티브 랩 품목입니다: ${product}`);
    return product === "keycap" ? MESHY_CREDIT_RATES.creativeLabKeycap : MESHY_CREDIT_RATES.creativeLabGeneral;
  }
  throw new BudgetError(`알 수 없는 MCP 작업 유형입니다: ${job.kind}`);
}

export function calculateJobCredits(job) {
  const unitCredits = calculateJobUnitCredits(job);
  const quantity = job.quantity ?? 1;
  if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new BudgetError(`작업 수량은 1 이상의 정수여야 합니다(현재: ${String(quantity)}).`);
  }
  return { unitCredits, quantity, subtotalCredits: unitCredits * quantity };
}

export function buildMasterBatchPlan({ budgetCredits = DEFAULT_BUDGET_CREDITS, dryRun = true, packs = MASTER_BATCH_PACKS } = {}) {
  const cap = parseBudgetCredits(budgetCredits);
  let totalAssets = 0;
  let totalCredits = 0;
  const packSummaries = packs.map((pack) => {
    const jobs = pack.jobs.map((job) => ({
      label: job.label, kind: job.kind, ...(job.product ? { product: job.product } : {}),
      ...(job.resolution ? { resolution: job.resolution } : {}), ...(typeof job.textured === "boolean" ? { textured: job.textured } : {}),
      ...calculateJobCredits(job),
    }));
    const subtotalCredits = jobs.reduce((sum, item) => sum + item.subtotalCredits, 0);
    totalAssets += pack.assetCount;
    totalCredits += subtotalCredits;
    return {
      id: pack.id, titleKo: pack.titleKo, assetCount: pack.assetCount, subtotalCredits,
      meshyTools: [...pack.meshyTools], tripoCompanions: [...pack.tripoCompanions],
      tripoPreprocessStages: [...(pack.tripoPreprocessStages ?? [])],
      blenderSteps: [...pack.blenderSteps], glbforgeProfiles: [...pack.glbforgeProfiles], jobs,
    };
  });
  const withinBudget = totalCredits <= cap;
  return {
    ok: withinBudget, mode: "plan", offlineDryRun: Boolean(dryRun), externalApiCalls: 0,
    budgetCredits: cap, totalAssets, totalCredits, remainingCredits: cap - totalCredits,
    utilizationPct: cap > 0 ? Number(((totalCredits / cap) * 100).toFixed(2)) : totalCredits === 0 ? 0 : 100,
    blocked: !withinBudget,
    blockReason: withinBudget ? null : `예산 초과: 계획 ${totalCredits}cr > 한도 ${cap}cr (초과 ${totalCredits - cap}cr)`,
    pipeline: {
      meshyRates: MESHY_CREDIT_RATES,
      tripoCompanions: TRIPO_COMPANION_PROFILES,
      tripoZeroCreditPreprocess: TRIPO_ZERO_CREDIT_PREPROCESS_STAGES,
      blenderPostprocess: BLENDER_POSTPROCESS_STANDARD,
      glbforgeProfiles: Object.keys(GLBFORGE_BUDGET_PROFILES),
    },
    packs: packSummaries,
  };
}

export function detectSensitiveLeaksInText(text, sourceLabel = "payload") {
  return SENSITIVE_VALUE_RULES.filter((r) => r.pattern.test(text)).map((r) => `${sourceLabel}: 민감정보/서명 URL 패턴 차단 [${r.id}]`);
}

export function detectSensitiveLeaksInObject(value, pathLabel = "root", findings = []) {
  if (typeof value === "string") { findings.push(...detectSensitiveLeaksInText(value, pathLabel)); return findings; }
  if (Array.isArray(value)) { value.forEach((item, i) => detectSensitiveLeaksInObject(item, `${pathLabel}[${i}]`, findings)); return findings; }
  if (isPlainObject(value)) {
    for (const [key, nested] of Object.entries(value)) {
      if (FORBIDDEN_SECRET_KEYS.has(key.toLowerCase())) findings.push(`${pathLabel}.${key}: 금지된 원문 키/서명 URL 필드 차단`);
      else detectSensitiveLeaksInObject(nested, `${pathLabel}.${key}`, findings);
    }
  }
  return findings;
}

function readImageDimensions(buf) {
  if (!buf || buf.length < 16) return null;
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: "image/png" };
  if (buf.length >= 28 && buf[0] === 0xab && buf.subarray(1, 7).toString("ascii") === "KTX 20") return { width: buf.readUInt32LE(20), height: buf.readUInt32LE(24), format: "image/ktx2" };
  if (buf.length >= 30 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    const tag = buf.subarray(12, 16).toString("ascii");
    if (tag === "VP8X") return { width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)), height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)), format: "image/webp" };
    if (tag === "VP8L" && buf[20] === 0x2f) { const bits = buf.readUInt32LE(21); return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, format: "image/webp" }; }
    if (tag === "VP8 ") {
      const sig = buf.indexOf(Buffer.from([0x9d, 0x01, 0x2a]), 20);
      if (sig >= 20 && sig + 7 <= buf.length) return { width: buf.readUInt16LE(sig + 3) & 0x3fff, height: buf.readUInt16LE(sig + 5) & 0x3fff, format: "image/webp" };
    }
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    for (let off = 2; off + 8 < buf.length && buf[off] === 0xff;) {
      const [marker, segLen] = [buf[off + 1], buf.readUInt16BE(off + 2)];
      if (segLen < 2 || off + 2 + segLen > buf.length) break;
      if (marker === 0xc0 || marker === 0xc2) return { width: buf.readUInt16BE(off + 7), height: buf.readUInt16BE(off + 5), format: "image/jpeg" };
      off += 2 + segLen;
    }
  }
  return null;
}

export function parseGlbBuffer(buf, label = "model.glb") {
  if (!Buffer.isBuffer(buf) || buf.length < 20) throw new VerificationError(`${label}: GLB 최소 헤더 크기(20B) 미만입니다.`);
  const [magic, version, declaredLength] = [buf.readUInt32LE(0), buf.readUInt32LE(4), buf.readUInt32LE(8)];
  if (magic !== GLB_MAGIC_UINT32) throw new VerificationError(`${label}: GLB 매직 바이트("glTF")가 일치하지 않습니다.`);
  if (version !== GLB_BINARY_VERSION) throw new VerificationError(`${label}: GLB 버전이 2가 아닙니다(현재 ${version}).`);
  if (declaredLength !== buf.length) throw new VerificationError(`${label}: GLB 선언 크기(${declaredLength}B)와 실제 크기(${buf.length}B)가 다릅니다.`);
  let [offset, document, binary, hasBinary] = [12, null, Buffer.alloc(0), false];
  while (offset < buf.length) {
    if (offset + 8 > buf.length) throw new VerificationError(`${label}: 잘린 GLB 청크 헤더입니다.`);
    const [chunkLength, chunkType] = [buf.readUInt32LE(offset), buf.readUInt32LE(offset + 4)];
    const payloadEnd = offset + 8 + chunkLength;
    if (chunkLength % 4 !== 0 || payloadEnd > buf.length) throw new VerificationError(`${label}: GLB 청크 길이 정렬 또는 경계 오류입니다.`);
    const payload = buf.subarray(offset + 8, payloadEnd);
    if (chunkType === CHUNK_TYPE_JSON) {
      if (offset !== 12 || document !== null) throw new VerificationError(`${label}: GLB JSON 청크 위치/중복 오류입니다.`);
      let trimEnd = payload.length;
      while (trimEnd > 0 && (payload[trimEnd - 1] === 0x20 || payload[trimEnd - 1] === 0x00)) trimEnd -= 1;
      try { document = JSON.parse(payload.subarray(0, trimEnd).toString("utf8")); } catch (err) { throw new VerificationError(`${label}: GLB JSON 청크 파싱 실패: ${err.message}`); }
      if (!isPlainObject(document)) throw new VerificationError(`${label}: GLB JSON 루트가 객체가 아닙니다.`);
    } else if (chunkType === CHUNK_TYPE_BIN) {
      if (!document || hasBinary) throw new VerificationError(`${label}: GLB BIN 청크 위치/중복 오류입니다.`);
      binary = payload; hasBinary = true;
    }
    offset = payloadEnd;
  }
  if (!document) throw new VerificationError(`${label}: GLB JSON 청크가 누락되었습니다.`);
  return { document, binary, declaredLength };
}

export function estimateTextureGpuVramBytes(width, height, format) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 0;
  // KTX2(BasisU)는 GPU 블록 압축(평균 ~1B/texel + mipmap 1.33x), 비압축 PNG/JPEG/WebP는 RGBA8(4B/texel + mipmap 1.33x)로 디코딩된다.
  const bytesPerTexel = format === "image/ktx2" ? 1 : 4;
  return Math.ceil(width * height * bytesPerTexel * 1.33);
}

export function extractGlbMetrics(buf, label = "model.glb") {
  const { document, binary } = parseGlbBuffer(buf, label);
  const bufferViews = Array.isArray(document.bufferViews) ? document.bufferViews : [];
  const geometry = inspectGlbGeometry(document, binary);
  let [maxTextureSize, textureBytes] = [0, 0];
  let [estimatedGpuVramBytes, ktx2TextureCount, uncompressedTextureCount] = [0, 0, 0];
  const textureErrors = [];
  const imageFormats = new Set();
  for (const image of Array.isArray(document.images) ? document.images : []) {
    if (typeof image.mimeType === "string") imageFormats.add(image.mimeType);
    const view = Number.isInteger(image.bufferView) ? bufferViews[image.bufferView] : null;
    if (!view) { textureErrors.push("내장 이미지 bufferView가 없습니다."); continue; }
    const [start, len] = [Number(view.byteOffset ?? 0), Number(view.byteLength ?? 0)];
    if (view.buffer === 0 && Number.isSafeInteger(start) && Number.isSafeInteger(len) && start >= 0 && len > 0 && start + len <= binary.length) {
      textureBytes += len;
      const dim = readImageDimensions(binary.subarray(start, start + len));
      const fmt = dim?.format ?? (typeof image.mimeType === "string" ? image.mimeType : "unknown");
      if (fmt === "image/ktx2") ktx2TextureCount += 1;
      else uncompressedTextureCount += 1;
      if (dim && dim.width > 0 && dim.height > 0) {
        maxTextureSize = Math.max(maxTextureSize, dim.width, dim.height);
        imageFormats.add(dim.format);
        estimatedGpuVramBytes += estimateTextureGpuVramBytes(dim.width, dim.height, dim.format);
      } else textureErrors.push("이미지 크기를 실제 헤더에서 읽을 수 없습니다.");
    } else textureErrors.push("이미지 bufferView가 실제 BIN 범위를 벗어납니다.");
  }
  const externalResources =
    (Array.isArray(document.buffers) ? document.buffers.filter((b) => typeof b?.uri === "string").length : 0) +
    (Array.isArray(document.images) ? document.images.filter((i) => typeof i?.uri === "string").length : 0);
  const extensionsUsed = Array.isArray(document.extensionsUsed) ? [...document.extensionsUsed] : [];
  const extensionsRequired = Array.isArray(document.extensionsRequired) ? [...document.extensionsRequired] : [];
  const imageCount = arrLen(document.images);
  return {
    document,
    metrics: {
      bytes: buf.length, nodes: arrLen(document.nodes), meshes: arrLen(document.meshes), ...geometry,
      materials: arrLen(document.materials), textures: arrLen(document.textures), images: imageCount,
      maxTextureSize, textureBytes, estimatedGpuVramBytes, ktx2TextureCount, uncompressedTextureCount,
      textureValidation: { status: textureErrors.length === 0 ? "passed" : "quarantined", method: "embedded-image-header", errors: textureErrors },
      animations: arrLen(document.animations), skins: arrLen(document.skins),
      extensionsUsed, extensionsRequired, externalResources,
      meshoptCompressed: bufferViews.some((view) => Boolean(view.extensions?.EXT_meshopt_compression || view.extensions?.KHR_meshopt_compression)),
      ktx2Compressed: imageCount > 0 && uncompressedTextureCount === 0 && (extensionsUsed.includes("KHR_texture_basisu") || ktx2TextureCount > 0),
      hasWebpOrKtx2: extensionsUsed.includes("EXT_texture_webp") || extensionsUsed.includes("KHR_texture_basisu") || imageFormats.has("image/webp") || imageFormats.has("image/ktx2"),
    },
  };
}

export function evaluateGlbforgeProfiles(metrics) {
  const results = {};
  for (const [profileId, lim] of Object.entries(GLBFORGE_BUDGET_PROFILES)) {
    const gpuVram = metrics.estimatedGpuVramBytes;
    const numericFields = ["bytes", "triangles", "drawCalls", "materials", "maxTextureSize", "textureBytes", "estimatedGpuVramBytes", "externalResources"];
    const checks = [
      [numericFields.some((key) => !Number.isFinite(metrics[key]) || metrics[key] < 0), "누락·음수·비유한 메트릭은 통과할 수 없습니다."],
      [!(metrics.triangles > 0 && metrics.drawCalls > 0 && metrics.bytes > 0), "실제 삼각형·드로우콜·파일이 비어 있습니다."],
      [metrics.geometryValidation?.status !== "passed", `실제 geometry 검증 미충족: ${(metrics.geometryValidation?.errors ?? []).join(", ")}`],
      [metrics.textureValidation?.status !== "passed", `텍스처 크기 검증 미충족: ${(metrics.textureValidation?.errors ?? []).join(", ")}`],
      [metrics.groundedY0 !== true, "월드 좌표 Y=0 접지 검증 미충족입니다."],
      [metrics.triangles > lim.maxTriangles, `삼각형 초과(${metrics.triangles} > ${lim.maxTriangles})`],
      [metrics.drawCalls > lim.maxDrawCalls, `드로우콜 초과(${metrics.drawCalls} > ${lim.maxDrawCalls})`],
      [metrics.materials > lim.maxMaterials, `머티리얼 초과(${metrics.materials} > ${lim.maxMaterials})`],
      [metrics.maxTextureSize > lim.maxTextureSize, `텍스처 해상도 초과(${metrics.maxTextureSize}px > ${lim.maxTextureSize}px)`],
      [metrics.textureBytes > lim.maxTextureBytes, `텍스처 용량 초과(${metrics.textureBytes}B > ${lim.maxTextureBytes}B)`],
      [gpuVram > lim.maxGpuVramBytes, `GPU VRAM 초과(${(gpuVram / MIB).toFixed(2)}MiB > ${(lim.maxGpuVramBytes / MIB).toFixed(0)}MiB)`],
      [metrics.bytes > lim.maxFileBytes, `파일 용량 초과(${metrics.bytes}B > ${lim.maxFileBytes}B)`],
      [metrics.externalResources > 0, `외부 리소스 URI 금지(${metrics.externalResources}건)`],
      ...lim.forbiddenExtensions.map((ext) => [(metrics.extensionsUsed ?? []).includes(ext) || (metrics.extensionsRequired ?? []).includes(ext), `금지 확장 사용(${ext})`]),
    ];
    const violations = checks.filter(([bad]) => bad).map(([, msg]) => msg);
    results[profileId] = { pass: violations.length === 0, violations, method: "offline-budget-evaluation", cliExecuted: false };
  }
  return results;
}

function lstatOrNull(targetPath) {
  try { return fs.lstatSync(targetPath); } catch (err) { if (err?.code === "ENOENT") return null; throw err; }
}

function assertSafeRelativePath(baseDir, realRoot, rawRelPath, fieldLabel) {
  if (typeof rawRelPath !== "string" || !rawRelPath.trim()) throw new VerificationError(`${fieldLabel}: 비어 있는 경로입니다.`);
  if (rawRelPath.includes("\0") || rawRelPath.includes("\\") || path.isAbsolute(rawRelPath)) throw new VerificationError(`${fieldLabel}: 절대 경로·역슬래시·NUL 바이트는 금지됩니다.`);
  const normalized = path.posix.normalize(rawRelPath);
  if (normalized === "." || normalized === ".." || normalized.startsWith("../") || normalized !== rawRelPath) throw new VerificationError(`${fieldLabel}: 경로 탈출 또는 비정규 경로가 차단되었습니다.`);
  let cursor = baseDir;
  for (const segment of normalized.split("/")) {
    cursor = path.join(cursor, segment);
    const stat = lstatOrNull(cursor);
    if (!stat) throw new VerificationError(`${fieldLabel}: 대상 파일이 존재하지 않습니다(${normalized}).`);
    if (stat.isSymbolicLink()) throw new VerificationError(`${fieldLabel}: 심볼릭 링크 경로는 차단됩니다(${normalized}).`);
  }
  const realTarget = fs.realpathSync(cursor);
  if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${path.sep}`)) throw new VerificationError(`${fieldLabel}: 팩 루트 밖 경로 탈출이 차단되었습니다(${normalized}).`);
  if (!fs.statSync(realTarget).isFile()) throw new VerificationError(`${fieldLabel}: 일반 파일이 아닙니다(${normalized}).`);
  return { normalized, absPath: realTarget };
}

function scanPackForSymlinks(dirPath, realRoot, relPrefix, violations) {
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const abs = path.join(dirPath, entry.name);
    if (entry.isSymbolicLink()) { violations.push(`심볼릭 링크 차단: ${rel}`); continue; }
    const realEntry = fs.realpathSync(abs);
    if (realEntry !== realRoot && !realEntry.startsWith(`${realRoot}${path.sep}`)) { violations.push(`루트 밖 경로 차단: ${rel}`); continue; }
    if (entry.isDirectory()) scanPackForSymlinks(abs, realRoot, rel, violations);
  }
}

function assertSafeOutputPath(outManifest) {
  if (typeof outManifest !== "string" || !outManifest.trim() || outManifest.includes("\0")) throw new VerificationError("출력 매니페스트 경로가 올바르지 않습니다.");
  const absOut = path.resolve(outManifest);
  const existing = lstatOrNull(absOut);
  if (existing?.isSymbolicLink()) throw new VerificationError("출력 매니페스트 경로가 심볼릭 링크입니다.");
  if (existing?.isDirectory()) throw new VerificationError("출력 매니페스트 경로가 디렉터리입니다.");
  for (let cur = path.dirname(absOut); cur && cur !== path.dirname(cur); cur = path.dirname(cur)) {
    const st = lstatOrNull(cur);
    if (!st) continue;
    if (st.isSymbolicLink() && cur !== "/tmp" && cur !== "/var") throw new VerificationError("출력 매니페스트 상위 디렉터리에 심볼릭 링크가 포함되어 있습니다.");
    break;
  }
  return absOut;
}

function resolveInputArtworkSha256(asset, assetId, resolvedPack, realRoot, violations) {
  let computed = null;
  if (typeof asset.inputArtworkFile === "string" && asset.inputArtworkFile.trim()) {
    try { computed = sha256Prefixed(fs.readFileSync(assertSafeRelativePath(resolvedPack, realRoot, asset.inputArtworkFile, `${assetId}.inputArtworkFile`).absPath)); }
    catch (err) { violations.push(err.message); }
  }
  if (typeof asset.inputArtworkSha256 === "string" && asset.inputArtworkSha256.trim()) {
    const m = SHA256_HEX_RE.exec(asset.inputArtworkSha256.trim());
    if (!m) { violations.push(`${assetId}: inputArtworkSha256 형식이 올바르지 않습니다.`); return computed; }
    const declared = `sha256:${m[1].toLowerCase()}`;
    if (computed && computed !== declared) violations.push(`${assetId}: inputArtworkFile 실측 SHA-256과 선언값이 불일치합니다.`);
    return declared;
  }
  if (!computed) violations.push(`${assetId}: inputArtworkSha256 또는 inputArtworkFile이 필수입니다.`);
  return computed;
}

function verifyAssetEntry(asset, idx, { resolvedPack, realRoot, r2Prefix, seenIds, violations }) {
  if (!isPlainObject(asset)) { violations.push(`assets[${idx}]: 에셋 항목이 객체가 아닙니다.`); return null; }
  const assetId = typeof asset.assetId === "string" && ASSET_SLUG_RE.test(asset.assetId) ? asset.assetId : null;
  if (!assetId) { violations.push(`assets[${idx}]: 유효한 assetId 슬러그가 필요합니다.`); return null; }
  if (seenIds.has(assetId)) violations.push(`${assetId}: 중복 assetId입니다.`);
  seenIds.add(assetId);
  const targetProfile = asset.targetProfile ?? "desktop-hero@1";
  if (!Object.hasOwn(GLBFORGE_BUDGET_PROFILES, targetProfile)) { violations.push(`${assetId}: 알 수 없는 glbforge 프로파일(${String(targetProfile)})`); return null; }

  let glbPathInfo;
  let glbBuf;
  let parsed;
  try {
    glbPathInfo = assertSafeRelativePath(resolvedPack, realRoot, asset.glbFile, `${assetId}.glbFile`);
    glbBuf = fs.readFileSync(glbPathInfo.absPath);
    parsed = extractGlbMetrics(glbBuf, `${assetId}(${glbPathInfo.normalized})`);
  } catch (err) { violations.push(err.message); return null; }
  violations.push(...detectSensitiveLeaksInObject(parsed.document, `${assetId}.glbJson`));
  const glbSha256 = sha256Prefixed(glbBuf);
  const inputArtworkSha256 = resolveInputArtworkSha256(asset, assetId, resolvedPack, realRoot, violations);

  const lodRecords = [];
  for (const lod of Array.isArray(asset.lods) ? asset.lods : []) {
    if (!isPlainObject(lod)) { violations.push(`${assetId}.lod: LOD 항목이 객체가 아닙니다.`); continue; }
    try {
      const lodPath = assertSafeRelativePath(resolvedPack, realRoot, lod.glbFile, `${assetId}.lod`);
      const lodBuf = fs.readFileSync(lodPath.absPath);
      const lodParsed = extractGlbMetrics(lodBuf, `${assetId}.lod(${lodPath.normalized})`);
      violations.push(...detectSensitiveLeaksInObject(lodParsed.document, `${assetId}.lodJson`));
      const lodGate = evaluateGlbforgeProfiles(lodParsed.metrics)[targetProfile];
      if (!lodGate.pass) violations.push(`${assetId}.lod: ${lodGate.violations.join(", ")}`);
      lodRecords.push({ level: String(lod.level ?? "lod1-mid"), r2Key: `${r2Prefix}/${lodPath.normalized}`, byteSize: lodBuf.length, triangles: lodParsed.metrics.triangles, glbSha256: sha256Prefixed(lodBuf) });
    } catch (err) { violations.push(err.message); }
  }

  const glbforge = evaluateGlbforgeProfiles(parsed.metrics);
  if (!glbforge[targetProfile].pass) violations.push(`${assetId}: glbforge ${targetProfile} 예산 미달 — ${glbforge[targetProfile].violations.join(", ")}`);
  const creditCost = asset.creditCost ?? 0;
  if (typeof creditCost !== "number" || !Number.isFinite(creditCost) || creditCost < 0) violations.push(`${assetId}: creditCost는 0 이상의 유한한 숫자여야 합니다.`);
  const release = verifyAssetReleaseEvidence(asset, {
    assetId, glbSha256, inputArtworkSha256, outputHashes: [glbSha256, ...lodRecords.map((lod) => lod.glbSha256)],
    readFile: (file, maxBytes) => {
      const info = assertSafeRelativePath(resolvedPack, realRoot, file, `${assetId}.evidence`);
      if (fs.statSync(info.absPath).size > maxBytes) throw new VerificationError("증빙 파일 크기 한도를 초과했습니다.");
      return fs.readFileSync(info.absPath);
    },
    validateSourceGlb: (bytes) => {
      const source = parseGlbBuffer(bytes, "generationSource");
      if (source.document.asset?.version !== "2.0") throw new VerificationError("원본 glTF asset.version이 올바르지 않습니다.");
    },
    detectLeaks: detectSensitiveLeaksInObject,
  });
  violations.push(...release.violations);

  return {
    creditCost: Number.isFinite(creditCost) && creditCost >= 0 ? creditCost : 0,
    entry: {
      assetId, name: String(asset.name ?? assetId), category: String(asset.category ?? "general"),
      r2Key: `${r2Prefix}/${glbPathInfo.normalized}`, targetProfile, byteSize: glbBuf.length, glbSha256,
      metrics: parsed.metrics, glbforge, lods: lodRecords,
      releaseStatus: release.status, blenderPostprocess: release.blenderPostprocess,
      rightsBom: release.rightsBom, evidence: release.evidence,
    },
  };
}

export function verifyPackDirectory({ packDir, outManifest = null, budgetCredits = null, dryRun = true }) {
  if (typeof packDir !== "string" || !packDir.trim()) throw new UsageError("--verify-pack 에는 팩 디렉터리 경로가 필요합니다.");
  const budgetCap = budgetCredits !== null && budgetCredits !== undefined ? parseBudgetCredits(budgetCredits) : null;
  const resolvedPack = path.resolve(packDir);
  const rootStat = lstatOrNull(resolvedPack);
  if (!rootStat) throw new VerificationError(`팩 디렉터리가 존재하지 않습니다: ${resolvedPack}`);
  if (rootStat.isSymbolicLink()) throw new VerificationError("팩 루트 경로에 심볼릭 링크는 허용되지 않습니다.");
  if (!rootStat.isDirectory()) throw new VerificationError("팩 경로는 디렉터리여야 합니다.");
  const realRoot = fs.realpathSync(resolvedPack);
  const violations = [];
  scanPackForSymlinks(resolvedPack, realRoot, "", violations);
  let indexDoc;
  try {
    const rawIndexText = fs.readFileSync(assertSafeRelativePath(resolvedPack, realRoot, "pack-index.json", "pack-index.json").absPath, "utf8");
    violations.push(...detectSensitiveLeaksInText(rawIndexText, "pack-index.json"));
    indexDoc = JSON.parse(rawIndexText);
  } catch (err) {
    violations.push(err instanceof VerificationError ? err.message : `pack-index.json 읽기/파싱 실패: ${err.message}`);
    return { ok: false, mode: "verify-pack", offlineDryRun: Boolean(dryRun), externalApiCalls: 0, packDir: realRoot, verifiedAssets: 0, totalBytes: 0, totalCredits: 0, outManifest: null, violations, manifest: null };
  }
  violations.push(...detectSensitiveLeaksInObject(indexDoc, "pack-index"));
  if (!isPlainObject(indexDoc) || !Array.isArray(indexDoc.assets) || indexDoc.assets.length === 0) violations.push("pack-index.json: 비어 있지 않은 assets 배열이 필요합니다.");
  const packId = typeof indexDoc?.packId === "string" && ASSET_SLUG_RE.test(indexDoc.packId) ? indexDoc.packId : null;
  if (!packId) violations.push("pack-index.json: 유효한 packId 슬러그가 필요합니다.");
  const r2Prefix = typeof indexDoc?.r2Prefix === "string" ? indexDoc.r2Prefix.replace(/\/+$/u, "") : "";
  if (!R2_PREFIX_RE.test(r2Prefix) || r2Prefix.includes("..")) violations.push("pack-index.json: 안전한 상대 r2Prefix가 필요합니다.");
  const [verifiedEntries, seenIds, quarantinedAssets] = [[], new Set(), []];
  let [totalCredits, totalBytes] = [0, 0];
  for (const [idx, asset] of (Array.isArray(indexDoc?.assets) ? indexDoc.assets : []).entries()) {
    const before = violations.length;
    const verified = verifyAssetEntry(asset, idx, { resolvedPack, realRoot, r2Prefix, seenIds, violations });
    if (verified) { totalCredits += verified.creditCost; totalBytes += verified.entry.byteSize; }
    if (verified && violations.length === before) verifiedEntries.push(verified.entry);
    else quarantinedAssets.push({ assetId: typeof asset?.assetId === "string" && ASSET_SLUG_RE.test(asset.assetId) ? asset.assetId : null, status: "quarantined", violations: violations.slice(before) });
  }
  if (typeof indexDoc?.generatedAt !== "string" || !Number.isFinite(Date.parse(indexDoc.generatedAt))) violations.push("pack-index.json: 실제 generatedAt 시각이 필요합니다.");
  if (budgetCap !== null && totalCredits > budgetCap) violations.push(`팩 총 크레딧 초과(${totalCredits}cr > 한도 ${budgetCap}cr)`);
  const manifest = {
    schema: MANIFEST_SCHEMA, packId, packName: String(indexDoc?.packName ?? packId ?? ""), r2Prefix,
    generatedAt: indexDoc?.generatedAt ?? null,
    offlineDryRun: Boolean(dryRun), externalApiCalls: 0,
    totals: { assets: verifiedEntries.length, bytes: totalBytes, creditCost: totalCredits },
    pipeline: { requirements: { blenderPostprocess: BLENDER_POSTPROCESS_STANDARD }, glbforgeProfiles: Object.keys(GLBFORGE_BUDGET_PROFILES), toolsExecutedByVerifier: [] },
    assets: verifiedEntries,
  };
  const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
  violations.push(...detectSensitiveLeaksInText(serialized, "output-manifest"));
  const ok = violations.length === 0;
  let writtenManifestPath = null;
  if (ok && outManifest) {
    const absOut = assertSafeOutputPath(outManifest);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, serialized, "utf8");
    writtenManifestPath = absOut;
  }
  return { ok, mode: "verify-pack", offlineDryRun: Boolean(dryRun), externalApiCalls: 0, packDir: realRoot, verifiedAssets: verifiedEntries.length, quarantinedAssets, totalBytes, totalCredits, outManifest: writtenManifestPath, violations, manifest: ok ? manifest : null };
}

export function parseCliArgs(argv) {
  const opts = { plan: false, verifyPack: null, outManifest: null, budgetCredits: null, dryRun: false, json: false, help: false };
  const valueFlags = { "--budget-credits": "budgetCredits", "--verify-pack": "verifyPack", "--out-manifest": "outManifest" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--plan") opts.plan = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (Object.hasOwn(valueFlags, arg)) {
      const val = argv[++i];
      if (val === undefined || val.startsWith("--")) throw new UsageError(`${arg} 옵션에는 값이 필요합니다.`);
      opts[valueFlags[arg]] = val;
    } else {
      const eq = arg.indexOf("=");
      const key = eq > 0 ? arg.slice(0, eq) : "";
      if (Object.hasOwn(valueFlags, key)) opts[valueFlags[key]] = arg.slice(eq + 1);
      else throw new UsageError(`알 수 없는 옵션입니다: ${arg}`);
    }
  }
  if (!opts.help && !opts.plan && !opts.verifyPack) throw new UsageError("--plan 또는 --verify-pack <dir> 중 하나를 지정해야 합니다.");
  if (opts.plan && opts.verifyPack) throw new UsageError("--plan 과 --verify-pack 은 동시에 사용할 수 없습니다.");
  if (opts.outManifest && !opts.verifyPack) throw new UsageError("--out-manifest 는 --verify-pack <dir> 와 함께 사용해야 합니다.");
  return opts;
}

function formatPlanReport(plan) {
  const lines = [
    `[3d-factory] 오프라인 MCP 3D 에셋 공장 배치 계획 ${plan.ok ? "승인 가능(예산 내)" : "차단됨(예산 초과)"}`,
    `- 실행 모드: ${plan.offlineDryRun ? "dry-run (외부 API 호출 0건)" : "오프라인 계획 검증 (외부 API 호출 0건)"}`,
    `- 총 에셋: ${plan.totalAssets}종 · 총 크레딧: ${plan.totalCredits.toLocaleString("en-US")} / ${plan.budgetCredits.toLocaleString("en-US")}cr (잔여 ${plan.remainingCredits}cr · ${plan.utilizationPct}%)`,
    `- 후처리 표준: Blender ${BLENDER_POSTPROCESS_STANDARD.blenderVersion} (Z=0 접지 · 1m 스케일 · De-light · 파츠 피벗) + glbforge (desktop-hero@1 <=20MiB VRAM / mobile-hero@1 <=6MiB VRAM / vrm-hero@1 <=16MiB VRAM · Meshopt + KTX2/WebP)`,
    "",
  ];
  for (const pack of plan.packs) {
    const prepTools = (pack.tripoPreprocessStages ?? []).map((s) => `${s.tool}(0cr)`).join(", ");
    lines.push(`  • ${pack.titleKo} [${pack.id}] — ${pack.subtotalCredits.toLocaleString("en-US")}cr (${pack.assetCount}종) · Tripo 보조: ${pack.tripoCompanions.join("/")}${prepTools ? ` · 0cr 전처리: ${prepTools}` : ""}`);
    for (const job of pack.jobs) lines.push(`      - ${job.label}: ${job.unitCredits}cr × ${job.quantity} = ${job.subtotalCredits}cr`);
  }
  if (plan.blockReason) lines.push("", `✗ 하드 차단: ${plan.blockReason}`);
  return lines.join("\n");
}

function formatVerifyReport(res) {
  const lines = [`[3d-factory] 3D 에셋 팩 검증 ${res.ok ? "통과" : "실패"} (${res.verifiedAssets}종 · ${res.totalBytes ?? 0}B · 외부 API 호출 0건)`, `- 팩 경로: ${res.packDir}`];
  if (res.outManifest) lines.push(`- R2 매니페스트 출력: ${res.outManifest}`);
  if (res.violations.length > 0) lines.push("", `위반 ${res.violations.length}건:`, ...res.violations.map((item) => `  ✗ ${item}`));
  return lines.join("\n");
}

export function runCli(argv = process.argv.slice(2), { log = console.log, error = console.error } = {}) {
  try {
    const opts = parseCliArgs(argv);
    if (opts.help) {
      log("사용법:\n  node scripts/3d-factory/build-mcp-3d-catalog-pack.mjs --plan [--budget-credits 3145] [--dry-run] [--json]\n  node scripts/3d-factory/build-mcp-3d-catalog-pack.mjs --verify-pack <dir> [--out-manifest <path>] [--budget-credits <n>] [--dry-run] [--json]");
      return 0;
    }
    if (opts.plan) {
      const report = buildMasterBatchPlan({ budgetCredits: opts.budgetCredits === null ? DEFAULT_BUDGET_CREDITS : parseBudgetCredits(opts.budgetCredits), dryRun: opts.dryRun });
      log(opts.json ? JSON.stringify(report, null, 2) : formatPlanReport(report));
      return report.ok ? 0 : 1;
    }
    const result = verifyPackDirectory({ packDir: opts.verifyPack, outManifest: opts.outManifest, budgetCredits: opts.budgetCredits, dryRun: opts.dryRun });
    log(opts.json ? JSON.stringify(result, null, 2) : formatVerifyReport(result));
    return result.ok ? 0 : 1;
  } catch (err) {
    error(`[3d-factory] ${err instanceof Error ? err.message : String(err)}`);
    return err instanceof UsageError || err instanceof BudgetError ? 2 : 1;
  }
}

function isMainEntrypoint() {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1])); }
  catch { return false; }
}

if (isMainEntrypoint()) process.exitCode = runCli();
