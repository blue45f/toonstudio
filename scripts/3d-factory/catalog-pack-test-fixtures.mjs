import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GENERATION_EVIDENCE_SCHEMA, POSTPROCESS_EVIDENCE_SCHEMA, RIGHTS_EVIDENCE_SCHEMA } from "./asset-release-evidence.mjs";

export const sha256Of = (buffer) => `sha256:${crypto.createHash("sha256").update(buffer).digest("hex")}`;

export function makePngHeader(width, height) {
  const buffer = Buffer.alloc(32);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer);
  buffer.writeUInt32BE(13, 8); buffer.write("IHDR", 12, "ascii");
  buffer.writeUInt32BE(width, 16); buffer.writeUInt32BE(height, 20);
  return buffer;
}

export function makeWebpVp8xHeader(width, height) {
  const buffer = Buffer.alloc(32);
  buffer.write("RIFF", 0, "ascii"); buffer.writeUInt32LE(24, 4);
  buffer.write("WEBP", 8, "ascii"); buffer.write("VP8X", 12, "ascii"); buffer.writeUInt32LE(10, 16);
  for (let i = 0; i < 3; i += 1) {
    buffer[24 + i] = ((width - 1) >> (i * 8)) & 255;
    buffer[27 + i] = ((height - 1) >> (i * 8)) & 255;
  }
  return buffer;
}

export function makeKtx2Header(width, height) {
  const buffer = Buffer.alloc(32);
  Buffer.from([171, 75, 84, 88, 32, 50, 48, 187, 13, 10, 26, 10]).copy(buffer);
  buffer.writeUInt32LE(width, 20); buffer.writeUInt32LE(height, 24);
  return buffer;
}

export function buildGlb(document, binary = Buffer.alloc(0)) {
  const jsonRaw = Buffer.from(JSON.stringify(document));
  const json = Buffer.concat([jsonRaw, Buffer.alloc((4 - jsonRaw.length % 4) % 4, 32)]);
  const bin = Buffer.concat([binary, Buffer.alloc((4 - binary.length % 4) % 4)]);
  const output = Buffer.alloc(20 + json.length + (bin.length > 0 ? 8 + bin.length : 0));
  output.writeUInt32LE(0x46546c67, 0); output.writeUInt32LE(2, 4); output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(json.length, 12); output.writeUInt32LE(0x4e4f534a, 16); json.copy(output, 20);
  if (bin.length > 0) {
    output.writeUInt32LE(bin.length, 20 + json.length); output.writeUInt32LE(0x004e4942, 24 + json.length);
    bin.copy(output, 28 + json.length);
  }
  return output;
}

export function buildSyntheticGlb({
  triangles = 1200, drawCalls = 2, materials = 2, textureBuf = null, textureMime = "image/webp",
  extensionsUsed = ["EXT_texture_webp"], extensionsRequired = [], minY = 0, maxY = 1.75,
  externalBufferUri = null, extras = null, mode = 4, translation = null,
} = {}) {
  const perPrimitive = Math.max(1, Math.floor(triangles / Math.max(1, drawCalls)));
  const count = mode === 4 ? perPrimitive * 3 : perPrimitive + 2;
  const positions = Buffer.alloc(36);
  [-0.5, minY, -0.5, 0.5, minY, 0.5, -0.5, maxY, 0.5].forEach((value, index) => positions.writeFloatLE(value, index * 4));
  const indices = Buffer.alloc(count * 4);
  for (let index = 0; index < count; index += 1) indices.writeUInt32LE(mode === 6 ? index === 0 ? 0 : 1 + (index - 1) % 2 : index % 3, index * 4);
  const binary = Buffer.concat([positions, indices, textureBuf ?? Buffer.alloc(0)]);
  const bufferViews = [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: indices.length }];
  const images = [];
  if (textureBuf) {
    bufferViews.push({ buffer: 0, byteOffset: 36 + indices.length, byteLength: textureBuf.length });
    images.push({ bufferView: 2, mimeType: textureMime });
  }
  return buildGlb({
    asset: { version: "2.0", generator: "toonstudio-offline-fixture", ...(extras ? { extras } : {}) },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: "root_asset", mesh: 0, ...(translation ? { translation } : {}) }],
    meshes: [{ name: "mesh_0", primitives: Array.from({ length: drawCalls }, () => ({ attributes: { POSITION: 0 }, indices: 1, mode, material: 0 })) }],
    materials: Array.from({ length: materials }, (_, index) => ({ name: `mat_${index}` })),
    textures: images.map((_, index) => ({ source: index })), images,
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [-0.5, minY, -0.5], max: [0.5, maxY, 0.5] },
      { bufferView: 1, componentType: 5125, count, type: "SCALAR" },
    ],
    bufferViews, buffers: [{ byteLength: binary.length, ...(externalBufferUri ? { uri: externalBufferUri } : {}) }],
    ...(extensionsUsed.length ? { extensionsUsed } : {}), ...(extensionsRequired.length ? { extensionsRequired } : {}),
  }, binary);
}

export function withTempDir(fn) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ts-3d-factory-"));
  try { return fn(directory); } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}

