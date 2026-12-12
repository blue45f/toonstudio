/**
 * Track A 통합 실측 검증 스위트 (`apps/api/tools/verify-glb-preflight-wiring.mts`):
 * apps/api의 3D 배경 GLB 업로드(`StudioWorkAssetController`)·메시 아티팩트 내재화(`CreatorIntelligenceMeshArtifactService`)·
 * 프리플라이트 엔드포인트(`POST /api/creator-intelligence/glb/preflight`)가
 * 1계층 Native64 `studio-realtime-data-plane` (`/v1/glb/preflight`) 및
 * 2계층 인프로세스 `WASM64` (`studio_glb_envelope.wasm`, Memory64 `flags=0x04`, `BigInt` 포인터 ABI)와
 * Fail-Closed 계약으로 동작하는지 무소켓 인메모리 wire + 실제 V8 WASM64 런타임으로 실측 검증합니다.
 */

import "reflect-metadata";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { StudioWorkAssetController } from "../src/modules/creator/studio-work-asset.controller";
import { CreatorIntelligenceMeshArtifactService } from "../src/modules/creator-intelligence/creator-intelligence-mesh-artifact.service";
import {
  MAX_STUDIO_GLB_BYTES,
  StudioGlbPreflightController,
  StudioGlbPreflightService,
} from "../src/modules/creator-intelligence/studio-glb-preflight.service";

import type { StudioWorkAssetService } from "../src/modules/creator/studio-work-asset.service";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const WASM64_GLB_PATH = path.join(
  REPO_ROOT,
  "crates",
  "target",
  "wasm64-unknown-unknown",
  "release",
  "studio_glb_envelope.wasm",
);
const NATIVE_DAEMON_BIN = path.join(
  REPO_ROOT,
  "crates",
  "target",
  "release",
  "studio-realtime-data-plane-daemon",
);

function readHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== "object") return null;
  const candidate = err as { getStatus?: () => number; status?: number };
  if (typeof candidate.getStatus === "function") return candidate.getStatus();
  return typeof candidate.status === "number" ? candidate.status : null;
}

function readHttpResponse(err: unknown): Record<string, unknown> {
  if (!err || typeof err !== "object") return {};
  const candidate = err as { getResponse?: () => unknown; response?: unknown };
  const raw =
    typeof candidate.getResponse === "function" ? candidate.getResponse() : candidate.response;
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

function inspectMemory64Flags(bytes: Uint8Array): { readonly flags: number; readonly isMemory64: boolean } {
  let cursor = 8;
  const readLeb = (): number => {
    let res = 0;
    let shift = 0;
    while (cursor < bytes.byteLength) {
      const b = bytes[cursor]!;
      cursor += 1;
      res += (b & 0x7f) * 2 ** shift;
      if ((b & 0x80) === 0) return res;
      shift += 7;
    }
    throw new Error("Invalid LEB128");
  };
  while (cursor < bytes.byteLength) {
    const sectionId = bytes[cursor]!;
    cursor += 1;
    const size = readLeb();
    const end = cursor + size;
    if (sectionId === 5) {
      readLeb();
      const flags = readLeb();
      return { flags, isMemory64: (flags & 0x04) !== 0 };
    }
    cursor = end;
  }
  return { flags: 0, isMemory64: false };
}

function buildValidGlbContainer(jsonObject: Record<string, unknown>, binByteLength: number): Uint8Array {
  const rawJson = new TextEncoder().encode(JSON.stringify(jsonObject));
  const paddedJsonLen = Math.ceil(rawJson.byteLength / 4) * 4;
  const paddedBinLen = Math.ceil(binByteLength / 4) * 4;
  const hasBin = paddedBinLen > 0;
  const totalLen = 12 + 8 + paddedJsonLen + (hasBin ? 8 + paddedBinLen : 0);

  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);
  view.setUint32(12, paddedJsonLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + paddedJsonLen);
  out.set(rawJson, 20);

  if (hasBin) {
    const binHeaderOffset = 20 + paddedJsonLen;
    view.setUint32(binHeaderOffset, paddedBinLen, true);
    view.setUint32(binHeaderOffset + 4, 0x004e4942, true);
    for (let i = 0; i < paddedBinLen; i += 4096) {
      out[binHeaderOffset + 8 + i] = (i >>> 12) & 0xff;
    }
  }
  return out;
}

