import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  AUDIT_SCHEMA,
  LEGACY_3D_BUDGETS,
  auditLegacy3dAssets,
  estimateTextureVramBytes,
  inferAssetProfile,
  inspectGlbBinary,
  runCli,
} from "./audit-legacy-3d-optimization-plan.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const SCRIPT_PATH = fileURLToPath(
  new URL("./audit-legacy-3d-optimization-plan.mjs", import.meta.url),
);

function makePngHeader(width, height) {
  const buf = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeJpegHeader(width, height) {
  const buf = Buffer.alloc(24);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xc0; // SOF0
  buf.writeUInt16BE(17, 4);
  buf[6] = 8;
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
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
  triangles = 600,
  drawCalls = 2,
  materials = 2,
  includeUv = true,
  textures = [],
  extensionsUsed = ["EXT_meshopt_compression"],
  extensionsRequired = [],
  extraTag = "",
} = {}) {
  const binParts = [];
  const bufferViews = [];
  const images = [];
  let offset = 0;
  for (const tex of textures) {
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: tex.buf.length });
    images.push({ bufferView: bufferViews.length - 1, mimeType: tex.mimeType });
    binParts.push(tex.buf);
    offset += tex.buf.length;
  }
  const perPrim = Math.max(1, Math.floor(triangles / Math.max(1, drawCalls)));
  const accessors = [
    { componentType: 5126, count: Math.max(3, perPrim), type: "VEC3" },
    { componentType: 5125, count: perPrim * 3, type: "SCALAR" },
    ...(includeUv ? [{ componentType: 5126, count: Math.max(3, perPrim), type: "VEC2" }] : []),
  ];
  const primitives = Array.from({ length: drawCalls }, (_, i) => ({
    attributes: { POSITION: 0, ...(includeUv ? { TEXCOORD_0: 2 } : {}) },
    indices: 1,
    mode: 4,
    material: i % Math.max(1, materials),
  }));
  const rawBin = binParts.length > 0 ? Buffer.concat(binParts) : Buffer.alloc(0);
  const binPad = (4 - (rawBin.length % 4)) % 4;
  const binChunk = binPad > 0 ? Buffer.concat([rawBin, Buffer.alloc(binPad)]) : rawBin;
  const doc = {
    asset: { version: "2.0", generator: `toonstudio-audit-test${extraTag}` },
    nodes: [{ name: "root", mesh: 0 }],
    meshes: [{ name: "mesh", primitives }],
    materials: Array.from({ length: materials }, (_, i) => ({ name: `mat_${i}` })),
    textures: images.map((_, i) => ({ source: i })),
    images,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binChunk.length }],
    ...(extensionsUsed.length > 0 ? { extensionsUsed } : {}),
    ...(extensionsRequired.length > 0 ? { extensionsRequired } : {}),
  };
  const jsonRaw = Buffer.from(JSON.stringify(doc), "utf8");
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunk = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;
  const hasBin = binChunk.length > 0;
  const totalLen = 12 + 8 + jsonChunk.length + (hasBin ? 8 + binChunk.length : 0);
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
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

function withTempFixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ts-legacy-3d-audit-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeFile(root, rel, buf) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buf);
}

