import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { crc32 } from "node:zlib";
import { evaluateGlbforgeProfiles, extractGlbMetrics, parseGlbBuffer, verifyPackDirectory } from "./build-mcp-3d-catalog-pack.mjs";
import { buildGlb, buildSyntheticGlb, createValidPackFixture, makePngHeader, sha256Of, withTempDir, writeEvidence } from "./catalog-pack-test-fixtures.mjs";
import { inspectRenderEvidence } from "./render-evidence-decoder.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const triangle = () => buildSyntheticGlb({ triangles: 1, drawCalls: 1, materials: 1, maxY: 1, extensionsUsed: [] });

function changedGlb(change) {
  const { document, binary } = parseGlbBuffer(triangle());
  const replacement = change(document, binary);
  return buildGlb(document, replacement ?? binary);
}

function assertQuarantined(buffer, pattern) {
  const { metrics } = extractGlbMetrics(buffer);
  assert.equal(metrics.geometryValidation.status, "quarantined");
  assert.match(metrics.geometryValidation.errors.join("; "), pattern);
  for (const profile of Object.values(evaluateGlbforgeProfiles(metrics))) assert.equal(profile.pass, false);
}

test("0메시 GLB는 모든 프로파일에서 거절한다", () => {
  assertQuarantined(buildGlb({ asset: { version: "2.0" } }), /scene/);
  assertQuarantined(changedGlb((document) => { document.meshes[0].primitives = []; }), /빈 메시/);
  assertQuarantined(changedGlb((document) => { delete document.nodes[0].mesh; }), /메시·삼각형/);
});

test("로컬 minY=0이어도 실제 월드 Y=100m이면 접지 판정을 거절한다", () => {
  const buffer = changedGlb((document) => { document.nodes[0].translation = [0, 100, 0]; });
  const { metrics } = extractGlbMetrics(buffer);
  assert.equal(metrics.geometryValidation.status, "passed");
  assert.equal(metrics.worldBounds.min[1], 100);
  assert.equal(metrics.worldBounds.max[1], 101);
  assert.equal(metrics.groundedY0, false);
  assert.equal(metrics.heightMeters, 1);
  for (const profile of Object.values(evaluateGlbforgeProfiles(metrics))) {
    assert.equal(profile.pass, false);
    assert.match(profile.violations.join("; "), /월드 좌표 Y=0/);
    assert.equal(profile.cliExecuted, false);
  }
});

test("부모 TRS·column-major matrix·quaternion과 실제 인스턴스 개수를 반영한다", () => {
  const nested = extractGlbMetrics(changedGlb((document) => {
    document.nodes = [{ translation: [0, 2, 0], scale: [1, 2, 1], children: [1] }, { mesh: 0, translation: [0, -1, 0] }];
  })).metrics;
  assert.equal(nested.groundedY0, true);
  assert.equal(nested.heightMeters, 2);

  const matrix = extractGlbMetrics(changedGlb((document) => {
    document.nodes[0].matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 100, 0, 1];
  })).metrics;
  assert.equal(matrix.worldBounds.min[1], 100);

  const rotated = extractGlbMetrics(changedGlb((document) => {
    document.nodes[0].rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
    document.nodes[0].translation = [0, 0.5, 0];
  })).metrics;
  assert.equal(rotated.groundedY0, true);
  assert.ok(Math.abs(rotated.worldBounds.min[1]) < 1e-10);
  assert.equal(rotated.heightMeters, 1);

  const instanced = extractGlbMetrics(changedGlb((document) => {
    document.nodes.push({ mesh: 0, translation: [2, 0, 0] }, { mesh: 0, translation: [0, 100, 0] });
    document.scenes[0].nodes = [0, 1];
  })).metrics;
  assert.equal(instanced.meshInstances, 2);
  assert.equal(instanced.triangles, 2);
  assert.equal(instanced.drawCalls, 2);
  assert.equal(instanced.worldBounds.max[0], 2.5);
  assert.equal(instanced.worldBounds.max[1], 1, "선택되지 않은 node는 실제 렌더 범위에 포함하지 않는다");
});