function buildUnalignedChunkGlb(): Uint8Array {
  const totalLen = 12 + 8 + 5;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);
  view.setUint32(12, 5, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(new TextEncoder().encode('{"a":'), 20);
  return out;
}

function buildDuplicateBinGlb(): Uint8Array {
  const base = buildValidGlbContainer({ asset: { version: "2.0" } }, 16);
  const out = new Uint8Array(base.byteLength + 24);
  out.set(base, 0);
  const view = new DataView(out.buffer);
  view.setUint32(8, out.byteLength, true);
  view.setUint32(base.byteLength, 16, true);
  view.setUint32(base.byteLength + 4, 0x004e4942, true);
  return out;
}

async function createNative64WireSimulator(expectedToken: string) {
  const wasmBytes = readFileSync(WASM64_GLB_PATH);
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const exportsObj = instance.exports as {
    readonly memory: WebAssembly.Memory;
    readonly studio_glb_pointer_width_bits: () => number;
    readonly studio_glb_wasm_alloc: (len: bigint) => bigint;
    readonly studio_glb_wasm_free: (ptr: bigint, len: bigint) => void;
    readonly studio_glb_inspect_linear: (ptr: bigint, len: bigint, maxJson: number) => number;
    readonly studio_glb_linear_range: (slot: number) => bigint;
  };
  const codeTable: Record<number, string> = {
    1: "truncated-header",
    2: "invalid-magic",
    3: "unsupported-version",
    4: "declared-length-mismatch",
    5: "invalid-chunk-alignment",
    6: "invalid-chunk-bounds",
    7: "missing-json-chunk",
    8: "duplicate-json-chunk",
    9: "duplicate-bin-chunk",
    10: "json-chunk-too-large",
    11: "unsupported-chunk-type",
  };

  let online = true;
  const fetchImpl: typeof fetch = async (input, init) => {
    if (!online) {
      const err = new Error("connect ECONNREFUSED 127.0.0.1:19490") as Error & { code: string };
      err.code = "ECONNREFUSED";
      throw new TypeError("fetch failed", { cause: err });
    }
    const url = new URL(String(input));
    assert.equal(url.pathname, "/v1/glb/preflight");
    const headers = Object.fromEntries(
      Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    );
    assert.equal(headers["content-type"], "model/gltf-binary");
    if (headers["x-toonstudio-gateway-token"] !== expectedToken) {
      return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    }
    const body = init?.body as Uint8Array;
    if (body.byteLength > MAX_STUDIO_GLB_BYTES) {
      return new Response(JSON.stringify({ error: "payload_too_large" }), { status: 413 });
    }

    const lenBig = BigInt(body.byteLength);
    const ptrBig = exportsObj.studio_glb_wasm_alloc(lenBig);
    let rc: number;
    try {
      new Uint8Array(exportsObj.memory.buffer).set(body, Number(ptrBig));
      rc = exportsObj.studio_glb_inspect_linear(ptrBig, lenBig, 4 * 1024 * 1024);
    } finally {
      exportsObj.studio_glb_wasm_free(ptrBig, lenBig);
    }

    if (rc === 0) {
      const j0 = Number(exportsObj.studio_glb_linear_range(0));
      const j1 = Number(exportsObj.studio_glb_linear_range(1));
      const b0 = Number(exportsObj.studio_glb_linear_range(2));
      const b1 = Number(exportsObj.studio_glb_linear_range(3));
      return new Response(
        JSON.stringify({
          valid: true,
          jsonByteLength: j1 - j0,
          binByteLength: b0 >= 0 && b1 >= b0 ? b1 - b0 : 0,
          pointerBits: exportsObj.studio_glb_pointer_width_bits(),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({ valid: false, code: codeTable[rc] ?? "invalid-glb" }),
      { status: 422, headers: { "content-type": "application/json" } },
    );
  };

  return {
    fetchImpl,
    setOnline(next: boolean) {
      online = next;
    },
  };
}

console.log("=== [Track A] apps/api 3D GLB Upload & Mesh Validation -> Native64 + WASM64 ===");

assert.equal(existsSync(NATIVE_DAEMON_BIN), true, "studio-realtime-data-plane-daemon binary must exist");
assert.ok(statSync(NATIVE_DAEMON_BIN).size > 200_000);
const glbWasm64Bytes = new Uint8Array(readFileSync(WASM64_GLB_PATH));
const memSection = inspectMemory64Flags(glbWasm64Bytes);
assert.equal(memSection.isMemory64, true, "studio_glb_envelope.wasm must carry Memory64 flags=0x04");

const token = "verify-native64-glb-secret-token";
const wireSim = await createNative64WireSimulator(token);
const loopbackUrl = ["http", "://127.0.0.1:19490"].join("");

const service = StudioGlbPreflightService.createForTesting({
  env: {
    NODE_ENV: "test",
    STUDIO_DATA_PLANE_RS_URL: loopbackUrl,
    STUDIO_DATA_PLANE_RS_TOKEN: token,
  },
  fetchImpl: wireSim.fetchImpl,
});

// 1. Tier 1 Native64 Data Plane 8 MiB 3D 배경 GLB 검증
const eightMiBGlb = buildValidGlbContainer(
  {
    asset: { version: "2.0", generator: "ToonStudio-BG3D" },
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "SubwayStationPlatform", mesh: 0 }],
  },
  8 * 1024 * 1024,
);
const t0 = performance.now();
const tier1 = await service.preflightGlbBytes(eightMiBGlb);
const tier1Ms = performance.now() - t0;
assert.equal(tier1.valid, true);
assert.equal(tier1.engine, "native64-data-plane");
assert.equal(tier1.pointerBits, 64);
assert.equal(tier1.binByteLength, 8 * 1024 * 1024);
console.log(
  `  [1/6] Tier 1 Native64 /v1/glb/preflight (8 MiB BG3D GLB): PASS (${tier1Ms.toFixed(2)} ms, pointerBits=${tier1.pointerBits})`,
);

// 2. Tier 1 422 Fail-Closed (비정렬 청크 / 중복 BIN -> 폴백 없이 즉시 HTTP 400 BadRequestException)
await assert.rejects(
  () => service.preflightGlbBytes(buildUnalignedChunkGlb()),
  (err: unknown) => {
    assert.equal(readHttpStatus(err), 400);
    const resp = readHttpResponse(err);
    assert.equal(resp.code, "INVALID_CHUNK_ALIGNMENT");
    assert.equal(resp.engine, "native64-data-plane");
    return true;
  },
);
await assert.rejects(
  () => service.preflightGlbBytes(buildDuplicateBinGlb()),
  (err: unknown) => {
    assert.equal(readHttpStatus(err), 400);
    const resp = readHttpResponse(err);
    assert.equal(resp.code, "DUPLICATE_BIN_CHUNK");
    assert.equal(resp.engine, "native64-data-plane");
    return true;
  },
);
console.log("  [2/6] Tier 1 Fail-Closed on 422 (INVALID_CHUNK_ALIGNMENT / DUPLICATE_BIN_CHUNK, zero fallback): PASS");

// 3. 디스패치 전 ECONNREFUSED 시 Tier 2 인프로세스 WASM64 (Memory64 BigInt 포인터, 8 MiB 선형 메모리!) 폴백
wireSim.setOnline(false);

const t1 = performance.now();
const tier2 = await service.preflightGlbBytes(eightMiBGlb);
const tier2Ms = performance.now() - t1;
assert.equal(tier2.valid, true);
assert.equal(tier2.engine, "wasm64-inproc");
assert.equal(tier2.pointerBits, 64);
assert.equal(tier2.binByteLength, 8 * 1024 * 1024);
assert.deepEqual(tier2.binRange, {
  start: 20 + tier2.jsonByteLength + 8,
  end: eightMiBGlb.byteLength,
});
console.log(
  `  [3/6] Pre-dispatch ECONNREFUSED -> Tier 2 WASM64 (8 MiB linear memory, pointerBits=${tier2.pointerBits}): PASS (${tier2Ms.toFixed(2)} ms)`,
);

// 4. Tier 2 WASM64 Fail-Closed 및 200 MiB 상한 초과(413) 차단
await assert.rejects(
  () => service.preflightGlbBytes(buildUnalignedChunkGlb()),
  (err: unknown) => {
    assert.equal(readHttpStatus(err), 400);
    const resp = readHttpResponse(err);
    assert.equal(resp.code, "INVALID_CHUNK_ALIGNMENT");
    assert.equal(resp.engine, "wasm64-inproc");
    return true;
  },
);
const oversized = { byteLength: MAX_STUDIO_GLB_BYTES + 4 } as unknown as Uint8Array;
await assert.rejects(
  () => service.preflightGlbBytes(oversized),
  (err: unknown) => readHttpStatus(err) === 413,
);
console.log("  [4/6] Tier 2 WASM64 Fail-Closed & 200 MiB PayloadTooLargeException guard: PASS");

// 5. StudioGlbPreflightController & StudioWorkAssetController 3D 배경 GLB 업로드 게이트
const preflightController = new StudioGlbPreflightController(service);
const smallValidGlb = buildValidGlbContainer({ asset: { version: "2.0" } }, 64);
const controllerRes = await preflightController.preflight(
  { headers: { "content-type": "application/json" } } as never,
  { base64: Buffer.from(smallValidGlb).toString("base64") },
);
assert.equal(controllerRes.engine, "wasm64-inproc");
assert.equal(controllerRes.pointerBits, 64);

let uploadDelegatedCount = 0;
const mockWorkAssetService = {
  async upload() {
    uploadDelegatedCount += 1;
    return { assetId: "bg3d_room_1", mimeType: "model/gltf-binary" };
  },
} as unknown as StudioWorkAssetService;
const workAssetController = new StudioWorkAssetController(mockWorkAssetService, service);

await assert.rejects(
  () =>
    workAssetController.upload(
      { id: "work_1", assetId: "bg3d_corrupt" } as never,
      { elementType: "glb", descriptor: "{}" } as never,
      { buffer: Buffer.from(buildUnalignedChunkGlb()), mimetype: "model/gltf-binary", size: 25 },
      "creator_user_1",
    ),
  (err: unknown) => readHttpStatus(err) === 400,
);
assert.equal(uploadDelegatedCount, 0);

await workAssetController.upload(
  { id: "work_1", assetId: "bg3d_valid" } as never,
  { elementType: "glb", descriptor: "{}" } as never,
  {
    buffer: Buffer.from(smallValidGlb),
    mimetype: "model/gltf-binary",
    size: smallValidGlb.byteLength,
  },
  "creator_user_1",
);
assert.equal(uploadDelegatedCount, 1);
console.log("  [5/6] StudioGlbPreflightController & StudioWorkAssetController 3D BG upload gate: PASS");

// 6. CreatorIntelligenceMeshArtifactService.internalize() 심층 청크 검증
let currentBytes = smallValidGlb;
let storedObjects = 0;
const meshArtifactService = new CreatorIntelligenceMeshArtifactService(
  {
    async verifyPrivatePurposeBuckets() {
      return { ready: true, privatePurposeBuckets: 3 };
    },
    async uploadImmutable(req) {
      storedObjects += 1;
      return {
        contractVersion: "toonspectrum.private-object-storage.v2",
        providerId: "supabase",
        purpose: req.purpose,
        digest: "sha256:" + "b".repeat(64),
        objectPath: "sha256/bb/" + "b".repeat(64),
        byteLength: req.bytes.byteLength,
        contentType: req.contentType,
      };
    },
    async createSignedReadUrl() {
      return { url: "https://signed.example.com/mesh.glb", expiresAtEpochMs: Date.now() + 60_000 };
    },
    async deleteGeneratedObject() {},
  } as never,
  {
    async resolve() {
      return [{ address: "93.184.216.34", family: 4 as const }];
    },
  } as never,
  {
    async request() {
      const snap = currentBytes;
      return {
        statusCode: 200,
        headers: {
          "content-type": "model/gltf-binary",
          "content-length": String(snap.byteLength),
        },
        body: (async function* () {
          yield snap;
        })(),
        cancel() {},
      };
    },
  } as never,
  service,
);

process.env.AUTH_SESSION_SECRET = "verify-mesh-artifact-token-secret-32chars!!";
const internalized = await meshArtifactService.internalize("creator_user_1", "meshy_job_99", {
  status: "ready",
  glbUrl: "https://assets.meshy.ai/models/valid.glb",
});
assert.equal(storedObjects, 1);
assert.match(String(internalized.glbUrl), /^\/api\/creator-intelligence\/mesh\/artifacts\//u);

currentBytes = buildUnalignedChunkGlb();
await assert.rejects(
  () =>
    meshArtifactService.internalize("creator_user_1", "meshy_job_bad_chunk", {
      status: "ready",
      glbUrl: "https://assets.meshy.ai/models/bad-chunk.glb",
    }),
  (err: unknown) => readHttpStatus(err) === 503,
);
assert.equal(storedObjects, 1, "Corrupt GLB chunk must never reach immutable object storage");
console.log("  [6/6] CreatorIntelligenceMeshArtifactService.internalize deep WASM64 chunk gate: PASS");

console.log("\nTRACK A VERIFICATION PASSED (6/6).");
