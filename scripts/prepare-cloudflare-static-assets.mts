#!/usr/bin/env node
/// <reference types="node" />

import { createHash } from "node:crypto";
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import {
  constants as zlibConstants,
  createBrotliCompress,
  createGzip,
} from "node:zlib";

import {
  CLOUDFLARE_I18N_REDUNDANT_NAMESPACE_IGNORE_PATTERNS,
  CLOUDFLARE_LARGE_ASSET_ENCODINGS,
  CLOUDFLARE_OVERSIZED_ASSET_IGNORE_PATTERNS,
  CLOUDFLARE_R2_BRAND_MEDIA_IGNORE_PATTERNS,
  CLOUDFLARE_R2_MEDIA_IGNORE_PATTERNS,
  CLOUDFLARE_SEARCH_RANGE_INDEX_PATH_PREFIX,
  CLOUDFLARE_STATIC_MAX_FILE_BYTES,
  cloudflareLargeAssetSidecarPath,
  isCloudflareOversizedAssetPath,
  supportsCloudflareStaticSidecar,
  type CloudflareLargeAssetEncoding,
} from "../deploy/cloudflare-static/src/large-static-assets";

export interface PrepareStaticAssetsOptions {
  readonly cacheDir?: string | null;
  readonly concurrency?: number;
}

const DEFAULT_COMPRESSION_CONCURRENCY = Math.min(4, Math.max(2, availableParallelism()));
const EDGE_PRELOAD_LINKS_RELATIVE_PATH = ".vite/edge-preload-links.json";
const VITE_MANIFEST_RELATIVE_PATH = ".vite/manifest.json";
const ROOT_FONT_PRELOAD_LINK =
  '</fonts/space-grotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4C_k3HqU.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin';
const SAFE_IMMEDIATE_HEAD_ASSET_PATH = /^\/assets\/[A-Za-z0-9._/-]+$/u;
const BOOTSTRAP_THEME_SCRIPT_PATTERN = /^assets\/bootstrap-theme-[a-f0-9]+\.js$/iu;

interface ViteManifestChunkEntry {
  readonly file?: unknown;
  readonly css?: unknown;
}

function walkFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

function normalizedRelativePath(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

async function fileSha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { highWaterMark: 256 * 1024 })) {
    hash.update(chunk as Buffer);
  }
  return hash.digest("hex");
}

function resolveDefaultSidecarCacheDir(distDirectory: string): string | null {
  if (process.env.TOONSTUDIO_SIDECAR_CACHE === "0" || process.argv.includes("--no-cache")) {
    return null;
  }
  const configuredDir = process.env.TOONSTUDIO_SIDECAR_CACHE_DIR?.trim();
  if (configuredDir) {
    if (configuredDir === "~") {
      return homedir();
    }
    if (configuredDir.startsWith("~/")) {
      return resolve(homedir(), configuredDir.slice(2));
    }
    return resolve(configuredDir);
  }
  const rel = relative(process.cwd(), resolve(distDirectory));
  if (rel.startsWith("..")) return null;
  return resolve(process.cwd(), "node_modules/.cache/toonstudio-cf-sidecars");
}

function compressor(
  encoding: CloudflareLargeAssetEncoding,
  sourceBytes: number,
) {
  if (encoding === "br") {
    return createBrotliCompress({
      params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: 9,
        [zlibConstants.BROTLI_PARAM_SIZE_HINT]: sourceBytes,
      },
    });
  }
  return createGzip({ level: 9 });
}

