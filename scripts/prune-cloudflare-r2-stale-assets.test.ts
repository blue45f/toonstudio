import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CONFIRM_PRUNE_FLAG,
  DEFAULT_LIVE_BASE_URL,
  R2_PROTECTED_PREFIXES,
  buildProtectionReasonsForKey,
  collectDistReferences,
  collectLiveReferences,
  extractAssetReferencesFromText,
  extractViteManifestReferences,
  parsePruneCliArgs,
  planR2StaleAssetPrune,
  pruneCloudflareR2StaleAssets,
  type ProtectionReferenceSet,
} from "./prune-cloudflare-r2-stale-assets.mts";

import type { R2RemoteObject, RequestPacer } from "./sync-cloudflare-r2-assets.mts";

const temporaryDirectories: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-r2-gc-"));
  temporaryDirectories.push(dir);
  return dir;
}

function writeFixture(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

function emptyRefs(overrides: Partial<ProtectionReferenceSet> = {}): ProtectionReferenceSet {
  return {
    publicFiles: new Set(),
    liveManifestRefs: new Set(),
    liveHtmlRefs: new Set(),
    liveChunkRefs: new Set(),
    liveChunksScanned: 0,
    distManifestRefs: new Set(),
    distHtmlRefs: new Set(),
    distChunkRefs: new Set(),
    distChunksScanned: 0,
    keepKeys: new Set(),
    keepPrefixes: [],
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  while (temporaryDirectories.length > 0) {
    const dir = temporaryDirectories.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("R2 미참조·퇴역 객체 GC CLI 가드레일", () => {
  it("기본은 dry-run이고 --execute 단독 실행 및 모순 플래그를 fail-closed로 거부한다", () => {
    expect(parsePruneCliArgs([]).mode).toBe("dry-run");
    expect(parsePruneCliArgs(["--execute", CONFIRM_PRUNE_FLAG]).mode).toBe("execute");
    expect(() => parsePruneCliArgs(["--execute"])).toThrow(CONFIRM_PRUNE_FLAG);
    expect(() => parsePruneCliArgs([CONFIRM_PRUNE_FLAG])).toThrow("--execute");
    expect(() => parsePruneCliArgs(["--dry-run", "--execute", CONFIRM_PRUNE_FLAG])).toThrow("동시에 지정");
    expect(() => parsePruneCliArgs(["--skip-live-manifest"])).toThrow("--dist");
    expect(() => parsePruneCliArgs(["--max-delete-ratio", "0"])).toThrow("0 초과 1 이하");
    expect(() => parsePruneCliArgs(["--max-delete-ratio", "1.5"])).toThrow("0 초과 1 이하");
    expect(() => parsePruneCliArgs(["--live-base-url", "http://www.toonstudio.cloud"])).toThrow("HTTPS");
    expect(() => parsePruneCliArgs(["--live-base-url", "https://demo.onrender.com"])).toThrow("퇴역 호스트");
  });
});

describe("R2 GC 절대 보호 집합 판정", () => {
  it("현역 public, R2 전용 접두사, 라이브 manifest·HTML·청크, 사이드카, keep 인자를 절대 삭제하지 않는다", () => {
    const refs = emptyRefs({
      publicFiles: new Set(["assets/3d/chair.glb", "brand/hero.webp"]),
      liveManifestRefs: new Set([
        "assets/opencascade.wasm-DEAxFiks.wasm",
        "assets/whisper-base-decoder-merged-q8-BlZ6Mh2g.onnx",
        "assets/ort-wasm-simd-threaded.jsep-Dt5UNR3U.wasm",
      ]),
      liveHtmlRefs: new Set(["assets/entry-abc123.js"]),
      liveChunkRefs: new Set(["assets/tag2pix-keep123.onnx"]),
      distManifestRefs: new Set(["assets/ort-wasm-simd-threaded.asyncify-AkdHdxrx.wasm"]),
      keepKeys: new Set(["assets/manual-keep.bin"]),
      keepPrefixes: ["assets/archive/"],
    });

    const remote = new Map<string, R2RemoteObject>([
      ["assets/3d/chair.glb", { size: 100, etag: "a".repeat(32) }],
      ["brand/hero.webp", { size: 100, etag: "a".repeat(32) }],
      ["assets/studio/bundle-v2/manifest.json", { size: 100, etag: "a".repeat(32) }],
      ["assets/studio/wasm-cas/abc.wasm", { size: 100, etag: "a".repeat(32) }],
      ["assets/search/catalog-range-manifest.json", { size: 100, etag: "a".repeat(32) }],
      ["assets/virtual-studio/purchased-materials-v1/plasticine/maps/test.png", { size: 100, etag: "a".repeat(32) }],
      ["turbo-cache/task-123.tar.zst", { size: 100, etag: "a".repeat(32) }],
      ["assets/opencascade.wasm-DEAxFiks.wasm", { size: 100, etag: "a".repeat(32) }],
      ["assets/opencascade.wasm-DEAxFiks.wasm.br", { size: 80, etag: "a".repeat(32) }],
      ["assets/whisper-base-decoder-merged-q8-BlZ6Mh2g.onnx", { size: 100, etag: "a".repeat(32) }],
      ["assets/ort-wasm-simd-threaded.jsep-Dt5UNR3U.wasm", { size: 100, etag: "a".repeat(32) }],
      ["assets/ort-wasm-simd-threaded.asyncify-AkdHdxrx.wasm", { size: 100, etag: "a".repeat(32) }],
      ["assets/tag2pix-keep123.onnx", { size: 100, etag: "a".repeat(32) }],
      ["assets/entry-abc123.js", { size: 100, etag: "a".repeat(32) }],
      ["assets/manual-keep.bin", { size: 100, etag: "a".repeat(32) }],
      ["assets/archive/old-pack.glb", { size: 100, etag: "a".repeat(32) }],
      ["assets/tag2pix-stale999.onnx", { size: 200, etag: "b".repeat(32) }],
      ["assets/opencascade.wasm-oldhash.wasm", { size: 200, etag: "b".repeat(32) }],
    ]);

    const plan = planR2StaleAssetPrune(remote, refs, { mode: "dry-run", maxDeleteRatio: 0.5 });

    expect(plan.candidates.map((item) => item.key)).toEqual([
      "assets/opencascade.wasm-oldhash.wasm",
      "assets/tag2pix-stale999.onnx",
    ]);
    expect(plan.protectedCount).toBe(16);
    expect(plan.protectedReasonCounts["public-file"]).toBe(2);
    expect(plan.protectedReasonCounts["r2-protected-prefix"]).toBe(5);
    expect(plan.protectedReasonCounts["live-manifest"]).toBe(3);
    expect(plan.protectedReasonCounts["manifest-sidecar"]).toBe(1);
    expect(plan.protectedReasonCounts["live-chunk"]).toBe(1);
    expect(plan.protectedReasonCounts["dist-manifest"]).toBe(1);
    expect(plan.protectedReasonCounts["keep-key"]).toBe(1);
    expect(plan.protectedReasonCounts["keep-prefix"]).toBe(1);
    for (const prefix of R2_PROTECTED_PREFIXES) {
      expect(plan.protectedPrefixDeleteCounts[prefix]).toBe(0);
    }
    expect(
      buildProtectionReasonsForKey(
        "assets/virtual-studio/purchased-materials-v1/plasticine/maps/test.png",
        refs,
      ),
    ).toContain("r2-protected-prefix");
    expect(buildProtectionReasonsForKey("assets/opencascade.wasm-DEAxFiks.wasm.gz", refs)).toContain("manifest-sidecar");
  });

  it("manifest와 dist 청크에서 경로 및 bare 대용량 파일명을 모두 추출한다", () => {
    const manifest = {
      "src/onnx.ts": {
        file: "assets/studio-onnx-tag2pix-ABC.js",
        css: ["assets/onnx-DEF.css"],
        assets: ["assets/whisper-base-decoder-merged-q8-XYZ.onnx"],
      },
    };
    const parsed = extractViteManifestReferences(manifest);
    expect(parsed.refs).toContain("assets/studio-onnx-tag2pix-ABC.js");
    expect(parsed.refs).toContain("assets/onnx-DEF.css");
    expect(parsed.refs).toContain("assets/whisper-base-decoder-merged-q8-XYZ.onnx");
    expect(parsed.targetedChunkFiles).toEqual(["assets/studio-onnx-tag2pix-ABC.js"]);

    const textRefs = extractAssetReferencesFromText(
      'new URL("opencascade.wasm-HASH1.wasm", import.meta.url); fetch("/assets/tag2pix-HASH2.onnx"); const x="ort-wasm-simd-threaded.jsep-HASH3.wasm";',
    );
    expect(textRefs).toContain("assets/opencascade.wasm-HASH1.wasm");
    expect(textRefs).toContain("assets/tag2pix-HASH2.onnx");
    expect(textRefs).toContain("assets/ort-wasm-simd-threaded.jsep-HASH3.wasm");

    const dist = makeTempDir();
    writeFixture(join(dist, ".vite/manifest.json"), JSON.stringify(manifest));
    writeFixture(join(dist, "index.html"), '<script src="/assets/index-AAA.js"></script>');
    writeFixture(join(dist, "assets/studio-onnx-tag2pix-ABC.js"), 'const m="tag2pix-LOCAL1.onnx";');
    const scanned = collectDistReferences(dist);
    expect(scanned.distManifestRefs).toContain("assets/whisper-base-decoder-merged-q8-XYZ.onnx");
    expect(scanned.distHtmlRefs).toContain("assets/index-AAA.js");
    expect(scanned.distChunkRefs).toContain("assets/tag2pix-LOCAL1.onnx");
    expect(scanned.distChunksScanned).toBe(1);
  });
});

describe("R2 GC 실행·안전 상한·fail-closed·pacer 검증", () => {
  it("라이브 manifest 조회 실패 시 즉시 중단해 DELETE를 보내지 않는다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "secret-token-fixture");
    const fetchMock = vi.fn(async () => new Response("error", { status: 503 }));
    await expect(collectLiveReferences(DEFAULT_LIVE_BASE_URL, fetchMock)).rejects.toThrow("HTTP 503");

    const args = parsePruneCliArgs(["--execute", CONFIRM_PRUNE_FLAG]);
    await expect(
      pruneCloudflareR2StaleAssets(args, {
        fetchImpl: fetchMock,
        listPublicFilesImpl: () => new Set(["assets/3d/keep.glb"]),
        listObjectsImpl: async () => new Map([["assets/old.onnx", { size: 10, etag: "a".repeat(32) }]]),
      }),
    ).rejects.toThrow("라이브 manifest 조회에 실패");
  });

  it("dry-run은 DELETE를 0회 호출하고 JSON 리포트를 저장하며 토큰을 출력하지 않는다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "b".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "never-log-this-secret");
    const dir = makeTempDir();
    const reportPath = join(dir, "gc-report.json");
    const methods: string[] = [];

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      methods.push(`${init?.method ?? "GET"} ${target}`);
      if (target.endsWith("/.vite/manifest.json")) {
        return Response.json({
          entry: {
            file: "assets/opencascade.wasm-LIVE1.wasm",
          },
          onnx: {
            file: "assets/studio-onnx-runtime-LIVE2.js",
          },
        });
      }
      if (target === `${DEFAULT_LIVE_BASE_URL}/`) {
        return new Response('<script src="/assets/index-123.js"></script>', {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      if (target.endsWith("/assets/studio-onnx-runtime-LIVE2.js")) {
        return new Response('const model = "tag2pix-REF1.onnx";', { status: 200 });
      }
      return new Response("unexpected", { status: 404 });
    });

    const args = parsePruneCliArgs(["--dry-run", "--report", reportPath]);
    const report = await pruneCloudflareR2StaleAssets(args, {
      fetchImpl: fetchMock,
      listPublicFilesImpl: () => new Set(["assets/3d/live.glb"]),
      listObjectsImpl: async () => new Map([
        ["assets/3d/live.glb", { size: 500, etag: "a".repeat(32) }],
        ["assets/studio/bundle-v2/manifest.json", { size: 500, etag: "a".repeat(32) }],
        ["assets/opencascade.wasm-LIVE1.wasm", { size: 500, etag: "a".repeat(32) }],
        ["assets/tag2pix-REF1.onnx", { size: 500, etag: "a".repeat(32) }],
        ["assets/tag2pix-OLD1.onnx", { size: 200, etag: "b".repeat(32) }],
      ]),
    });

    expect(methods.some((entry) => entry.startsWith("DELETE "))).toBe(false);
    expect(report.mode).toBe("dry-run");
    expect(report.candidateKeys).toEqual(["assets/tag2pix-OLD1.onnx"]);
    expect(report.protectedCount).toBe(4);
    expect(report.protectedPrefixDeleteCounts["assets/studio/bundle-v2/"]).toBe(0);

    const saved = readFileSync(reportPath, "utf8");
    expect(saved).not.toContain("never-log-this-secret");
    expect(JSON.parse(saved).candidateKeys).toEqual(["assets/tag2pix-OLD1.onnx"]);
  });

  it("max-delete-ratio 또는 max-delete-count 초과 시 execute 모드에서 DELETE 전에 차단한다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "c".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "ratio-token-fixture");
    const deleteCalls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (init?.method === "DELETE") {
        deleteCalls.push(target);
        return new Response(null, { status: 200 });
      }
      if (target.endsWith("/.vite/manifest.json")) {
        return Response.json({ entry: { file: "assets/live.js" } });
      }
      return new Response("<html></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    });

    const args = parsePruneCliArgs(["--execute", CONFIRM_PRUNE_FLAG, "--max-delete-ratio", "0.5"]);
    await expect(
      pruneCloudflareR2StaleAssets(args, {
        fetchImpl: fetchMock,
        listPublicFilesImpl: () => new Set(["assets/keep.glb"]),
        listObjectsImpl: async () => new Map([
          ["assets/keep.glb", { size: 500, etag: "a".repeat(32) }],
          ["assets/stale.onnx", { size: 500, etag: "b".repeat(32) }],
        ]),
      }),
    ).rejects.toThrow("안전 상한");
    expect(deleteCalls).toEqual([]);

    const countArgs = parsePruneCliArgs([
      "--execute",
      CONFIRM_PRUNE_FLAG,
      "--max-delete-ratio",
      "1",
      "--max-delete-count",
      "1",
    ]);
    await expect(
      pruneCloudflareR2StaleAssets(countArgs, {
        fetchImpl: fetchMock,
        listPublicFilesImpl: () => new Set(["assets/keep.glb"]),
        listObjectsImpl: async () => new Map([
          ["assets/keep.glb", { size: 900, etag: "a".repeat(32) }],
          ["assets/stale-1.onnx", { size: 40, etag: "b".repeat(32) }],
          ["assets/stale-2.onnx", { size: 40, etag: "c".repeat(32) }],
        ]),
      }),
    ).rejects.toThrow("상한(1건)을 초과");
    expect(deleteCalls).toEqual([]);
  });

  it("execute + 확인 플래그에서는 DELETE pacer를 거치고 429 시 pause 후 재시도한다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "d".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "execute-token-fixture");
    const waitCalls: number[] = [];
    const pauseCalls: number[] = [];
    const pacer: RequestPacer = {
      wait: vi.fn(async () => {
        waitCalls.push(waitCalls.length);
      }),
      pause: vi.fn((ms: number) => {
        pauseCalls.push(ms);
      }),
    };

    const deleteAttempts = new Map<string, number>();
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (init?.method === "DELETE") {
        const count = (deleteAttempts.get(target) ?? 0) + 1;
        deleteAttempts.set(target, count);
        if (target.endsWith("/stale-a.onnx") && count === 1) {
          return new Response(null, { status: 429, headers: { "retry-after": "1" } });
        }
        return new Response(null, { status: 200 });
      }
      if (target.endsWith("/.vite/manifest.json")) {
        return Response.json({ entry: { file: "assets/live.js" } });
      }
      return new Response("<html></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    });

    const args = parsePruneCliArgs(["--execute", CONFIRM_PRUNE_FLAG]);
    const report = await pruneCloudflareR2StaleAssets(args, {
      fetchImpl: fetchMock,
      deletePacer: pacer,
      networkRetryBaseMs: 0,
      listPublicFilesImpl: () => new Set(["assets/keep.glb"]),
      listObjectsImpl: async () => new Map([
        ["assets/keep.glb", { size: 1_000, etag: "a".repeat(32) }],
        ["assets/stale-a.onnx", { size: 100, etag: "b".repeat(32) }],
        ["assets/stale-b.onnx", { size: 100, etag: "c".repeat(32) }],
      ]),
    });

    expect(report.mode).toBe("execute");
    expect(report.deletedKeys).toEqual(["assets/stale-a.onnx", "assets/stale-b.onnx"]);
    expect(report.failedKeys).toEqual([]);
    expect(report.actionsPerformed).toContain("DeleteObject");
    expect(waitCalls).toHaveLength(3);
    expect(pauseCalls).toEqual([1_000]);
  });
});
