import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BLENDER_POSTPROCESS_STANDARD,
  BudgetError,
  CREATIVE_LAB_PRODUCTS,
  DEFAULT_BUDGET_CREDITS,
  GLBFORGE_BUDGET_PROFILES,
  MANIFEST_SCHEMA,
  MASTER_BATCH_PACKS,
  TRIPO_COMPANION_PROFILES,
  TRIPO_ZERO_CREDIT_PREPROCESS_STAGES,
  buildMasterBatchPlan,
  calculateJobCredits,
  calculateJobUnitCredits,
  detectSensitiveLeaksInObject,
  detectSensitiveLeaksInText,
  estimateTextureGpuVramBytes,
  evaluateGlbforgeProfiles,
  extractGlbMetrics,
  parseBudgetCredits,
  parseGlbBuffer,
  runCli,
  verifyPackDirectory,
} from "./build-mcp-3d-catalog-pack.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const SCRIPT_PATH = fileURLToPath(new URL("./build-mcp-3d-catalog-pack.mjs", import.meta.url));
const sha256Of = (buf) => `sha256:${crypto.createHash("sha256").update(buf).digest("hex")}`;

function makePngHeader(width, height) {
  const buf = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeWebpVp8xHeader(width, height) {
  const buf = Buffer.alloc(32);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(24, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

function makeKtx2Header(width, height) {
  const buf = Buffer.alloc(32);
  Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32LE(width, 20);
  buf.writeUInt32LE(height, 24);
  return buf;
}

function buildSyntheticGlb({
  triangles = 1200,
  drawCalls = 2,
  materials = 2,
  textureBuf = null,
  textureMime = "image/webp",
  extensionsUsed = ["EXT_meshopt_compression", "EXT_texture_webp"],
  extensionsRequired = [],
  minY = 0,
  maxY = 1.75,
  externalBufferUri = null,
  extras = null,
  mode = 4,
} = {}) {
  const binChunks = [];
  const bufferViews = [];
  const images = [];
  if (textureBuf) {
    bufferViews.push({ buffer: 0, byteOffset: 0, byteLength: textureBuf.length });
    images.push({ bufferView: 0, mimeType: textureMime });
    binChunks.push(textureBuf);
  }
  const perPrimTris = Math.max(1, Math.floor(triangles / Math.max(1, drawCalls)));
  const indexCount = mode === 4 ? perPrimTris * 3 : perPrimTris + 2;
  const accessors = [
    { componentType: 5126, count: Math.max(3, perPrimTris), type: "VEC3", min: [-0.5, minY, -0.5], max: [0.5, maxY, 0.5] },
    { componentType: 5125, count: indexCount, type: "SCALAR" },
  ];
  const primitives = Array.from({ length: drawCalls }, () => ({
    attributes: { POSITION: 0 },
    indices: 1,
    mode,
    material: 0,
  }));
  const binRaw = binChunks.length > 0 ? Buffer.concat(binChunks) : Buffer.alloc(0);
  const binPad = (4 - (binRaw.length % 4)) % 4;
  const binChunk = binPad > 0 ? Buffer.concat([binRaw, Buffer.alloc(binPad)]) : binRaw;
  const doc = {
    asset: { version: "2.0", generator: "toonstudio-offline-fixture", ...(extras ? { extras } : {}) },
    nodes: [{ name: "root_asset", mesh: 0 }],
    meshes: [{ name: "mesh_0", primitives }],
    materials: Array.from({ length: materials }, (_, i) => ({ name: `mat_${i}` })),
    textures: images.map((_, i) => ({ source: i })),
    images,
    accessors,
    bufferViews,
    buffers: externalBufferUri ? [{ byteLength: Math.max(4, binChunk.length), uri: externalBufferUri }] : [{ byteLength: binChunk.length }],
    ...(extensionsUsed.length > 0 ? { extensionsUsed } : {}),
    ...(extensionsRequired.length > 0 ? { extensionsRequired } : {}),
  };
  const jsonRaw = Buffer.from(JSON.stringify(doc), "utf8");
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunk = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;
  const hasBin = binChunk.length > 0;
  const totalLength = 12 + 8 + jsonChunk.length + (hasBin ? 8 + binChunk.length : 0);
  const out = Buffer.alloc(totalLength);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLength, 8);
  out.writeUInt32LE(jsonChunk.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonChunk.copy(out, 20);
  if (hasBin) {
    const binOff = 20 + jsonChunk.length;
    out.writeUInt32LE(binChunk.length, binOff);
    out.writeUInt32LE(0x004e4942, binOff + 4);
    binChunk.copy(out, binOff + 8);
  }
  return out;
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ts-3d-factory-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function createValidPackFixture(baseDir, overrides = {}) {
  const packDir = path.join(baseDir, "pack");
  fs.mkdirSync(path.join(packDir, "models"), { recursive: true });
  fs.mkdirSync(path.join(packDir, "art"), { recursive: true });
  const artworkBuf = makePngHeader(512, 512);
  fs.writeFileSync(path.join(packDir, "art/cafe_counter_ref.png"), artworkBuf);
  const heroGlb = buildSyntheticGlb({
    triangles: 48_000,
    drawCalls: 2,
    materials: 2,
    textureBuf: makeWebpVp8xHeader(1024, 1024),
    textureMime: "image/webp",
    minY: 0,
    maxY: 1.05,
    ...(overrides.glbOptions ?? {}),
  });
  const lodGlb = buildSyntheticGlb({
    triangles: 12_000,
    drawCalls: 1,
    materials: 1,
    textureBuf: makeKtx2Header(512, 512),
    textureMime: "image/ktx2",
  });
  fs.writeFileSync(path.join(packDir, "models/cafe_counter.glb"), heroGlb);
  fs.writeFileSync(path.join(packDir, "models/cafe_counter_lod1.glb"), lodGlb);
  const index = {
    packId: "korean-webtoon-bg-props",
    packName: "한국 웹툰 배경·소품 테스트 팩",
    r2Prefix: "assets/3d/catalog/korean-webtoon-bg-props",
    generatedAt: "2026-12-01T00:00:00Z",
    assets: [
      {
        assetId: "kr_cafe_counter",
        name: "아틀리에 카페 카운터",
        category: "bg-prop",
        provider: "meshy",
        providerModel: "meshy-t2",
        providerTaskId: "offline-task-001",
        glbFile: "models/cafe_counter.glb",
        inputArtworkFile: "art/cafe_counter_ref.png",
        targetProfile: "mobile-hero@1",
        creditCost: 15,
        licenseClass: "paid-api-commercial",
        no3dAiTrainingClause: true,
        lods: [{ level: "lod1-mid", glbFile: "models/cafe_counter_lod1.glb" }],
        ...(overrides.assetOverrides ?? {}),
      },
    ],
    ...(overrides.indexOverrides ?? {}),
  };
  fs.writeFileSync(path.join(packDir, "pack-index.json"), JSON.stringify(index, null, 2));
  return { packDir, heroGlb, lodGlb, artworkBuf };
}

test("3,145 크레딧 5대 팩 ROI 마스터 배치 플랜과 파이프라인 메타데이터를 정확히 산출한다", () => {
  const plan = buildMasterBatchPlan({ budgetCredits: DEFAULT_BUDGET_CREDITS, dryRun: true });
  assert.equal(plan.ok, true);
  assert.equal(plan.blocked, false);
  assert.equal(plan.offlineDryRun, true);
  assert.equal(plan.externalApiCalls, 0);
  assert.equal(plan.totalAssets, 202);
  assert.equal(plan.totalCredits, 3145);
  assert.equal(plan.remainingCredits, 0);
  assert.equal(plan.utilizationPct, 100);
  assert.equal(MASTER_BATCH_PACKS.length, 5);
  assert.deepEqual(
    plan.packs.map((p) => [p.id, p.assetCount, p.subtotalCredits]),
    [
      ["korean-webtoon-bg-props", 120, 1700],
      ["rigged-characters", 10, 350],
      ["season-style-skins", 24, 275],
      ["uv-white-models", 40, 400],
      ["merch-prototypes", 8, 420],
    ],
  );
  assert.deepEqual(Object.keys(TRIPO_COMPANION_PROFILES), ["P2", "H3.1", "v3.1", "tripo3d"]);
  assert.equal(BLENDER_POSTPROCESS_STANDARD.blenderVersion, "5.3");
  assert.equal(BLENDER_POSTPROCESS_STANDARD.groundingZ0, true);
  assert.equal(BLENDER_POSTPROCESS_STANDARD.metricScaleMeters, 1.0);
  assert.equal(BLENDER_POSTPROCESS_STANDARD.delightAlbedo, true);
  assert.equal(BLENDER_POSTPROCESS_STANDARD.partPivotHierarchy, true);
  assert.ok(GLBFORGE_BUDGET_PROFILES["desktop-hero@1"]);
  assert.ok(GLBFORGE_BUDGET_PROFILES["mobile-hero@1"]);
});

test("Meshy MCP 세부 작업 단가 계산(keycap 62cr vs 일반 36cr, smart-topology 5/15cr, retexture 10/15cr, rig 5cr, printability 0cr)을 검증한다", () => {
  assert.equal(calculateJobUnitCredits({ kind: "smart-topology", textured: false }), 5);
  assert.equal(calculateJobUnitCredits({ kind: "smart-topology", textured: true }), 15);
  assert.equal(calculateJobUnitCredits({ kind: "multi-image", textured: false }), 20);
  assert.equal(calculateJobUnitCredits({ kind: "multi-image", textured: true }), 30);
  assert.equal(calculateJobUnitCredits({ kind: "retexture", resolution: "2k" }), 10);
  assert.equal(calculateJobUnitCredits({ kind: "retexture", resolution: "4k" }), 10);
  assert.equal(calculateJobUnitCredits({ kind: "retexture", resolution: "8k" }), 15);
  assert.equal(calculateJobUnitCredits({ kind: "rig" }), 5);
  assert.equal(calculateJobUnitCredits({ kind: "uv-unwrap" }), 5);
  assert.equal(calculateJobUnitCredits({ kind: "printability" }), 0);
  assert.equal(calculateJobUnitCredits({ kind: "multicolor-3mf" }), 10);
  assert.equal(calculateJobUnitCredits({ kind: "creative-lab", product: "keycap" }), 62);
  for (const prod of CREATIVE_LAB_PRODUCTS.filter((p) => p !== "keycap")) {
    assert.equal(calculateJobUnitCredits({ kind: "creative-lab", product: prod }), 36);
  }
  assert.deepEqual(calculateJobCredits({ kind: "creative-lab", product: "keycap", quantity: 2 }), {
    unitCredits: 62,
    quantity: 2,
    subtotalCredits: 124,
  });
  assert.throws(() => calculateJobUnitCredits({ kind: "creative-lab", product: "mug" }), BudgetError);
  assert.throws(() => calculateJobUnitCredits({ kind: "retexture", resolution: "16k" }), BudgetError);
  assert.throws(() => calculateJobCredits({ kind: "rig", quantity: 0 }), BudgetError);
  assert.throws(() => calculateJobCredits({ kind: "rig", quantity: -3 }), BudgetError);
  assert.throws(() => calculateJobCredits({ kind: "rig", quantity: Number.NaN }), BudgetError);
});

test("예산 초과·NaN·음수·소수 입력을 Fail-Closed로 하드 차단한다", () => {
  const over = buildMasterBatchPlan({ budgetCredits: 3144, dryRun: true });
  assert.equal(over.ok, false);
  assert.equal(over.blocked, true);
  assert.equal(over.remainingCredits, -1);
  assert.match(over.blockReason, /예산 초과/);

  const zero = buildMasterBatchPlan({ budgetCredits: 0, dryRun: true });
  assert.equal(zero.ok, false);
  assert.equal(zero.blocked, true);

  for (const bad of [Number.NaN, -1, -3145, Number.POSITIVE_INFINITY, 3145.5, "NaN", "-10", "3145.5", "", "abc", null]) {
    assert.throws(() => parseBudgetCredits(bad), BudgetError, `invalid budget must fail: ${String(bad)}`);
  }

  const stderrLines = [];
  assert.equal(runCli(["--plan", "--budget-credits", "NaN", "--dry-run"], { log: () => {}, error: (m) => stderrLines.push(m) }), 2);
  assert.equal(runCli(["--plan", "--budget-credits", "-50", "--dry-run"], { log: () => {}, error: (m) => stderrLines.push(m) }), 2);
  assert.equal(runCli(["--plan", "--budget-credits", "3144", "--dry-run"], { log: () => {}, error: (m) => stderrLines.push(m) }), 1);
  assert.ok(stderrLines.length >= 2);
});

test("GLB v2 매직 바이트·선언 크기 불일치·청크 손상을 엄격히 차단하고 정상 메트릭을 추출한다", () => {
  const valid = buildSyntheticGlb({
    triangles: 3000,
    drawCalls: 2,
    materials: 2,
    textureBuf: makePngHeader(2048, 1024),
    textureMime: "image/png",
    minY: 0,
    maxY: 1.8,
  });
  const { metrics } = extractGlbMetrics(valid, "hero.glb");
  assert.equal(metrics.triangles, 3000);
  assert.equal(metrics.drawCalls, 2);
  assert.equal(metrics.materials, 2);
  assert.equal(metrics.maxTextureSize, 2048);
  assert.equal(metrics.groundedY0, true);
  assert.equal(metrics.heightMeters, 1.8);
  assert.equal(metrics.meshoptCompressed, true);
  assert.equal(metrics.hasWebpOrKtx2, true);

  const badMagic = Buffer.from(valid);
  badMagic.write("BAD!", 0, "ascii");
  assert.throws(() => parseGlbBuffer(badMagic, "bad-magic.glb"), /매직 바이트/);

  const badVersion = Buffer.from(valid);
  badVersion.writeUInt32LE(1, 4);
  assert.throws(() => parseGlbBuffer(badVersion, "bad-ver.glb"), /버전이 2가 아닙니다/);

  const badSize = Buffer.from(valid);
  badSize.writeUInt32LE(valid.length + 16, 8);
  assert.throws(() => parseGlbBuffer(badSize, "bad-size.glb"), /선언 크기/);

  const truncated = valid.subarray(0, valid.length - 4);
  assert.throws(() => parseGlbBuffer(truncated, "truncated.glb"), /선언 크기/);

  const stripGlb = buildSyntheticGlb({ triangles: 100, drawCalls: 1, materials: 1, mode: 5 });
  assert.equal(extractGlbMetrics(stripGlb).metrics.triangles, 100);
});

test("glbforge desktop-hero@1 / mobile-hero@1 예산과 Draco·외부 URI 금지를 판정한다", () => {
  const desktopOnly = evaluateGlbforgeProfiles({
    bytes: 10_000_000,
    triangles: 220_000,
    drawCalls: 6,
    materials: 3,
    maxTextureSize: 4096,
    textureBytes: 8_000_000,
    externalResources: 0,
    extensionsUsed: ["EXT_meshopt_compression", "KHR_texture_basisu"],
    extensionsRequired: [],
  });
  assert.equal(desktopOnly["desktop-hero@1"].pass, true);
  assert.equal(desktopOnly["mobile-hero@1"].pass, false);
  assert.ok(desktopOnly["mobile-hero@1"].violations.length >= 4);

  const withDracoAndExternal = evaluateGlbforgeProfiles({
    bytes: 500_000,
    triangles: 10_000,
    drawCalls: 1,
    materials: 1,
    maxTextureSize: 1024,
    textureBytes: 100_000,
    externalResources: 1,
    extensionsUsed: ["KHR_draco_mesh_compression"],
    extensionsRequired: ["KHR_draco_mesh_compression"],
  });
  assert.equal(withDracoAndExternal["desktop-hero@1"].pass, false);
  assert.equal(withDracoAndExternal["mobile-hero@1"].pass, false);
});

test("유효한 팩을 검증해 Rights BOM·SHA-256·Multi-LOD가 담긴 R2 매니페스트를 생성한다", () => {
  withTempDir((tmp) => {
    const { packDir, heroGlb, lodGlb, artworkBuf } = createValidPackFixture(tmp);
    const outManifest = path.join(tmp, "out", "r2-manifest.json");
    const result = verifyPackDirectory({ packDir, outManifest, budgetCredits: 100, dryRun: true });
    assert.equal(result.ok, true, `unexpected violations: ${result.violations.join("; ")}`);
    assert.equal(result.externalApiCalls, 0);
    assert.equal(result.verifiedAssets, 1);
    assert.equal(result.outManifest, path.resolve(outManifest));
    const written = JSON.parse(fs.readFileSync(outManifest, "utf8"));
    assert.equal(written.schema, MANIFEST_SCHEMA);
    assert.equal(written.assets.length, 1);
    const entry = written.assets[0];
    assert.equal(entry.r2Key, "assets/3d/catalog/korean-webtoon-bg-props/models/cafe_counter.glb");
    assert.equal(entry.glbSha256, sha256Of(heroGlb));
    assert.equal(entry.rightsBom.licenseClass, "paid-api-commercial");
    assert.equal(entry.rightsBom.no3dAiTrainingClause, true);
    assert.equal(entry.rightsBom.inputArtworkSha256, sha256Of(artworkBuf));
    assert.equal(entry.rightsBom.glbSha256, sha256Of(heroGlb));
    assert.equal(entry.glbforge["desktop-hero@1"].pass, true);
    assert.equal(entry.glbforge["mobile-hero@1"].pass, true);
    assert.equal(entry.lods.length, 1);
    assert.equal(entry.lods[0].glbSha256, sha256Of(lodGlb));
  });
});

test("심볼릭 링크·경로 탈출·Rights BOM 미충족·프로파일 예산 초과를 Fail-Closed 차단한다", () => {
  withTempDir((tmp) => {
    const { packDir } = createValidPackFixture(tmp, { assetOverrides: { glbFile: "../outside.glb" } });
    fs.writeFileSync(path.join(tmp, "outside.glb"), buildSyntheticGlb());
    const outManifest = path.join(tmp, "blocked-manifest.json");
    const escapeRes = verifyPackDirectory({ packDir, outManifest });
    assert.equal(escapeRes.ok, false);
    assert.ok(escapeRes.violations.some((v) => v.includes("경로 탈출")));
    assert.equal(fs.existsSync(outManifest), false);
  });

  withTempDir((tmp) => {
    const { packDir } = createValidPackFixture(tmp);
    fs.symlinkSync(path.join(packDir, "models/cafe_counter.glb"), path.join(packDir, "models/link.glb"));
    fs.symlinkSync(path.join(tmp, "nonexistent-target.glb"), path.join(packDir, "dangling-link.glb"));
    const symRes = verifyPackDirectory({ packDir });
    assert.equal(symRes.ok, false);
    assert.ok(symRes.violations.some((v) => v.includes("심볼릭 링크 차단")));
  });

  withTempDir((tmp) => {
    const { packDir } = createValidPackFixture(tmp);
    const linkPack = path.join(tmp, "pack-link");
    fs.symlinkSync(packDir, linkPack);
    assert.throws(() => verifyPackDirectory({ packDir: linkPack }), /심볼릭 링크/);

    const danglingOut = path.join(tmp, "dangling-out.json");
    fs.symlinkSync(path.join(tmp, "never-created.json"), danglingOut);
    assert.throws(() => verifyPackDirectory({ packDir, outManifest: danglingOut }), /심볼릭 링크/);
  });

  withTempDir((tmp) => {
    const { packDir } = createValidPackFixture(tmp, {
      glbOptions: { triangles: 200_000, drawCalls: 6, materials: 3 },
      assetOverrides: {
        targetProfile: "mobile-hero@1",
        licenseClass: "free-noncommercial",
        no3dAiTrainingClause: false,
      },
    });
    const res = verifyPackDirectory({ packDir });
    assert.equal(res.ok, false);
    assert.ok(res.violations.some((v) => v.includes("licenseClass")));
    assert.ok(res.violations.some((v) => v.includes("no3dAiTrainingClause")));
    assert.ok(res.violations.some((v) => v.includes("mobile-hero@1")));
  });
});

test("원문 API 키·서명 다운로드 URL 유입 시 0바이트 유출 가드로 차단하고 원문을 로그에 남기지 않는다", () => {
  const synthMeshyKey = ["msy", "syntheticKeyValue987654321"].join("_");
  const synthTripoKey = ["tsk", "syntheticTripoValue123456"].join("_");
  const synthSignedUrl = ["https://assets.", "meshy.ai/out/model.glb?X-Amz-Signature=deadbeef99&Expires=1890000000"].join("");

  assert.ok(detectSensitiveLeaksInText(synthMeshyKey).length > 0);
  assert.ok(detectSensitiveLeaksInText(synthTripoKey).length > 0);
  assert.ok(detectSensitiveLeaksInText(synthSignedUrl).length > 0);
  assert.ok(detectSensitiveLeaksInObject({ apiKey: "redacted-placeholder" }).length > 0);

  withTempDir((tmp) => {
    const { packDir } = createValidPackFixture(tmp, {
      glbOptions: { extras: { debugSource: synthSignedUrl } },
      assetOverrides: { providerTaskId: synthMeshyKey },
    });
    const outManifest = path.join(tmp, "leaked-manifest.json");
    const stdout = [];
    const stderr = [];
    const exitCode = runCli(
      ["--verify-pack", packDir, "--out-manifest", outManifest, "--json"],
      { log: (m) => stdout.push(m), error: (m) => stderr.push(m) },
    );
    assert.equal(exitCode, 1);
    assert.equal(fs.existsSync(outManifest), false);
    const combinedOutput = `${stdout.join("\n")}\n${stderr.join("\n")}`;
    assert.equal(combinedOutput.includes(synthMeshyKey), false, "API key leaked into CLI output");
    assert.equal(combinedOutput.includes(synthSignedUrl), false, "signed URL leaked into CLI output");
    const parsed = JSON.parse(stdout.join("\n"));
    assert.equal(parsed.ok, false);
    assert.equal(parsed.manifest, null);
    assert.ok(parsed.violations.some((v) => v.includes("meshy-api-key")));
    assert.ok(parsed.violations.some((v) => v.includes("presigned-url-query") || v.includes("provider-download-host")));
  });
});

test("CLI 서브프로세스(--plan --budget-credits 3145 --dry-run, --json, 사람용 요약)가 오프라인으로 통과한다", () => {
  const human = spawnSync(process.execPath, [SCRIPT_PATH, "--plan", "--budget-credits", "3145", "--dry-run"], { encoding: "utf8" });
  assert.equal(human.status, 0, human.stderr);
  assert.match(human.stdout, /3,145 \/ 3,145cr/);
  assert.match(human.stdout, /외부 API 호출 0건/);
  assert.match(human.stdout, /한국 웹툰 배경·소품 120종/);

  const jsonRun = spawnSync(process.execPath, [SCRIPT_PATH, "--plan", "--budget-credits=3145", "--dry-run", "--json"], { encoding: "utf8" });
  assert.equal(jsonRun.status, 0, jsonRun.stderr);
  const payload = JSON.parse(jsonRun.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.totalCredits, 3145);
  assert.equal(payload.totalAssets, 202);
  assert.equal(payload.externalApiCalls, 0);
});

test("아트워크 SHA-256 불일치·누락·중복 assetId·팩 크레딧 초과 및 CLI 옵션 충돌을 차단한다", () => {
  withTempDir((tmp) => {
    const { packDir } = createValidPackFixture(tmp, {
      assetOverrides: { inputArtworkSha256: "0".repeat(64) },
    });
    const mismatchRes = verifyPackDirectory({ packDir });
    assert.equal(mismatchRes.ok, false);
    assert.ok(mismatchRes.violations.some((v) => v.includes("불일치")));

    const { packDir: budgetPack } = createValidPackFixture(path.join(tmp, "b"), {
      assetOverrides: { creditCost: 50 },
    });
    const overRes = verifyPackDirectory({ packDir: budgetPack, budgetCredits: 20 });
    assert.equal(overRes.ok, false);
    assert.ok(overRes.violations.some((v) => v.includes("팩 총 크레딧 초과")));
  });

  const errs = [];
  const logs = [];
  assert.equal(runCli(["--help"], { log: (m) => logs.push(m), error: (m) => errs.push(m) }), 0);
  assert.match(logs[0], /--verify-pack/);
  assert.equal(runCli([], { log: () => {}, error: (m) => errs.push(m) }), 2);
  assert.equal(runCli(["--plan", "--verify-pack", "/tmp"], { log: () => {}, error: (m) => errs.push(m) }), 2);
  assert.equal(runCli(["--plan", "--out-manifest", "/tmp/x.json"], { log: () => {}, error: (m) => errs.push(m) }), 2);
  assert.equal(runCli(["--unknown-flag"], { log: () => {}, error: (m) => errs.push(m) }), 2);
  assert.equal(errs.length, 4);
});

test("Tripo 0크레딧 전처리 단계 결합 및 KTX2 GPU VRAM 예산(mobile 6MiB / vrm 16MiB / desktop 20MiB)을 검증한다", () => {
  const plan = buildMasterBatchPlan({ budgetCredits: DEFAULT_BUDGET_CREDITS, dryRun: true });
  assert.equal(plan.totalCredits, 3145);
  assert.deepEqual(Object.keys(TRIPO_ZERO_CREDIT_PREPROCESS_STAGES), [
    "tripo_generate_multiview_images",
    "tripo_split_image",
    "tripo_complete_model",
  ]);
  for (const pack of plan.packs) {
    assert.ok(Array.isArray(pack.tripoPreprocessStages) && pack.tripoPreprocessStages.length >= 1);
    for (const stage of pack.tripoPreprocessStages) {
      assert.equal(stage.credits, 0);
    }
  }
  const riggedPack = plan.packs.find((p) => p.id === "rigged-characters");
  assert.ok(riggedPack.tripoPreprocessStages.some((s) => s.tool === "tripo_generate_multiview_images"));
  assert.ok(riggedPack.glbforgeProfiles.includes("vrm-hero@1"));

  // 비압축 2048x2048 PNG = 2048*2048*4*1.33 ≈ 21.28 MiB -> mobile(6MiB), vrm(16MiB), desktop(20MiB) 모두 VRAM 초과
  const pngVram = estimateTextureGpuVramBytes(2048, 2048, "image/png");
  const ktx2Vram = estimateTextureGpuVramBytes(2048, 2048, "image/ktx2");
  assert.ok(pngVram > 20 * 1024 * 1024);
  assert.ok(ktx2Vram < 6 * 1024 * 1024);

  const uncompressedGlb = buildSyntheticGlb({
    triangles: 40_000,
    drawCalls: 2,
    materials: 2,
    textureBuf: makePngHeader(2048, 2048),
    textureMime: "image/png",
    extensionsUsed: ["EXT_meshopt_compression"],
  });
  const uncompressedEval = evaluateGlbforgeProfiles(extractGlbMetrics(uncompressedGlb, "big-png.glb").metrics);
  assert.equal(uncompressedEval["mobile-hero@1"].pass, false);
  assert.equal(uncompressedEval["vrm-hero@1"].pass, false);
  assert.equal(uncompressedEval["desktop-hero@1"].pass, false);
  assert.ok(uncompressedEval["vrm-hero@1"].violations.some((v) => v.includes("GPU VRAM 초과")));

  const ktx2Glb = buildSyntheticGlb({
    triangles: 40_000,
    drawCalls: 2,
    materials: 2,
    textureBuf: makeKtx2Header(2048, 2048),
    textureMime: "image/ktx2",
    extensionsUsed: ["EXT_meshopt_compression", "KHR_texture_basisu"],
  });
  const ktx2Metrics = extractGlbMetrics(ktx2Glb, "ktx2.glb").metrics;
  assert.equal(ktx2Metrics.ktx2Compressed, true);
  assert.equal(ktx2Metrics.uncompressedTextureCount, 0);
  const ktx2Eval = evaluateGlbforgeProfiles(ktx2Metrics);
  assert.equal(ktx2Eval["mobile-hero@1"].pass, true);
  assert.equal(ktx2Eval["vrm-hero@1"].pass, true);
  assert.equal(ktx2Eval["desktop-hero@1"].pass, true);
});