async function writeCompressedSidecar(
  sourcePath: string,
  destinationPath: string,
  encoding: CloudflareLargeAssetEncoding,
  sourceBytes: number,
  cacheEntryPath: string | null,
): Promise<{ readonly compressedBytes: number; readonly cacheHit: boolean }> {
  const temporaryPath = `${destinationPath}.tmp-${process.pid}-${encoding}`;
  rmSync(temporaryPath, { force: true });
  try {
    if (cacheEntryPath && existsSync(cacheEntryPath)) {
      try {
        const cachedStat = statSync(cacheEntryPath);
        if (
          cachedStat.isFile()
          && cachedStat.size > 0
          && cachedStat.size <= CLOUDFLARE_STATIC_MAX_FILE_BYTES
        ) {
          copyFileSync(cacheEntryPath, temporaryPath);
          rmSync(destinationPath, { force: true });
          renameSync(temporaryPath, destinationPath);
          return { compressedBytes: cachedStat.size, cacheHit: true };
        }
      } catch {
        // 캐시 읽기에 실패하면 원본을 직접 압축한다.
      }
    }

    await pipeline(
      createReadStream(sourcePath, { highWaterMark: 256 * 1024 }),
      compressor(encoding, sourceBytes),
      createWriteStream(temporaryPath),
    );
    const compressedBytes = statSync(temporaryPath).size;
    if (compressedBytes > CLOUDFLARE_STATIC_MAX_FILE_BYTES) {
      throw new Error(
        `${encoding} sidecar still exceeds 25 MiB: ${destinationPath} (${compressedBytes} bytes)`,
      );
    }
    rmSync(destinationPath, { force: true });
    renameSync(temporaryPath, destinationPath);

    if (cacheEntryPath) {
      const cacheTemp = `${cacheEntryPath}.tmp-${process.pid}-${Date.now()}`;
      try {
        mkdirSync(resolve(cacheEntryPath, ".."), { recursive: true });
        copyFileSync(destinationPath, cacheTemp);
        renameSync(cacheTemp, cacheEntryPath);
      } catch {
        rmSync(cacheTemp, { force: true });
      }
    }
    return { compressedBytes, cacheHit: false };
  } finally {
    rmSync(temporaryPath, { force: true });
  }
}

async function runBoundedPool<T>(
  items: readonly T[],
  worker: (item: T) => Promise<void>,
  concurrency: number,
): Promise<void> {
  if (items.length === 0) return;
  const width = Math.min(Math.max(1, concurrency), items.length);
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await worker(item!);
    }
  }));
}

// Cloudflare는 한 규칙의 동일 헤더를 쉼표로 합친다. 브라우저는 두 CSP를 모두 강제한다.
// https://developers.cloudflare.com/workers/static-assets/headers/
// https://www.w3.org/TR/CSP3/#multiple-policies
function splitLongPolicy(line: string): string[] {
  const header = line.match(/^[ \t]*Content-Security-Policy:[ \t]*/iu)?.[0];
  if (!header || line.includes(",")) return [line];
  const directives = line.slice(header.length).split(";");
  const connections = directives.filter((part) => /^\s*connect-src(?:\s|$)/iu.test(part));
  const upgrades = directives.filter((part) => /^\s*upgrade-insecure-requests\s*$/iu.test(part));
  const [connect] = connections;
  if (!connect || connections.length !== 1 || upgrades.length !== 1) return [line];

  // 첫 정책에서 connect-src를 빼면 default-src 'self'가 외부 연결을 막는다.
  // 스킴을 생략한 첫 정책만으로는 HTTP 문서에서 범위가 넓어지므로 원문도 별도로 강제한다.
  const compact = connect.replace(/([ \t])https:\/\/(?=(?:\*\.)?[a-z0-9-]+\.)/giu, "$1");
  const primary = directives.map((part) => part === connect ? compact : part).join(";");
  // Firefox에서도 HTTP/WS 업그레이드 동작을 유지하도록 각 정책에 포함한다.
  return [header + primary, header + connect.trim() + "; upgrade-insecure-requests"];
}

function readTagAttribute(tag: string, name: string): string | null {
  const match = tag.match(
    new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "iu"),
  );
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null;
}

function readLinkHrefTarget(linkHeaderValue: string): string | null {
  const match = linkHeaderValue.match(/<([^>]+)>/u);
  return match ? match[1] ?? null : null;
}

function collectManifestAssetFiles(manifestPath: string): ReadonlySet<string> {
  const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, ViteManifestChunkEntry>;
  const files = new Set<string>();
  for (const entry of Object.values(raw)) {
    if (!entry || typeof entry !== "object") continue;
    if (typeof entry.file === "string" && entry.file.length > 0) {
      files.add(entry.file.replace(/^\/+/u, ""));
    }
    if (Array.isArray(entry.css)) {
      for (const cssPath of entry.css) {
        if (typeof cssPath === "string" && cssPath.length > 0) {
          files.add(cssPath.replace(/^\/+/u, ""));
        }
      }
    }
  }
  return files;
}