test("비압축 PNG/JPEG GPU VRAM(w*h*4*1.33) vs KTX2(w*h*1*1.33), Meshopt 누락, UV 누락·과다 드로우콜을 정확히 진단한다", () => {
  assert.equal(estimateTextureVramBytes(2048, 2048, "image/png"), Math.ceil(2048 * 2048 * 4 * 1.33));
  assert.equal(estimateTextureVramBytes(2048, 2048, "image/ktx2"), Math.ceil(2048 * 2048 * 1 * 1.33));
  assert.equal(inferAssetProfile("apps/web/public/vrm/hero.vrm"), "vrm-hero@1");
  assert.equal(inferAssetProfile("apps/web/public/assets/3d/environments/hero-v1/a-mobile.glb"), "mobile-hero@1");
  assert.equal(inferAssetProfile("apps/web/public/assets/3d/environments/hero-v1/a.glb"), "desktop-hero@1");
  assert.equal(LEGACY_3D_BUDGETS["mobile-hero@1"].maxGpuVramBytes, 6 * 1024 * 1024);
  assert.equal(LEGACY_3D_BUDGETS["vrm-hero@1"].maxGpuVramBytes, 16 * 1024 * 1024);
  assert.equal(LEGACY_3D_BUDGETS["desktop-hero@1"].maxGpuVramBytes, 20 * 1024 * 1024);

  // 비압축 PNG+JPEG 2장(2048x2048 + 1024x1024) VRM
  const rawVrm = buildSyntheticGlb({
    triangles: 32_000,
    drawCalls: 6,
    materials: 4,
    includeUv: true,
    textures: [
      { buf: makePngHeader(2048, 2048), mimeType: "image/png" },
      { buf: makeJpegHeader(1024, 1024), mimeType: "image/jpeg" },
    ],
    extensionsUsed: [],
  });
  const vrmInfo = inspectGlbBinary(rawVrm, "apps/web/public/vrm/legacy_avatar.vrm");
  assert.equal(vrmInfo.valid, true);
  assert.equal(vrmInfo.profile, "vrm-hero@1");
  assert.equal(vrmInfo.uncompressedPngJpegCount, 2);
  assert.equal(vrmInfo.hasMeshopt, false);
  assert.equal(vrmInfo.hasKtx2, false);
  assert.ok(vrmInfo.issues.includes("uncompressed-png-jpeg"));
  assert.ok(vrmInfo.issues.includes("gpu-vram-over-budget"));
  assert.ok(vrmInfo.issues.includes("missing-meshopt"));
  assert.ok(vrmInfo.estimatedVramSavingsBytes > 18 * 1024 * 1024);

  // 에코르셰 마네킹과 같은 UV 누락 + 160 드로우콜 에셋
  const mannequin = buildSyntheticGlb({
    triangles: 48_000,
    drawCalls: 160,
    materials: 6,
    includeUv: false,
    extensionsUsed: ["KHR_materials_clearcoat"],
  });
  const mannequinInfo = inspectGlbBinary(
    mannequin,
    "apps/web/public/models/mannequin/toonstudio_ecorche_mannequin_v3.glb",
  );
  assert.equal(mannequinInfo.drawCalls, 160);
  assert.equal(mannequinInfo.missingUvPrimitives, 160);
  assert.ok(mannequinInfo.issues.includes("missing-uvs"));
  assert.ok(mannequinInfo.issues.includes("high-draw-calls"));
  assert.ok(mannequinInfo.issues.includes("missing-meshopt"));

  // KTX2 + Meshopt 최적화 완료 에셋은 모든 예산 통과
  const optimized = buildSyntheticGlb({
    triangles: 24_000,
    drawCalls: 2,
    materials: 2,
    includeUv: true,
    textures: [{ buf: makeKtx2Header(2048, 2048), mimeType: "image/ktx2" }],
    extensionsUsed: ["EXT_meshopt_compression", "KHR_texture_basisu"],
  });
  const optInfo = inspectGlbBinary(
    optimized,
    "apps/web/public/assets/3d/environments/hero-v2/cafe/mobile.glb",
  );
  assert.equal(optInfo.hasMeshopt, true);
  assert.equal(optInfo.hasKtx2, true);
  assert.equal(optInfo.issues.length, 0);
  assert.equal(optInfo.budgetViolations.length, 0);
});