test("미사용 바닥 정점으로 공중에 떠 있는 삼각형을 접지 처리할 수 없다", () => {
  const floating = changedGlb((document) => {
    const binary = Buffer.alloc(60);
    [0, 0, 0, -0.5, 100, -0.5, 0.5, 100, 0.5, -0.5, 101, 0.5].forEach((value, index) => binary.writeFloatLE(value, index * 4));
    [1, 2, 3].forEach((value, index) => binary.writeUInt32LE(value, 48 + index * 4));
    Object.assign(document.accessors[0], { count: 4, min: [-0.5, 0, -0.5], max: [0.5, 101, 0.5] });
    document.bufferViews[0].byteLength = 48; document.bufferViews[1].byteOffset = 48; document.buffers[0].byteLength = 60;
    return binary;
  });
  const { metrics } = extractGlbMetrics(floating);
  assert.equal(metrics.worldBounds.min[1], 100);
  assert.equal(metrics.groundedY0, false);
});

test("실제 stride와 KHR_mesh_quantization 정규화 값을 해석한다", () => {
  const interleaved = changedGlb((document, original) => {
    const binary = Buffer.alloc(60);
    for (let vertex = 0; vertex < 3; vertex += 1) original.copy(binary, vertex * 16, vertex * 12, vertex * 12 + 12);
    original.copy(binary, 48, 36, 48);
    Object.assign(document.bufferViews[0], { byteLength: 48, byteStride: 16 }); document.bufferViews[1].byteOffset = 48; document.buffers[0].byteLength = 60;
    return binary;
  });
  assert.equal(extractGlbMetrics(interleaved).metrics.geometryValidation.status, "passed");
  const quantized = changedGlb((document) => {
    const binary = Buffer.alloc(32);
    [-32767, 0, -32767, 32767, 0, 32767, -32767, 32767, 32767].forEach((value, index) => binary.writeInt16LE(value, index * 2));
    [0, 1, 2].forEach((value, index) => binary.writeUInt32LE(value, 20 + index * 4));
    Object.assign(document.accessors[0], { componentType: 5122, normalized: true, min: [-32767, 0, -32767], max: [32767, 32767, 32767] });
    document.bufferViews[0].byteLength = 18; document.bufferViews[1].byteOffset = 20; document.buffers[0].byteLength = 32;
    document.extensionsRequired = ["KHR_mesh_quantization"]; document.nodes[0].scale = [2, 3, 4];
    return binary;
  });
  const { metrics } = extractGlbMetrics(quantized);
  assert.equal(metrics.geometryValidation.status, "passed");
  assert.deepEqual(metrics.worldBounds, { min: [-2, 0, -4], max: [2, 3, 4] });
});

test("거짓 min/max·실제 NaN·범위 밖 인덱스·0면적·scene 순환을 차단한다", () => {
  assertQuarantined(changedGlb((document) => { document.accessors[0].max[1] = 999; }), /정점과 불일치/);
  assertQuarantined(changedGlb((_document, binary) => { binary.writeFloatLE(NaN, 4); }), /NaN/);
  assertQuarantined(changedGlb((_document, binary) => { binary.writeUInt32LE(9, 36); }), /POSITION 범위/);
  assertQuarantined(changedGlb((document) => { document.nodes[0].scale = [1, 0, 0]; }), /면적이 0/);
  assertQuarantined(changedGlb((document) => { document.nodes[0].children = [0]; }), /순환/);
  assertQuarantined(changedGlb((document) => { document.accessors[0].count = 2_000_001; }), /한도/);
});

test("모든 선언 attribute의 참조·형식·count·실제 byte 범위를 검사한다", () => {
  for (const semantic of ["NORMAL", "TANGENT", "TEXCOORD_0", "COLOR_0", "JOINTS_0", "WEIGHTS_0", "_CUSTOM"]) {
    assertQuarantined(changedGlb((document) => { document.meshes[0].primitives[0].attributes[semantic] = 999; }), /accessor.*참조 범위/);
  }
  const extraNormal = (change) => changedGlb((document, binary) => {
    document.accessors.push({ ...document.accessors[0] });
    document.meshes[0].primitives[0].attributes.NORMAL = 2;
    change(document.accessors[2]);
    return binary;
  });
  assertQuarantined(extraNormal((accessor) => { accessor.count = 2; }), /count가 불일치/);
  assertQuarantined(extraNormal((accessor) => { accessor.type = "VEC2"; }), /조합이 올바르지/);
  assertQuarantined(extraNormal((accessor) => { accessor.byteOffset = 128; }), /실제 bufferView 범위/);
  assertQuarantined(extraNormal((accessor) => { accessor.bufferView = 999; }), /bufferView가 없습니다/);
  assertQuarantined(changedGlb((document) => { document.meshes[0].primitives[0].attributes.TEXCOORD_0 = 0; }), /조합이 올바르지/);
});