function isValidatedImmediateAsset(
  assetPath: string,
  kind: "style" | "script",
  distDirectory: string,
  manifestFiles: ReadonlySet<string>,
): boolean {
  if (
    !SAFE_IMMEDIATE_HEAD_ASSET_PATH.test(assetPath)
    || assetPath.includes("..")
    || assetPath.includes("//")
  ) {
    return false;
  }
  const rel = assetPath.slice(1);
  const expectedExt = kind === "style" ? ".css" : ".js";
  if (!rel.toLowerCase().endsWith(expectedExt)) return false;
  if (manifestFiles.has(rel) || existsSync(resolve(distDirectory, rel))) return true;
  return kind === "script" && BOOTSTRAP_THEME_SCRIPT_PATTERN.test(rel);
}

/**
 * `<template id="app-resources">` 로 지연된 엔트리 JS/CSS 를 제외하고 `<head>` 에 직접 남아 있는
 * 렌더 필수 `/assets/*.css`·`/assets/bootstrap-theme-*.js` 만 추출해 `Link` preload 목록을 만든다.
 */
export function extractImmediateRootPreloadLinks(distDirectory: string): readonly string[] {
  const manifestPath = resolve(distDirectory, VITE_MANIFEST_RELATIVE_PATH);
  const indexPath = resolve(distDirectory, "index.html");
  if (!existsSync(manifestPath) || !existsSync(indexPath)) return [];

  const manifestFiles = collectManifestAssetFiles(manifestPath);
  const indexHtml = readFileSync(indexPath, "utf8");
  const headMatch = indexHtml.match(/<head\b[^>]*>([\s\S]*?)<\/head>/iu);
  if (!headMatch?.[1]) return [];

  // public-opening이 deferred <template id="app-resources"> 안에 격리한 엔트리 청크는 절대 조기 로드하지 않는다.
  const immediateHead = headMatch[1].replace(/<template\b[^>]*>[\s\S]*?<\/template>/giu, "");
  const links: string[] = [];
  const seenTargets = new Set<string>();

  for (const match of immediateHead.matchAll(/<(link|script)\b[^>]*>/giu)) {
    const tag = match[0];
    const tagName = match[1]?.toLowerCase();
    if (tagName === "link") {
      const rel = readTagAttribute(tag, "rel");
      const href = readTagAttribute(tag, "href");
      if (!rel || !href) continue;
      const relTokens = rel.toLowerCase().split(/\s+/u);
      if (!relTokens.includes("stylesheet")) continue;
      if (!isValidatedImmediateAsset(href, "style", distDirectory, manifestFiles)) continue;
      if (seenTargets.has(href)) continue;
      seenTargets.add(href);
      links.push(`<${href}>; rel=preload; as=style; crossorigin`);
      continue;
    }
    if (tagName === "script") {
      const src = readTagAttribute(tag, "src");
      if (!src) continue;
      if (!isValidatedImmediateAsset(src, "script", distDirectory, manifestFiles)) continue;
      if (seenTargets.has(src)) continue;
      seenTargets.add(src);
      links.push(`<${src}>; rel=preload; as=script; crossorigin`);
    }
  }
  return links;
}

function appendRootRuleLinkHeaders(original: string, extraPreloadLinks: readonly string[]): string {
  if (extraPreloadLinks.length === 0) return original;
  const lineEnding = original.includes("\r\n") ? "\r\n" : "\n";
  const lines = original.split(/\r?\n/u);
  const rootIndex = lines.findIndex((line) => line === "/");
  if (rootIndex === -1) return original;

  let blockEnd = rootIndex + 1;
  let lastLinkLineIndex = -1;
  const existingTargets = new Set<string>();
  const existingNormalized = new Set<string>();

  while (blockEnd < lines.length && /^[ \t]+\S/u.test(lines[blockEnd]!)) {
    const trimmed = lines[blockEnd]!.trim();
    if (/^link:/iu.test(trimmed)) {
      lastLinkLineIndex = blockEnd;
      const value = trimmed.replace(/^link:[ \t]*/iu, "");
      existingNormalized.add(value);
      const target = readLinkHrefTarget(value);
      if (target) existingTargets.add(target);
    }
    blockEnd += 1;
  }

  const linesToInsert: string[] = [];
  for (const entry of extraPreloadLinks) {
    const target = readLinkHrefTarget(entry);
    if (existingNormalized.has(entry) || (target !== null && existingTargets.has(target))) {
      continue;
    }
    existingNormalized.add(entry);
    if (target) existingTargets.add(target);
    linesToInsert.push(`  Link: ${entry}`);
  }
  if (linesToInsert.length === 0) return original;

  const insertIndex = lastLinkLineIndex !== -1 ? lastLinkLineIndex + 1 : rootIndex + 1;
  const nextLines = [...lines];
  nextLines.splice(insertIndex, 0, ...linesToInsert);
  return nextLines.join(lineEnding);
}

