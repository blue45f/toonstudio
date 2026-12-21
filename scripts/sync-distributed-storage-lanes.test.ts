import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  B2_FREE_HARD_CAP_BYTES,
  assertB2StorageHardCap,
  buildDistributedStoragePlan,
  classifyAssetStorageLane,
  encodeS3CanonicalPath,
  executeB2LaneUpload,
  isRedundantI18nNamespaceKey,
  parseCliArgs,
  putObjectToB2S3,
  signAwsV4Request,
  validateB2ConfigFromEnv,
} from "./sync-distributed-storage-lanes.mts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-lanes-"));
  tempDirs.push(dir);
  return dir;
}

function writeSizedFile(root: string, rel: string, content: string | number): void {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  if (typeof content === "number") {
    writeFileSync(full, "");
    truncateSync(full, content);
  } else {
    writeFileSync(full, content, "utf8");
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("sync-distributed-storage-lanes planner", () => {
  it("classifies files across the 5 lanes while locking private and bundle-v2 paths to r2-primary", () => {
    const sha = "a".repeat(64);
    expect(classifyAssetStorageLane(`assets/studio/bundle-v2/${sha}.glb`, 1024)).toBe("r2-primary");
    expect(classifyAssetStorageLane(`assets/studio/wasm-cas/${sha}.wasm`, 1024)).toBe("r2-primary");
    expect(classifyAssetStorageLane("assets/search/catalog-range-manifest.json", 512)).toBe("r2-primary");
    expect(classifyAssetStorageLane("assets/tag2pix-B03WmUfQ.onnx", 79_000_000)).toBe("open-cdn-origin");
    expect(classifyAssetStorageLane("assets/opencascade.wasm-build.wasm", 30_000_000)).toBe("open-cdn-origin");
    expect(classifyAssetStorageLane("brand/toonstudio-product-tour.mp4", 35_000_000)).toBe("b2-origin");
    expect(classifyAssetStorageLane("brand/hero.webp", 24_000)).toBe("imagekit-origin");
    expect(classifyAssetStorageLane("assets/index-abc.js", 50_000)).toBe("static-assets");
  });

  it("excludes redundant i18n namespace JSONs while keeping single-locale bundles and deduplicating roots", () => {
    expect(isRedundantI18nNamespaceKey("i18n/app/common/ko.json")).toBe(true);
    expect(isRedundantI18nNamespaceKey("i18n/studio/brush/en.json")).toBe(true);
    expect(isRedundantI18nNamespaceKey("i18n/admin/users/ja.json")).toBe(true);
    expect(isRedundantI18nNamespaceKey("i18n/app/ko.json")).toBe(false);
    expect(isRedundantI18nNamespaceKey("i18n/studio/ko.json")).toBe(false);

    const dist = makeTempDir();
    const pub = makeTempDir();
    writeSizedFile(dist, "i18n/app/ko.json", '{"hello":"안녕"}');
    writeSizedFile(dist, "i18n/app/common/ko.json", '{"hello":"중복"}');
    writeSizedFile(dist, "assets/tag2pix-test.onnx", 26_214_401);
    writeSizedFile(pub, "i18n/app/ko.json", '{"hello":"old"}');
    writeSizedFile(pub, "brand/hero.webp", "webp");
    writeSizedFile(pub, "brand/toonstudio-product-tour.mp4", 30_000_000);

    const plan = buildDistributedStoragePlan([dist, pub]);
    expect(plan.mode).toBe("dry-run");
    expect(plan.excludedRedundantI18nFiles).toBe(1);
    expect(plan.assignments["static-assets"].map((f) => f.key)).toEqual(["i18n/app/ko.json"]);
    expect(plan.assignments["open-cdn-origin"].map((f) => f.key)).toEqual(["assets/tag2pix-test.onnx"]);
    expect(plan.assignments["imagekit-origin"].map((f) => f.key)).toEqual(["brand/hero.webp"]);
    expect(plan.assignments["b2-origin"].map((f) => f.key)).toEqual(["brand/toonstudio-product-tour.mp4"]);

    const b2Summary = plan.summaries.find((s) => s.lane === "b2-origin");
    expect(b2Summary?.headroomBytes).toBe(B2_FREE_HARD_CAP_BYTES - 30_000_000);
    expect(b2Summary?.overHardCap).toBe(false);
  });

  it("enforces the 9.2 GB B2 hard cap and defaults CLI to dry-run", () => {
    expect(() => assertB2StorageHardCap(B2_FREE_HARD_CAP_BYTES)).not.toThrow();
    expect(() => assertB2StorageHardCap(B2_FREE_HARD_CAP_BYTES + 1)).toThrow(/9,200,000,000/u);
    expect(parseCliArgs([])).toEqual({
      mode: "dry-run",
      lane: null,
      roots: ["dist", "apps/web/public"],
      reportPath: null,
      json: false,
      help: false,
    });
  });

  it("computes deterministic AWS4-HMAC-SHA256 signatures and uploads eligible files to B2 S3 without exposing secrets", async () => {
    const sig = signAwsV4Request({
      method: "PUT",
      host: "s3.us-west-004.backblazeb2.com",
      region: "us-west-004",
      canonicalUri: encodeS3CanonicalPath("toonstudio-public", "brand/demo clip.mp4"),
      headers: {
        "content-type": "video/mp4",
        "cache-control": "public, max-age=31536000, immutable",
      },
      payloadSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      accessKeyId: "test-key-id",
      secretAccessKey: "test-secret-key",
      timestamp: new Date("2026-12-21T00:00:00.000Z"),
    });
    expect(sig.amzDate).toBe("20261221T000000Z");
    expect(sig.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=test-key-id\/20261221\/us-west-004\/s3\/aws4_request, SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/u);

    expect(() => validateB2ConfigFromEnv({
      B2_S3_ENDPOINT: "https://bucket.vercel.app",
      B2_S3_REGION: "us-west-004",
      B2_BUCKET_NAME: "toonstudio-public",
      B2_KEY_ID: "kid",
      B2_APPLICATION_KEY: "secret",
    })).toThrow(/HTTPS/u);

    const config = validateB2ConfigFromEnv({
      B2_S3_ENDPOINT: "https://s3.us-west-004.backblazeb2.com",
      B2_S3_REGION: "us-west-004",
      B2_BUCKET_NAME: "toonstudio-public",
      B2_KEY_ID: "kid-placeholder",
      B2_APPLICATION_KEY: "secret-placeholder",
    });

    await expect(putObjectToB2S3({
      config,
      key: `assets/studio/bundle-v2/${"a".repeat(64)}.glb`,
      body: new Uint8Array([1, 2, 3]),
      contentType: "model/gltf-binary",
      cacheControl: "public, max-age=300",
    })).rejects.toThrow(/비공개|동일 출처/u);

    const pub = makeTempDir();
    writeSizedFile(pub, "brand/clip.mp4", "video-bytes");
    const plan = buildDistributedStoragePlan([pub], "execute");
    // 2MB 이상 mp4는 b2-origin으로 분류되도록 직접 테스트용 plan 구성
    const b2Plan = {
      ...plan,
      assignments: {
        ...plan.assignments,
        "b2-origin": plan.assignments["static-assets"],
        "static-assets": [],
      },
    };
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 200, headers: { etag: '"b2-etag"' } }));
    const uploaded = await executeB2LaneUpload(b2Plan, {
      B2_S3_ENDPOINT: "https://s3.us-west-004.backblazeb2.com",
      B2_S3_REGION: "us-west-004",
      B2_BUCKET_NAME: "toonstudio-public",
      B2_KEY_ID: "kid-placeholder",
      B2_APPLICATION_KEY: "secret-placeholder",
    }, fetcher);
    expect(uploaded.uploadedCount).toBe(1);
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://s3.us-west-004.backblazeb2.com/toonstudio-public/brand/clip.mp4");
    expect((init?.headers as Record<string, string>).authorization).toContain("AWS4-HMAC-SHA256");
  });
});
