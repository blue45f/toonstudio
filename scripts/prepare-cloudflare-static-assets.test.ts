import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

import { afterEach, assert, describe, expect, it } from "vitest";

import {
  CLOUDFLARE_I18N_REDUNDANT_NAMESPACE_IGNORE_PATTERNS,
  CLOUDFLARE_OVERSIZED_ASSET_IGNORE_PATTERNS,
  CLOUDFLARE_R2_BRAND_MEDIA_IGNORE_PATTERNS,
  CLOUDFLARE_R2_MEDIA_IGNORE_PATTERNS,
  CLOUDFLARE_STATIC_MAX_FILE_BYTES,
} from "../deploy/cloudflare-static/src/large-static-assets";

import { extractImmediateRootPreloadLinks, prepareCloudflareStaticAssets, verifyCloudflareStaticHeaders } from "./prepare-cloudflare-static-assets.mts";

const temporaryDirectories: string[] = [];

function temporaryDist(): string {
  const directory = mkdtempSync(join(tmpdir(), "toonstudio-cf-assets-"));
  temporaryDirectories.push(directory);
  return directory;
}
function sparseFile(path: string, bytes: number): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "");
  truncateSync(path, bytes);
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop();
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
});

describe("Cloudflare 정적 응답 헤더", () => {
  const original = readFileSync("apps/web/public/_headers", "utf8");

  it("기존 지시문과 해시를 보존하고 별도 정책으로 원본 연결 목록을 강제한다", async () => {
    const dist = temporaryDist();
    const file = join(dist, "_headers");
    writeFileSync(file, original);
    await prepareCloudflareStaticAssets(dist);
    const prepared = readFileSync(file, "utf8");
    for (const line of prepared.split("\n")) expect(line.length).toBeLessThanOrEqual(2000);
    const lines = prepared.split("\n");
    const index = lines.findIndex((line) => line.startsWith("  Content-Security-Policy: "));
    const connect = original.match(/\bconnect-src [^;\n]+/u)?.[0];
    assert.isDefined(connect);
    expect(lines[index + 1]).toBe("  Content-Security-Policy: " + connect + "; upgrade-insecure-requests");
    lines.splice(index + 1, 1);
    expect(lines.join("\n")).toBe(original.replace(connect, connect.replaceAll("https://", "")));
    expect(() => verifyCloudflareStaticHeaders(dist)).not.toThrow();
    await prepareCloudflareStaticAssets(dist);
    expect(readFileSync(file, "utf8")).toBe(prepared);
  });

  it("재사용할 때 헤더 누락, 이전 축약본, 허용 범위 변조를 쓰기 없이 거부한다", async () => {
    const dist = temporaryDist();
    const file = join(dist, "_headers");
    expect(() => verifyCloudflareStaticHeaders(dist)).toThrow(/_headers/u);
    writeFileSync(file, original);
    await prepareCloudflareStaticAssets(dist);
    const prepared = readFileSync(file, "utf8");
    for (const stale of [
      original,
      prepared.replace(/^ {2}Content-Security-Policy: connect-src .+\n/mu, ""),
      prepared.replace("https://api.artic.edu", "https:"),
    ]) {
      writeFileSync(file, stale);
      expect(() => verifyCloudflareStaticHeaders(dist)).toThrow(/_headers/u);
      expect(readFileSync(file, "utf8")).toBe(stale);
    }
  });

  it("단일 정책으로 해석할 수 없거나 업그레이드가 없으면 축약하지 않는다", async () => {
    const dist = temporaryDist();
    const file = join(dist, "_headers");
    for (const invalid of [
      original.replace("; upgrade-insecure-requests", ""),
      original.replace("connect-src", "connect-src 'none'; connect-src"),
      original.replace("connect-src", "default-src 'none', connect-src"),
      original.replace("Content-Security-Policy:", "Content-Security-Policy-Report-Only:"),
    ]) {
      writeFileSync(file, invalid);
      await expect(prepareCloudflareStaticAssets(dist)).rejects.toThrow(/_headers.*2000/u);
      expect(readFileSync(file, "utf8")).toBe(invalid);
    }
  });

  it("명시적 연결 정책 자체가 한도를 넘으면 앞선 행도 바꾸지 않는다", async () => {
    const dist = temporaryDist();
    const file = join(dist, "_headers");
    const long = "  Content-Security-Policy: connect-src " + "https://api.example.org ".repeat(83)
      + "; upgrade-insecure-requests";
    const invalid = original + "\n" + long;
    writeFileSync(file, invalid);
    await expect(prepareCloudflareStaticAssets(dist)).rejects.toThrow(/_headers.*2000/u);
    expect(readFileSync(file, "utf8")).toBe(invalid);
  });

  it("한도를 초과한 규칙은 자르지 않고 배포 준비를 중지한다", async () => {
    const dist = temporaryDist();
    const file = join(dist, "_headers");
    const line = "  X-Example: ".padEnd(2000, "a");
    writeFileSync(file, line);
    await prepareCloudflareStaticAssets(dist);
    expect(readFileSync(file, "utf8")).toBe(line);
    writeFileSync(file, line + "x");
    await expect(prepareCloudflareStaticAssets(dist)).rejects.toThrow(/_headers.*1행.*2000/u);
    expect(readFileSync(file, "utf8")).toBe(line + "x");
    const invalid = line + "\n  Content-Security-Policy: connect-src " + "wss://realtime.example.org ".repeat(80);
    writeFileSync(file, invalid);
    await expect(prepareCloudflareStaticAssets(dist)).rejects.toThrow(/_headers.*2행.*2000/u);
    expect(readFileSync(file, "utf8")).toBe(invalid);
  });
});