test("같은 accessor alias는 한 번만 디코딩하며 정점 메모리와 attribute 수를 제한한다", () => {
  const aliases = (count, attributes, shared) => changedGlb((document, original) => {
    const binary = Buffer.alloc(count * 12 + 12);
    original.copy(binary, 0, 0, 36); original.copy(binary, count * 12, 36, 48);
    document.accessors[0].count = count;
    document.bufferViews[0].byteLength = count * 12;
    document.bufferViews[1].byteOffset = count * 12;
    document.buffers[0].byteLength = binary.length;
    for (let index = 0; index < attributes; index += 1) {
      const accessorIndex = shared ? 0 : document.accessors.push({ ...document.accessors[0] }) - 1;
      document.meshes[0].primitives[0].attributes[`_AUDIT_${index}`] = accessorIndex;
    }
    return binary;
  });
  const { metrics } = extractGlbMetrics(aliases(40_000, 32, true));
  assert.equal(metrics.geometryValidation.status, "passed");
  assert.equal(metrics.geometryValidation.decodedAccessorBytes, 40_000 * 3 * 8 + 3 * 8);
  assertQuarantined(aliases(40_000, 64, true), /attribute 개수 한도/);
  assertQuarantined(aliases(200_000, 20, false), /디코딩 메모리 한도/);
  assertQuarantined(changedGlb((document) => {
    document.accessors.push({ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" });
    document.meshes[0].primitives[0].attributes.NORMAL = 2;
    document.meshes[0].primitives.push({ attributes: { POSITION: 2 }, indices: 1 });
  }), /POSITION.min/);
});

function texturedGlb(change) {
  return changedGlb((document, binary) => {
    const uv = Buffer.alloc(24), png = makePngHeader(1, 1);
    [0, 0, 1, 0, 0, 1].forEach((value, index) => uv.writeFloatLE(value, index * 4));
    document.bufferViews.push({ buffer: 0, byteOffset: binary.length, byteLength: uv.length }, { buffer: 0, byteOffset: binary.length + uv.length, byteLength: png.length });
    document.accessors.push({ bufferView: 2, componentType: 5126, count: 3, type: "VEC2" });
    document.meshes[0].primitives[0].attributes.TEXCOORD_0 = 2;
    document.materials[0].pbrMetallicRoughness = { baseColorTexture: { index: 0 } };
    document.textures = [{ source: 0 }]; document.images = [{ bufferView: 3, mimeType: "image/png" }];
    document.buffers[0].byteLength = binary.length + uv.length + png.length;
    change(document);
    return Buffer.concat([binary, uv, png]);
  });
}

test("material에서 texture·sampler·image·bufferView로 이어지는 참조를 검사한다", () => {
  assertQuarantined(changedGlb((document) => { document.meshes[0].primitives[0].material = 999; }), /primitive.material/);
  assertQuarantined(texturedGlb((document) => { document.materials[0].pbrMetallicRoughness.baseColorTexture.index = 999; }), /texture.*참조 범위/);
  assertQuarantined(texturedGlb((document) => { document.textures[0].source = 999; }), /image.*참조 범위/);
  assertQuarantined(texturedGlb((document) => { document.textures[0].sampler = 999; }), /texture.sampler/);
  assertQuarantined(texturedGlb((document) => { document.images[0].bufferView = 999; }), /image.bufferView/);
  assertQuarantined(texturedGlb((document) => { document.bufferViews[3].byteLength = 999; }), /실제 BIN 범위/);
  assertQuarantined(texturedGlb((document) => { document.materials[0].pbrMetallicRoughness.baseColorTexture.texCoord = 1; }), /대응하는 TEXCOORD/);
  assert.equal(extractGlbMetrics(texturedGlb(() => {})).metrics.geometryValidation.status, "passed");
});

test("실제 Three GLTFLoader가 거절하는 잘못된 attribute/material을 팩 검사도 거절한다", async () => {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const load = (bytes) => new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
  const normal = await load(triangle());
  assert.equal(normal.scene.children.length, 1);
  const malformed = [
    changedGlb((document) => { document.meshes[0].primitives[0].attributes.NORMAL = 999; }),
    changedGlb((document) => { document.meshes[0].primitives[0].attributes.TEXCOORD_0 = 999; }),
    changedGlb((document) => { document.meshes[0].primitives[0].material = 999; }),
  ];
  for (const bytes of malformed) {
    await assert.rejects(load(bytes), Error);
    assertQuarantined(bytes, /참조 범위/);
  }
});

test("해석하지 않은 압축·sparse·skin·morph·animation은 실행 완료로 꾸미지 않는다", () => {
  assertQuarantined(changedGlb((document) => { document.bufferViews[0].extensions = { EXT_meshopt_compression: {} }; }), /실제 디코더/);
  assertQuarantined(changedGlb((document) => { document.accessors[0].sparse = {}; }), /sparse/);
  assertQuarantined(changedGlb((document) => { document.nodes[0].skin = 0; }), /스킨 변형/);
  assertQuarantined(changedGlb((document) => { document.meshes[0].primitives[0].targets = [{ POSITION: 0 }]; }), /morph/);
  assertQuarantined(changedGlb((document) => { document.animations = [{ channels: [], samplers: [] }]; }), /animation/);
});

test("누락·NaN·음수·빈 메트릭은 예산 프로파일을 통과하지 않는다", () => {
  const { metrics } = extractGlbMetrics(triangle());
  for (const patch of [{ triangles: 0 }, { triangles: NaN }, { bytes: -1 }, { estimatedGpuVramBytes: undefined }, { geometryValidation: undefined }]) {
    for (const profile of Object.values(evaluateGlbforgeProfiles({ ...metrics, ...patch }))) assert.equal(profile.pass, false);
  }
});

function updateIndex(fixture) {
  fs.writeFileSync(path.join(fixture.packDir, "pack-index.json"), JSON.stringify(fixture.index));
}

function assertPackQuarantine(fixture, pattern) {
  const outManifest = path.join(fixture.packDir, "candidate.json");
  const result = verifyPackDirectory({ packDir: fixture.packDir, outManifest });
  assert.equal(result.ok, false);
  assert.equal(result.manifest, null);
  assert.equal(result.verifiedAssets, 0);
  assert.equal(result.quarantinedAssets.length, 1);
  assert.match(result.violations.join("; "), pattern);
  assert.equal(fs.existsSync(outManifest), false);
}

test("증빙 없는 유료 권리·task·Blender 기본값은 공개 후보를 만들지 않는다", () => {
  for (const field of ["provider", "providerModel", "providerTaskId", "licenseClass", "generationEvidence", "rightsEvidence", "blenderPostprocessEvidence"]) {
    withTempDir((directory) => {
      const fixture = createValidPackFixture(directory, { assetOverrides: { [field]: undefined, blenderPostprocess: { groundingZ0: true, delightAlbedo: true } } });
      assertPackQuarantine(fixture, /필요|필수/);
    });
  }
  withTempDir((directory) => {
    assertPackQuarantine(createValidPackFixture(directory, { assetOverrides: { providerTaskId: "offline-fixture" } }), /실제 providerTaskId/);
  });
});

test("asset의 상업 이용 선언이 거짓 권리 증빙을 덮어쓸 수 없다", () => {
  for (const patch of [{ commercialUse: false }, { redistributionAllowed: false }, { inputRightsConfirmed: false }, { paidPlanAtGeneration: false }, { accountPlan: "free" }, { status: "pending" }, { reviewedBy: "" }, { glbSha256: "0".repeat(64) }, { providerTaskId: "different-task" }]) {
    withTempDir((directory) => {
      const fixture = createValidPackFixture(directory, { assetOverrides: { commercialUse: true } });
      fixture.index.assets[0].rightsEvidence = writeEvidence(fixture.packDir, "rights", { ...fixture.reports.rights, ...patch });
      updateIndex(fixture);
      assertPackQuarantine(fixture, /rightsEvidence/);
    });
  }
});

test("위조된 증빙 해시·취소된 생성·누락 실행·토폴로지 결함·렌더 변조를 격리한다", () => {
  const changes = [
    (fixture) => { fixture.index.assets[0].rightsEvidence.sha256 = "0".repeat(64); },
    (fixture) => { fixture.index.assets[0].generationEvidence = writeEvidence(fixture.packDir, "generation", { ...fixture.reports.generation, status: "cancelled" }); },
    (fixture) => { fixture.index.assets[0].blenderPostprocessEvidence = writeEvidence(fixture.packDir, "postprocess", { ...fixture.reports.postprocess, executed: false }); },
    (fixture) => { fixture.reports.postprocess.outputs[0].manifoldGate.nonManifoldEdges = 2; fixture.index.assets[0].blenderPostprocessEvidence = writeEvidence(fixture.packDir, "postprocess", fixture.reports.postprocess); },
    (fixture) => { fixture.reports.postprocess.renders = []; fixture.index.assets[0].blenderPostprocessEvidence = writeEvidence(fixture.packDir, "postprocess", fixture.reports.postprocess); },
    (fixture) => { fs.appendFileSync(path.join(fixture.packDir, "evidence/render.png"), "tampered"); },
  ];
  for (const change of changes) withTempDir((directory) => {
    const fixture = createValidPackFixture(directory); change(fixture); updateIndex(fixture);
    assertPackQuarantine(fixture, /Evidence/);
  });
});

test("해시 연결을 모두 맞춘 20바이트 가짜 원본 GLB도 구조 검사에서 거절한다", () => {
  for (const version of [0, 2]) withTempDir((directory) => {
    const fixture = createValidPackFixture(directory);
    const bytes = Buffer.alloc(20);
    bytes.writeUInt32LE(0x46546c67, 0); bytes.writeUInt32LE(version, 4); bytes.writeUInt32LE(bytes.length, 8);
    fs.writeFileSync(path.join(fixture.packDir, "models/provider-original.glb"), bytes);
    fixture.reports.generation.sourceGlb = { file: "models/provider-original.glb", sha256: sha256Of(bytes) };
    fixture.reports.rights.generatedGlbSha256 = sha256Of(bytes); fixture.reports.postprocess.inputGlbSha256 = sha256Of(bytes);
    for (const [key, report] of [["generationEvidence", "generation"], ["rightsEvidence", "rights"], ["blenderPostprocessEvidence", "postprocess"]]) {
      fixture.index.assets[0][key] = writeEvidence(fixture.packDir, report, fixture.reports[report]);
    }
    updateIndex(fixture); assertPackQuarantine(fixture, /원본 GLB 구조 검증/);
  });
});

function replaceRender(fixture, bytes) {
  fs.writeFileSync(path.join(fixture.packDir, "evidence/render.png"), bytes);
  for (const render of fixture.reports.postprocess.renders) render.sha256 = sha256Of(bytes);
  fixture.index.assets[0].blenderPostprocessEvidence = writeEvidence(fixture.packDir, "postprocess", fixture.reports.postprocess);
  updateIndex(fixture);
}

test("해시가 일치해도 JPEG 4바이트·PNG 헤더·잘린 파일·CRC 오류는 렌더 증빙이 아니다", () => {
  const changes = [
    () => Buffer.from([255, 216, 0, 0]),
    () => Buffer.from([255, 216, 255, 217]),
    () => makePngHeader(1, 1),
    (bytes) => bytes.subarray(0, bytes.length - 12),
    (bytes) => { const invalid = Buffer.from(bytes); invalid[32] ^= 1; return invalid; },
  ];
  for (const change of changes) withTempDir((directory) => {
    const fixture = createValidPackFixture(directory);
    replaceRender(fixture, change(fs.readFileSync(path.join(fixture.packDir, "evidence/render.png"))));
    assertPackQuarantine(fixture, /renderEvidence/);
  });
});

test("PNG chunk·CRC가 완전해도 압축 픽셀을 디코딩할 수 없으면 거절한다", () => {
  withTempDir((directory) => {
    const fixture = createValidPackFixture(directory);
    const bytes = fs.readFileSync(path.join(fixture.packDir, "evidence/render.png"));
    for (let offset = 8; offset < bytes.length;) {
      const length = bytes.readUInt32BE(offset), end = offset + length + 12;
      if (bytes.toString("ascii", offset + 4, offset + 8) === "IDAT") {
        bytes.fill(0, offset + 8, end - 4); bytes.writeUInt32BE(crc32(bytes.subarray(offset + 4, end - 4)), end - 4);
      }
      offset = end;
    }
    replaceRender(fixture, bytes); assertPackQuarantine(fixture, /전체 픽셀 디코딩/);
  });
});

test("PNG/JPEG 실제 픽셀과 치수를 확인하고 과도한 선언 치수는 디코딩 전에 거절한다", () => {
  const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD9U6KKKAP/2Q==", "base64");
  assert.deepEqual(inspectRenderEvidence(jpeg), { format: "image/jpeg", width: 1, height: 1, decoded: true, decoder: "pdfjs-jpeg" });
  const sos = jpeg.indexOf(Buffer.from([255, 218])), scanStart = sos + 2 + jpeg.readUInt16BE(sos + 2);
  const truncatedJpeg = Buffer.concat([jpeg.subarray(0, scanStart + 1), Buffer.from([255, 217])]);
  assert.throws(() => inspectRenderEvidence(truncatedJpeg), /픽셀 디코딩/);
  withTempDir((directory) => {
    const fixture = createValidPackFixture(directory), png = fs.readFileSync(path.join(fixture.packDir, "evidence/render.png"));
    assert.deepEqual(inspectRenderEvidence(png), { format: "image/png", width: 1, height: 1, decoded: true, decoder: "canvaskit-wasm" });
    png.writeUInt32BE(9000, 16); png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
    assert.throws(() => inspectRenderEvidence(png), /치수/);
    replaceRender(fixture, truncatedJpeg); assertPackQuarantine(fixture, /픽셀 디코딩/);
    replaceRender(fixture, jpeg);
    assert.equal(verifyPackDirectory({ packDir: fixture.packDir }).ok, true);
  });
});

test("JPEG SOF component·sampling·메모리 한도는 디코더 프로세스 전에 거절한다", () => {
  const jpegHeader = (count, width = 256, height = 256, sampling = 0x11) => {
    const sof = Buffer.alloc(10 + count * 3);
    sof.writeUInt16BE(0xffc0, 0); sof.writeUInt16BE(8 + count * 3, 2);
    sof[4] = 8; sof.writeUInt16BE(height, 5); sof.writeUInt16BE(width, 7); sof[9] = count;
    for (let index = 0; index < count; index += 1) {
      sof[10 + index * 3] = index + 1; sof[11 + index * 3] = sampling;
    }
    return Buffer.concat([Buffer.from([255, 216]), sof, Buffer.from([255, 218, 0, 8, 1, 1, 0, 0, 63, 0, 255, 217])]);
  };
  for (const bytes of [jpegHeader(16), jpegHeader(255, 16, 16), jpegHeader(1, 256, 256, 0x44), jpegHeader(4, 4096, 4096)]) {
    assert.throws(() => inspectRenderEvidence(bytes), /완전한 PNG\/JPEG/);
  }
  const duplicate = jpegHeader(3); duplicate[15] = duplicate[12];
  assert.throws(() => inspectRenderEvidence(duplicate), /완전한 PNG\/JPEG/);
  const precision = jpegHeader(3); precision[6] = 12;
  assert.throws(() => inspectRenderEvidence(precision), /완전한 PNG\/JPEG/);
  const length = jpegHeader(3); length.writeUInt16BE(16, 4);
  assert.throws(() => inspectRenderEvidence(length), /완전한 PNG\/JPEG/);
});

test("권리·후처리 보고서가 있어도 Y100m 본체와 빈 LOD는 차단한다", () => {
  withTempDir((directory) => {
    assertPackQuarantine(createValidPackFixture(directory, { glbOptions: { translation: [0, 100, 0] } }), /월드 좌표 Y=0/);
  });
  withTempDir((directory) => {
    const fixture = createValidPackFixture(directory);
    fs.writeFileSync(path.join(fixture.packDir, "models/cafe_counter_lod1.glb"), buildGlb({ asset: { version: "2.0" } }));
    assertPackQuarantine(fixture, /\.lod:.*geometry/);
  });
});

test("통과한 팩도 오프라인 일관성 검사와 외부 실행 증빙을 구분한다", () => {
  withTempDir((directory) => {
    const fixture = createValidPackFixture(directory);
    const result = verifyPackDirectory({ packDir: fixture.packDir });
    assert.equal(result.ok, true, result.violations.join("; "));
    const asset = result.manifest.assets[0];
    assert.equal(asset.releaseStatus, "reviewable");
    assert.equal(asset.rightsBom.providerContacted, false);
    assert.equal(asset.blenderPostprocess.executedByVerifier, false);
    assert.equal(asset.blenderPostprocess.groundingZ0, undefined, "후처리 표준을 실제 결과로 복사하지 않는다");
    assert.equal(asset.glbforge["mobile-hero@1"].cliExecuted, false);
    assert.deepEqual(result.manifest.pipeline.toolsExecutedByVerifier, []);
    assert.equal(asset.evidence.method, "offline-file-and-sha256-consistency");
    assert.deepEqual(result.quarantinedAssets, []);
  });
});