test("근접 중복 환경 팩(expansion-v1 vs v2, hero-v1 vs v2, 퇴역 mcp-free-v1)과 P0 0크레딧 복구 계획을 생성한다", () => {
  withTempFixture((root) => {
    const exp1 = buildSyntheticGlb({
      drawCalls: 3,
      textures: [{ buf: makePngHeader(2048, 2048), mimeType: "image/png" }],
      extensionsUsed: [],
      extraTag: "-v1",
    });
    const exp2 = buildSyntheticGlb({
      drawCalls: 3,
      textures: [{ buf: makePngHeader(2048, 2048), mimeType: "image/png" }],
      extensionsUsed: [],
      extraTag: "-v2",
    });
    writeFile(root, "apps/web/public/assets/3d/environments/expansion-v1/fashion_boutique.glb", exp1);
    writeFile(root, "apps/web/public/assets/3d/environments/expansion-v2/fashion_boutique.glb", exp2);

    const retiredAsset = buildSyntheticGlb({ drawCalls: 4, extensionsUsed: [] });
    writeFile(root, "apps/web/public/assets/3d/environments/mcp-free-v1/webtoon_alley_food_cart.glb", retiredAsset);
    writeFile(root, "apps/web/public/assets/3d/environments/authored-v1/webtoon_alley_food_cart.glb", retiredAsset);

    const heroV1 = buildSyntheticGlb({ drawCalls: 2, extensionsUsed: ["EXT_meshopt_compression"], extraTag: "-h1" });
    const heroV2 = buildSyntheticGlb({ drawCalls: 2, extensionsUsed: ["EXT_meshopt_compression"], extraTag: "-h2" });
    writeFile(root, "apps/web/public/assets/3d/environments/hero-v1/kr_atelier_cafe_interior.glb", heroV1);
    writeFile(root, "apps/web/public/assets/3d/environments/hero-v2/kr_convenience_store_night/desktop.glb", heroV2);
    writeFile(root, "apps/web/public/assets/3d/environments/korean_convenience_store_night.glb", heroV1);

    const noUv = buildSyntheticGlb({ drawCalls: 24, includeUv: false, extensionsUsed: [] });
    writeFile(root, "apps/web/public/models/mannequin/toonstudio_ecorche_mannequin_v3.glb", noUv);

    const report = auditLegacy3dAssets({ root, scanDirs: ["apps/web/public"], dryRun: true });
    assert.equal(report.schema, AUDIT_SCHEMA);
    assert.equal(report.readOnly, true);
    assert.equal(report.paidCredits, 0);
    assert.equal(report.externalApiCalls, 0);
    assert.equal(report.budgetPassed, false);
    assert.equal(report.remediationPlan.totalPaidCredits, 0);

    const packIds = report.duplicates.packFindings.map((f) => f.id);
    assert.ok(packIds.includes("near-duplicate-expansion-v1-vs-v2"));
    assert.ok(packIds.includes("retired-pack-mcp-free-v1"));
    assert.ok(packIds.includes("parallel-hero-v1-vs-hero-v2-pack"));
    assert.ok(report.duplicates.exactByteDuplicates.length >= 1);

    const priorities = report.remediationPlan.steps.map((s) => s.priority);
    assert.ok(priorities.includes("P0-1"));
    assert.ok(priorities.includes("P0-2"));
    assert.ok(priorities.includes("P0-3"));
    assert.ok(priorities.includes("P0-4"));
    for (const step of report.remediationPlan.steps) {
      assert.equal(step.paidCredits, 0);
    }

    // --fail-on-budget 는 위반 시 exit 1, 미지정 읽기 전용은 exit 0
    const jsonLines = [];
    assert.equal(
      runCli(["--root", root, "--scan", "apps/web/public", "--dry-run", "--json"], {
        log: (m) => jsonLines.push(m),
        error: () => {},
      }),
      0,
    );
    const parsedJson = JSON.parse(jsonLines.join("\n"));
    assert.equal(parsedJson.paidCredits, 0);
    assert.equal(parsedJson.summary.missingUvAssets, 1);

    assert.equal(
      runCli(["--root", root, "--scan", "apps/web/public", "--fail-on-budget", "--json"], {
        log: () => {},
        error: () => {},
      }),
      1,
    );
  });
});

test("예산 통과 팩에서는 --fail-on-budget 도 종료 코드 0을 반환하며 잘못된 CLI 옵션은 종료 코드 2로 차단한다", () => {
  withTempFixture((root) => {
    const cleanGlb = buildSyntheticGlb({
      triangles: 12_000,
      drawCalls: 2,
      materials: 2,
      includeUv: true,
      textures: [{ buf: makeKtx2Header(1024, 1024), mimeType: "image/ktx2" }],
      extensionsUsed: ["EXT_meshopt_compression", "KHR_texture_basisu"],
    });
    const rel = "apps/web/public/assets/3d/clean_prop.glb";
    writeFile(root, rel, cleanGlb);
    const beforeStat = fs.statSync(path.join(root, rel));

    const proc = spawnSync(
      process.execPath,
      [SCRIPT_PATH, "--root", root, "--scan", "apps/web/public", "--dry-run", "--fail-on-budget", "--json"],
      { encoding: "utf8" },
    );
    assert.equal(proc.status, 0, proc.stderr);
    const payload = JSON.parse(proc.stdout);
    assert.equal(payload.budgetPassed, true);
    assert.equal(payload.summary.budgetViolationCount, 0);

    // 읽기 전용 보장: 원본 파일이 변경되지 않았는지 확인
    const afterStat = fs.statSync(path.join(root, rel));
    assert.equal(afterStat.size, beforeStat.size);
    assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs);
  });

  const errs = [];
  assert.equal(runCli(["--help"], { log: () => {}, error: (m) => errs.push(m) }), 0);
  assert.equal(runCli(["--unknown-flag"], { log: () => {}, error: (m) => errs.push(m) }), 2);
  assert.equal(runCli(["--top", "0"], { log: () => {}, error: (m) => errs.push(m) }), 2);
  assert.equal(errs.length, 2);
});