export function writeEvidence(packDir, name, report) {
  const file = `evidence/${name}.json`;
  const bytes = Buffer.from(JSON.stringify(report, null, 2));
  fs.mkdirSync(path.join(packDir, "evidence"), { recursive: true });
  fs.writeFileSync(path.join(packDir, file), bytes);
  return { file, sha256: sha256Of(bytes) };
}

export function createValidPackFixture(baseDir, overrides = {}) {
  const packDir = path.join(baseDir, "pack");
  for (const directory of ["models", "art", "evidence"]) fs.mkdirSync(path.join(packDir, directory), { recursive: true });
  const artworkBuf = makePngHeader(512, 512);
  fs.writeFileSync(path.join(packDir, "art/cafe_counter_ref.png"), artworkBuf);
  const heroGlb = buildSyntheticGlb({ triangles: 48_000, textureBuf: makeWebpVp8xHeader(1024, 1024), maxY: 1.05, ...(overrides.glbOptions ?? {}) });
  const lodGlb = buildSyntheticGlb({ triangles: 12_000, drawCalls: 1, materials: 1, textureBuf: makeKtx2Header(512, 512), textureMime: "image/ktx2", maxY: 1.05 });
  fs.writeFileSync(path.join(packDir, "models/cafe_counter.glb"), heroGlb);
  fs.writeFileSync(path.join(packDir, "models/cafe_counter_lod1.glb"), lodGlb);
  // 합성 테스트 증빙일 뿐 실제 제공자 호출이나 Blender 실행을 나타내지 않는다.
  const identity = { assetId: "kr_cafe_counter", provider: "meshy", providerModel: "meshy-t2", providerTaskId: "019b20a0-1580-7f8a-9550-8b086c42e9e1", inputArtworkSha256: sha256Of(artworkBuf) };
  const generation = {
    schema: GENERATION_EVIDENCE_SCHEMA, ...identity, origin: "provider-response", status: "succeeded", completedAt: "2026-12-01T00:00:00Z",
    sourceGlb: { file: "models/cafe_counter.glb", sha256: sha256Of(heroGlb) },
  };
  const rights = {
    schema: RIGHTS_EVIDENCE_SCHEMA, ...identity, status: "approved", reviewedBy: "fixture-owner", reviewedAt: "2026-12-01T00:01:00Z",
    basis: "paid-provider-plan", paidPlanAtGeneration: true, accountPlan: "premium", licenseClass: "paid-api-commercial",
    commercialUse: true, redistributionAllowed: true, inputRightsConfirmed: true, no3dAiTrainingClause: true,
    policyUrl: "https://help.meshy.ai/en/articles/10137554-what-is-the-ownership-of-the-generated-models",
    generatedGlbSha256: sha256Of(heroGlb), glbSha256: sha256Of(heroGlb),
  };
  const render = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAANSURBVAiZY/j///9/AAn7A/0I0egeAAAAAElFTkSuQmCC", "base64");
  fs.writeFileSync(path.join(packDir, "evidence/render.png"), render);
  const postprocess = {
    schema: POSTPROCESS_EVIDENCE_SCHEMA, assetId: identity.assetId, tool: "blender", toolVersion: "5.3", executed: true, exitCode: 0, completedAt: "2026-12-01T00:02:00Z", inputGlbSha256: sha256Of(heroGlb),
    outputs: [heroGlb, lodGlb].map((glb) => ({ glbSha256: sha256Of(glb), groundingZ0: true, metricScaleMeters: 1, delightAlbedo: true, partPivotHierarchy: true, manifoldGate: { executed: true, nonManifoldEdges: 0, looseVertices: 0, zeroAreaFaces: 0 } })),
    renders: [heroGlb, lodGlb].map((glb) => ({ file: "evidence/render.png", sha256: sha256Of(render), glbSha256: sha256Of(glb), view: "front", executed: true, passed: true })),
  };
  const asset = {
    ...identity, name: "아틀리에 카페 카운터", category: "bg-prop", glbFile: "models/cafe_counter.glb", inputArtworkFile: "art/cafe_counter_ref.png",
    targetProfile: "mobile-hero@1", creditCost: 15, licenseClass: "paid-api-commercial", no3dAiTrainingClause: true,
    lods: [{ level: "lod1-mid", glbFile: "models/cafe_counter_lod1.glb" }],
    generationEvidence: writeEvidence(packDir, "generation", generation), rightsEvidence: writeEvidence(packDir, "rights", rights),
    blenderPostprocessEvidence: writeEvidence(packDir, "postprocess", postprocess), ...(overrides.assetOverrides ?? {}),
  };
  const index = {
    packId: "korean-webtoon-bg-props", packName: "한국 웹툰 배경·소품 테스트 팩", r2Prefix: "assets/3d/catalog/korean-webtoon-bg-props",
    generatedAt: "2026-12-01T00:00:00Z", assets: [asset], ...(overrides.indexOverrides ?? {}),
  };
  fs.writeFileSync(path.join(packDir, "pack-index.json"), JSON.stringify(index, null, 2));
  return { packDir, heroGlb, lodGlb, artworkBuf, index, reports: { generation, rights, postprocess } };
}