function renderStaticHeaders(
  original: string,
  extraRootPreloadLinks: readonly string[] = [],
): string {
  const expanded = appendRootRuleLinkHeaders(original, extraRootPreloadLinks);
  const limit = 2000;
  return expanded.split("\n").map((raw, index) => {
    const cr = raw.endsWith("\r") ? "\r" : "";
    const line = cr ? raw.slice(0, -1) : raw;
    if (line.length <= limit) return raw;
    const lines = splitLongPolicy(line);
    if (lines.some((part) => part.length > limit)) {
      throw new Error(`_headers ${index + 1}행이 ${limit}자를 넘습니다. 응답 정책을 검토하고 다시 빌드하세요.`);
    }
    return lines.join(cr + "\n") + cr;
  }).join("\n");
}

function collectRootPreloadLinksForEdge(
  distDirectory: string,
  extraRootPreloadLinks: readonly string[],
): readonly string[] {
  const links: string[] = [];
  const seenTargets = new Set<string>();
  const pushLink = (entry: string) => {
    const target = readLinkHrefTarget(entry);
    if (target && seenTargets.has(target)) return;
    if (target) seenTargets.add(target);
    links.push(entry);
  };

  const headersFile = resolve(distDirectory, "_headers");
  if (existsSync(headersFile)) {
    const lines = readFileSync(headersFile, "utf8").split(/\r?\n/u);
    const rootIndex = lines.findIndex((line) => line === "/");
    if (rootIndex !== -1) {
      for (let i = rootIndex + 1; i < lines.length && /^[ \t]+\S/u.test(lines[i]!); i += 1) {
        const trimmed = lines[i]!.trim();
        if (/^link:/iu.test(trimmed)) {
          pushLink(trimmed.replace(/^link:[ \t]*/iu, ""));
        }
      }
    }
  }
  if (links.length === 0) pushLink(ROOT_FONT_PRELOAD_LINK);
  for (const extra of extraRootPreloadLinks) pushLink(extra);
  return links;
}

function syncEdgePreloadLinksConfig(
  distDirectory: string,
  extraRootPreloadLinks: readonly string[],
): void {
  const manifestPath = resolve(distDirectory, VITE_MANIFEST_RELATIVE_PATH);
  const indexPath = resolve(distDirectory, "index.html");
  if (!existsSync(manifestPath) || !existsSync(indexPath)) return;

  const links = collectRootPreloadLinksForEdge(distDirectory, extraRootPreloadLinks);
  const targetPath = resolve(distDirectory, EDGE_PRELOAD_LINKS_RELATIVE_PATH);
  mkdirSync(resolve(targetPath, ".."), { recursive: true });
  writeFileSync(targetPath, `${JSON.stringify(links, null, 2)}\n`, "utf8");
}

function prepareStaticHeaders(
  distDirectory: string,
  extraRootPreloadLinks: readonly string[],
): void {
  const file = resolve(distDirectory, "_headers");
  if (!existsSync(file)) return;
  const original = readFileSync(file, "utf8");
  const prepared = renderStaticHeaders(original, extraRootPreloadLinks);
  if (prepared !== original) writeFileSync(file, prepared, "utf8");
}

// 재사용한 dist에도 원본의 모든 지시문과 명시적 HTTPS 정책이 있는지 읽기 전용으로 확인한다.
export function verifyCloudflareStaticHeaders(distDirectory: string): void {
  const source = new URL("../apps/web/public/_headers", import.meta.url);
  const extraRootPreloadLinks = extractImmediateRootPreloadLinks(distDirectory);
  const expected = renderStaticHeaders(readFileSync(source, "utf8"), extraRootPreloadLinks);
  const file = resolve(distDirectory, "_headers");
  if (!existsSync(file) || readFileSync(file, "utf8") !== expected) {
    throw new Error("dist/_headers가 없거나 정적 응답 정책과 다릅니다. --force-build로 다시 빌드하세요.");
  }
}