describe("Cloudflare static large asset preparation", () => {
  it("creates bounded Brotli and gzip sidecars for reviewed large assets", async () => {
    const dist = temporaryDist();
    const relativePath = "assets/opencascade.wasm-testbuild.wasm";
    const originalBytes = CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1;
    sparseFile(join(dist, relativePath), originalBytes);

    await expect(prepareCloudflareStaticAssets(dist)).resolves.toEqual([
      relativePath,
    ]);
    const brotliPath = join(dist, `${relativePath}.br`);
    const gzipPath = join(dist, `${relativePath}.gz`);
    expect(statSync(brotliPath).size).toBeLessThanOrEqual(
      CLOUDFLARE_STATIC_MAX_FILE_BYTES,
    );
    expect(statSync(gzipPath).size).toBeLessThanOrEqual(
      CLOUDFLARE_STATIC_MAX_FILE_BYTES,
    );
    expect(brotliDecompressSync(readFileSync(brotliPath)).length).toBe(
      originalBytes,
    );
    expect(gunzipSync(readFileSync(gzipPath)).length).toBe(originalBytes);
    expect(readFileSync(join(dist, ".assetsignore"), "utf8")).toBe(
      `${[
        ...CLOUDFLARE_OVERSIZED_ASSET_IGNORE_PATTERNS,
        ...CLOUDFLARE_R2_MEDIA_IGNORE_PATTERNS,
        ...CLOUDFLARE_R2_BRAND_MEDIA_IGNORE_PATTERNS,
        ...CLOUDFLARE_I18N_REDUNDANT_NAMESPACE_IGNORE_PATTERNS,
        "assets/search/**",
      ].join("\n")}\n`,
    );
  });

  it("excludes redundant i18n namespace files while preserving single-locale bundles", async () => {
    const dist = temporaryDist();
    await prepareCloudflareStaticAssets(dist);
    const ignoreLines = readFileSync(join(dist, ".assetsignore"), "utf8").trim().split("\n");
    expect(ignoreLines).toContain("i18n/app/*/*.json");
    expect(ignoreLines).toContain("i18n/studio/*/*.json");
    expect(ignoreLines).toContain("i18n/admin/*/*.json");
    expect(ignoreLines).not.toContain("i18n/app/*.json");
    expect(ignoreLines).not.toContain("i18n/studio/*.json");
    expect(ignoreLines).not.toContain("i18n/admin/*.json");
  });

  it("excludes the range index and its small manifest without compressing the byte ranges", async () => {
    const dist = temporaryDist();
    const index = `assets/search/catalog-range-${"a".repeat(64)}.bin`;
    sparseFile(join(dist, index), CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1);
    sparseFile(join(dist, "assets/search/catalog-range-manifest.json"), 128);

    await expect(prepareCloudflareStaticAssets(dist)).resolves.toEqual([index]);
    expect(readFileSync(join(dist, ".assetsignore"), "utf8").split("\n")).toContain("assets/search/**");
    expect(existsSync(join(dist, `${index}.br`))).toBe(false);
    expect(existsSync(join(dist, `${index}.gz`))).toBe(false);
  });

  it("keeps the reviewed product tour video R2-only without static sidecars", async () => {
    const dist = temporaryDist();
    const relativePath = "brand/toonstudio-product-tour.mp4";
    sparseFile(
      join(dist, relativePath),
      CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1,
    );

    await expect(prepareCloudflareStaticAssets(dist)).resolves.toEqual([
      relativePath,
    ]);
    expect(existsSync(join(dist, `${relativePath}.br`))).toBe(false);
    expect(existsSync(join(dist, `${relativePath}.gz`))).toBe(false);
    expect(readFileSync(join(dist, ".assetsignore"), "utf8")).toContain(
      `${relativePath}\n`,
    );
  });

  it("fails closed when a new unreviewed file exceeds the platform limit", async () => {
    const dist = temporaryDist();
    sparseFile(
      join(dist, "assets/unreviewed-model.glb"),
      CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1,
    );

    await expect(prepareCloudflareStaticAssets(dist)).rejects.toThrow(
      /unsupported files above 25 MiB/u,
    );
  });

  it("reuses content-addressed compressed sidecars on cache hit and ignores oversized cache entries", async () => {
    const distA = temporaryDist();
    const distB = temporaryDist();
    const cacheDir = temporaryDist();
    const relativePath = "assets/opencascade.wasm-cachetest.wasm";
    const originalBytes = CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1;
    sparseFile(join(distA, relativePath), originalBytes);
    sparseFile(join(distB, relativePath), originalBytes);

    await prepareCloudflareStaticAssets(distA, { cacheDir, concurrency: 2 });
    const cachedFiles = readdirSync(cacheDir).sort();
    expect(cachedFiles).toHaveLength(2);
    expect(cachedFiles.some((name) => name.endsWith(".br.q9"))).toBe(true);
    expect(cachedFiles.some((name) => name.endsWith(".gzip.q9"))).toBe(true);

    // distB는 동일 SHA-256 원본이라 캐시에서 즉시 복사되고 복원 결과가 비트 동일하다.
    await prepareCloudflareStaticAssets(distB, { cacheDir, concurrency: 2 });
    expect(readFileSync(join(distB, `${relativePath}.br`))).toEqual(
      readFileSync(join(distA, `${relativePath}.br`)),
    );
    expect(readFileSync(join(distB, `${relativePath}.gz`))).toEqual(
      readFileSync(join(distA, `${relativePath}.gz`)),
    );

    // 25 MiB 초과로 손상된 캐시 파일은 무시하고 안전하게 재압축한다(fail-closed).
    const brCache = join(cacheDir, cachedFiles.find((name) => name.endsWith(".br.q9"))!);
    truncateSync(brCache, CLOUDFLARE_STATIC_MAX_FILE_BYTES + 10);
    const distC = temporaryDist();
    sparseFile(join(distC, relativePath), originalBytes);
    await prepareCloudflareStaticAssets(distC, { cacheDir, concurrency: 2 });
    expect(statSync(join(distC, `${relativePath}.br`)).size).toBeLessThanOrEqual(
      CLOUDFLARE_STATIC_MAX_FILE_BYTES,
    );
    expect(brotliDecompressSync(readFileSync(join(distC, `${relativePath}.br`))).length).toBe(
      originalBytes,
    );
  });

  it("uses TOONSTUDIO_SIDECAR_CACHE_DIR when configured and reuses cached sidecars", async () => {
    const distA = temporaryDist();
    const distB = temporaryDist();
    const envCacheDir = temporaryDist();
    const relativePath = "assets/opencascade.wasm-envcache.wasm";
    const originalBytes = CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1;
    sparseFile(join(distA, relativePath), originalBytes);
    sparseFile(join(distB, relativePath), originalBytes);

    const previous = process.env.TOONSTUDIO_SIDECAR_CACHE_DIR;
    process.env.TOONSTUDIO_SIDECAR_CACHE_DIR = envCacheDir;
    try {
      await prepareCloudflareStaticAssets(distA, { concurrency: 2 });
      const cachedFiles = readdirSync(envCacheDir).sort();
      expect(cachedFiles).toHaveLength(2);
      expect(cachedFiles.some((name) => name.endsWith(".br.q9"))).toBe(true);
      expect(cachedFiles.some((name) => name.endsWith(".gzip.q9"))).toBe(true);

      await prepareCloudflareStaticAssets(distB, { concurrency: 2 });
      expect(readFileSync(join(distB, `${relativePath}.br`))).toEqual(
        readFileSync(join(distA, `${relativePath}.br`)),
      );
      expect(readFileSync(join(distB, `${relativePath}.gz`))).toEqual(
        readFileSync(join(distA, `${relativePath}.gz`)),
      );
    } finally {
      if (previous === undefined) {
        delete process.env.TOONSTUDIO_SIDECAR_CACHE_DIR;
      } else {
        process.env.TOONSTUDIO_SIDECAR_CACHE_DIR = previous;
      }
    }
  });

  it("extracts immediate <head> preload links from Vite manifest and index.html without preloading deferred app-resources", async () => {
    const dist = temporaryDist();
    const original = readFileSync("apps/web/public/_headers", "utf8");
    const headersPath = join(dist, "_headers");
    writeFileSync(headersPath, original);
    mkdirSync(join(dist, ".vite"), { recursive: true });
    mkdirSync(join(dist, "assets"), { recursive: true });
    writeFileSync(join(dist, "assets/SpectrumNavIcon-CSS123.css"), "body{}");
    writeFileSync(join(dist, "assets/bootstrap-theme-deadbeef01.js"), "console.log(1);");
    writeFileSync(
      join(dist, ".vite/manifest.json"),
      JSON.stringify({
        "index.html": { file: "assets/index-ENTRY123.js", css: ["assets/index-CSS999.css"], isEntry: true },
        "_SpectrumNavIcon-JS123.js": { file: "assets/SpectrumNavIcon-JS123.js", css: ["assets/SpectrumNavIcon-CSS123.css"] },
      }),
    );
    writeFileSync(
      join(dist, "index.html"),
      [
        "<!doctype html><html><head>",
        '<script src="/bootstrap-compat.js"></script>',
        '<script src="/assets/bootstrap-theme-deadbeef01.js" data-first-home="/assets/CreatorHome-123.js"></script>',
        '<link rel="stylesheet" crossorigin href="/assets/SpectrumNavIcon-CSS123.css">',
        '<template id="app-resources"><script type="module" crossorigin src="/assets/index-ENTRY123.js"></script><link rel="stylesheet" crossorigin href="/assets/index-CSS999.css"><link rel="modulepreload" crossorigin href="/assets/SpectrumNavIcon-JS123.js"></template>',
        "</head><body></body></html>",
      ].join(""),
    );

    expect(extractImmediateRootPreloadLinks(dist)).toEqual([
      "</assets/bootstrap-theme-deadbeef01.js>; rel=preload; as=script; crossorigin",
      "</assets/SpectrumNavIcon-CSS123.css>; rel=preload; as=style; crossorigin",
    ]);

    await prepareCloudflareStaticAssets(dist);
    const prepared = readFileSync(headersPath, "utf8");
    for (const line of prepared.split("\n")) expect(line.length).toBeLessThanOrEqual(2000);
    expect(prepared).toContain("  Link: </assets/bootstrap-theme-deadbeef01.js>; rel=preload; as=script; crossorigin");
    expect(prepared).toContain("  Link: </assets/SpectrumNavIcon-CSS123.css>; rel=preload; as=style; crossorigin");
    expect(prepared).not.toContain("/assets/index-ENTRY123.js");
    expect(prepared).not.toContain("/assets/index-CSS999.css");
    expect(prepared).not.toContain("/assets/CreatorHome-123.js");

    const syncedEdgeLinks = JSON.parse(readFileSync(join(dist, ".vite/edge-preload-links.json"), "utf8")) as string[];
    expect(syncedEdgeLinks).toEqual([
      '</fonts/space-grotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4C_k3HqU.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin',
      "</assets/bootstrap-theme-deadbeef01.js>; rel=preload; as=script; crossorigin",
      "</assets/SpectrumNavIcon-CSS123.css>; rel=preload; as=style; crossorigin",
    ]);

    expect(() => verifyCloudflareStaticHeaders(dist)).not.toThrow();

    // Idempotent when executed twice
    await prepareCloudflareStaticAssets(dist);
    expect(readFileSync(headersPath, "utf8")).toBe(prepared);

    // Rejects stale unexpanded _headers when manifest.json exists
    writeFileSync(headersPath, original);
    expect(() => verifyCloudflareStaticHeaders(dist)).toThrow(/_headers/u);
  });
});