export async function prepareCloudflareStaticAssets(
  distDirectory = resolve(process.cwd(), "dist"),
  options: PrepareStaticAssetsOptions = {},
): Promise<readonly string[]> {
  if (!existsSync(distDirectory) || !statSync(distDirectory).isDirectory()) {
    throw new Error(`Cloudflare asset directory does not exist: ${distDirectory}`);
  }

  const extraRootPreloadLinks = extractImmediateRootPreloadLinks(distDirectory);
  prepareStaticHeaders(distDirectory, extraRootPreloadLinks);
  syncEdgePreloadLinksConfig(distDirectory, extraRootPreloadLinks);
  const oversizedFiles = walkFiles(distDirectory)
    .map((path) => ({
      path,
      relativePath: normalizedRelativePath(distDirectory, path),
      bytes: statSync(path).size,
    }))
    .filter(({ bytes }) => bytes > CLOUDFLARE_STATIC_MAX_FILE_BYTES);

  const unsupported = oversizedFiles.filter(({ relativePath }) =>
    !isCloudflareOversizedAssetPath(`/${relativePath}`));
  if (unsupported.length > 0) {
    throw new Error(
      `Cloudflare Static Assets has unsupported files above 25 MiB:\n${unsupported
        .map(({ relativePath, bytes }) =>
          ` - ${relativePath} (${bytes} bytes)`)
        .join("\n")}`,
    );
  }

  const cacheDir = options.cacheDir !== undefined
    ? options.cacheDir
    : resolveDefaultSidecarCacheDir(distDirectory);
  const concurrency = options.concurrency ?? DEFAULT_COMPRESSION_CONCURRENCY;

  const sidecarTargets = oversizedFiles.filter((file) =>
    supportsCloudflareStaticSidecar(`/${file.relativePath}`));
  const shaByPath = new Map<string, string>();
  if (cacheDir && sidecarTargets.length > 0) {
    await runBoundedPool(sidecarTargets, async (file) => {
      shaByPath.set(file.path, await fileSha256(file.path));
    }, concurrency);
  }

  const jobs = sidecarTargets.flatMap((file) =>
    CLOUDFLARE_LARGE_ASSET_ENCODINGS.map((encoding) => {
      const sidecarRelativePath = cloudflareLargeAssetSidecarPath(
        `/${file.relativePath}`,
        encoding,
      ).slice(1);
      const sourceSha = shaByPath.get(file.path);
      return {
        file,
        encoding,
        sidecarRelativePath,
        sidecarPath: resolve(distDirectory, sidecarRelativePath),
        cacheEntryPath: cacheDir && sourceSha
          ? resolve(cacheDir, `${sourceSha}.${encoding}.q9`)
          : null,
      };
    }));

  await runBoundedPool(jobs, async (job) => {
    const { compressedBytes, cacheHit } = await writeCompressedSidecar(
      job.file.path,
      job.sidecarPath,
      job.encoding,
      job.file.bytes,
      job.cacheEntryPath,
    );
    console.log(
      `Cloudflare compressed large asset${cacheHit ? " (cache hit)" : ""}: ${job.sidecarRelativePath} (${compressedBytes} bytes from ${job.file.bytes})`,
    );
  }, concurrency);

  // R2 미디어와 검색 색인은 크기와 무관하게 Static Assets 업로드에서 뺀다. 배포 스크립트는 R2 동기화가 끝난 뒤에만
  // Worker를 올리므로, 이 파일이 쓰여도 R2에 없는 미디어가 운영에 나가는 순서는 생기지 않는다.
  const ignorePath = resolve(distDirectory, ".assetsignore");
  const ignorePatterns = [
    ...CLOUDFLARE_OVERSIZED_ASSET_IGNORE_PATTERNS,
    ...CLOUDFLARE_R2_MEDIA_IGNORE_PATTERNS,
    ...CLOUDFLARE_R2_BRAND_MEDIA_IGNORE_PATTERNS,
    ...CLOUDFLARE_I18N_REDUNDANT_NAMESPACE_IGNORE_PATTERNS,
    `${CLOUDFLARE_SEARCH_RANGE_INDEX_PATH_PREFIX.slice(1)}**`,
  ];
  writeFileSync(ignorePath, `${ignorePatterns.join("\n")}\n`, "utf8");
  console.log(`Wrote ${ignorePath}`);
  return oversizedFiles.map(({ relativePath }) => relativePath);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes("--check-headers")) await prepareCloudflareStaticAssets();
  verifyCloudflareStaticHeaders(resolve(process.cwd(), "dist"));
}
