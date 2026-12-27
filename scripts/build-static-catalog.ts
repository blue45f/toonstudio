/// <reference types="node" />

// 정적 카탈로그 생성기 — 커밋된 gz 스냅샷을 읽어 apps/web/public/{data,assets/search} 를 만든다.
//
//   pnpm catalog:gen                       # apps/api/data/catalog.json.gz → apps/web/public/data/*
//   pnpm catalog:gen -- --force            # 입력 해시 캐시를 무시하고 전체 재생성
//   WEBDEX_CATALOG_GZ=path pnpm catalog:gen
//
// 카탈로그 읽기에 Neon/DB 를 전혀 쓰지 않는다(순수 함수만). 리뷰·북마크·인증은 런타임 /api 담당.
// apps/web/public/data 는 빌드 산출물(.gitignore) — git 소스는 2.3MB gz 하나만 유지한다.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

import { canonicalCatalogSlug } from "@toonstudio/contracts/public-share-path";

import {
  CATALOG_RANGE_MANIFEST_URL,
  collectCatalogRangeTitleKeys,
} from "../apps/web/src/platform/catalog-range-search/catalog-range-index-client";
import {
  encodeCatalogRangeIndex,
  parseCatalogRangeIndexManifest,
} from "../apps/web/src/platform/catalog-range-search/catalog-range-index-format";
import { buildResearchSnapshot } from "../apps/web/src/shared/lib/catalog-research";
import {
  buildDetailExtra,
  CATALOG_SHARD_COUNT,
  CATALOG_SHARD_MANIFEST_VERSION,
  catalogShardFileForBucket,
  detailShardBucket,
  detailShardFileForBucket,
  DETAIL_SHARD_COUNT,
  toCalendarTitle,
  toListTitle,
  type CatalogShardDescriptor,
  type CatalogShardManifest,
  type DetailShardFile,
} from "../apps/web/src/shared/lib/catalog-slim";
import { PLATFORM_LIST } from "../apps/web/src/shared/lib/platforms";
import { rankBy, RANK_AXES } from "../apps/web/src/shared/lib/ranking";
import { sortTitles } from "../apps/web/src/shared/lib/search";
import { getCalendarData } from "../apps/web/src/shared/lib/server/calendar";
import {
  activeTags,
  adaptationsOf,
  getAuthorDirectory,
  replaceCatalogData,
  TITLES,
} from "../apps/web/src/shared/lib/server/catalog-store";
import { getInsightsData } from "../apps/web/src/shared/lib/server/insights";
import { getRankingData } from "../apps/web/src/shared/lib/server/ranking-service";
import { GENRES, WEEK_DAYS } from "../apps/web/src/shared/lib/taxonomy";
import { kstDayOfWeek } from "../apps/web/src/shared/lib/utils";

import {
  computeInputsDigest,
  getKstDateString,
  readCacheStamp,
  verifyCachedOutputs,
  writeCacheStamp,
} from "./lib/static-gen-cache.mjs";
import { readFileIfExists, writeNews, type WriteNewsOptions } from "./news-gen";

import type { Title, TitleCard } from "../apps/web/src/shared/lib/types";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
const RANK_TYPES = ["all", "webtoon", "webnovel"];
const STATIC_CATALOG_GENERATOR_ID = "static-catalog";

export const CATALOG_INPUT_SCRIPT_PATHS: readonly string[] = [
  "scripts/build-static-catalog.ts",
  "packages/contracts/src/public-share-path.ts",
  "packages/contracts/src/catalog/catalog-store.ts",
  "packages/contracts/src/search.ts",
  "scripts/news-gen.ts",
  "scripts/lib/static-gen-cache.mjs",
  "apps/web/src/platform/catalog-range-search/catalog-range-index-client.ts",
  "apps/web/src/platform/catalog-range-search/catalog-range-index-format.ts",
  "apps/web/src/platform/catalog-range-search/hangul-search-grams.ts",
  "apps/web/src/shared/lib/catalog-research.ts",
  "apps/web/src/shared/lib/catalog-slim.ts",
  "apps/web/src/shared/lib/platforms.ts",
  "apps/web/src/shared/lib/ranking.ts",
  "apps/web/src/shared/lib/search.ts",
  "apps/web/src/shared/lib/server/calendar.ts",
  "apps/web/src/shared/lib/server/catalog-store.ts",
  "apps/web/src/shared/lib/server/insights.ts",
  "apps/web/src/shared/lib/server/ranking-service.ts",
  "apps/web/src/shared/lib/taxonomy.ts",
  "apps/web/src/shared/lib/utils.ts",
];

const CORE_DATA_FILES: readonly string[] = [
  "catalog/manifest.json",
  "research-index.json",
  "home.json",
  "calendar.json",
  "insights.json",
  "tags.json",
  "authors.json",
  "titles.json",
  "ranking/popular-all.json",
  "news.json",
];

const TITLES_DEFAULT_LIMIT = 24;

// `/api/titles` 무파라미터 기본 응답 스냅샷(sort=popular, limit=24) —
// apps/api/src/modules/catalog/catalog.service.ts 및 catalog-static-engine.ts와 같은 형태다.
// `/api/explore` 무파라미터 원본(전체 60,229편 results)은 경량화해도 약 46.5 MiB로
// Cloudflare Static Assets 파일 상한(25 MiB)과 애플리케이션 가드(24 MiB)를 넘고,
// ExplorePage가 results.length를 전체 편수·페이지네이션 기준으로 직접 쓰므로 여기서 임의 절단하지 않는다.
function buildTitlesSnapshot() {
  const items = sortTitles(TITLES, "popular").slice(0, TITLES_DEFAULT_LIMIT).map(toListTitle);
  return {
    items,
    meta: {
      total: items.length,
      query: null,
      ids: [] as string[],
      sort: "popular" as const,
      generatedAt: new Date().toISOString(),
      source: "static-catalog" as const,
    },
  };
}

// 랭킹 기본 뷰(축×타입, 필터 없음) 사전계산 — 정적 스냅샷 산식으로 결정적.
// /ranking 이 전체 카탈로그를 클라이언트에서 로드하지 않고 작은 정적 파일로 즉시 표시한다.
// 항목의 title 은 경량 카드(toListTitle)로 줄인다 — rank-row·ranking-board·explainScore 가
// 읽는 필드(스칼라 stats·platformId·pricing·축약 시놉시스 등)는 모두 유지된다.
async function buildRankingFiles(writeJson: (name: string, data: unknown) => void): Promise<void> {
  for (const axis of RANK_AXES.map((a) => a.key)) {
    for (const type of RANK_TYPES) {
      const reader = { get: (n: string) => (n === "axis" ? axis : n === "type" ? type : null) };
      const data = await getRankingData(reader);
      const slim = { ...data, items: data.items.map((item) => ({ ...item, title: toListTitle(item.title) })) };
      writeJson(`ranking/${axis}-${type}.json`, slim);
    }
  }
}

// 크롤러(scripts/crawl-related-info.mjs)가 수집한 작품별 관련 정보 실링크 스냅샷.
// { [titleId]: RelatedInfoItem[] } — 커밋된 JSON 이라 빌드가 결정적(카탈로그 스냅샷과 동일 규약).
type RelatedSnapshot = Record<string, Title["relatedInfo"]>;
function loadRelatedInfoSnapshot(relatedFile: string): RelatedSnapshot {
  if (!existsSync(relatedFile)) return {};
  try {
    const parsed = JSON.parse(readFileSync(relatedFile, "utf-8"));
    return parsed && typeof parsed === "object" ? (parsed as RelatedSnapshot) : {};
  } catch (e) {
    // 손상된 스냅샷을 조용히 무시하면 관련 정보가 통째로 사라진 채 green 빌드가 나간다 → 경고로 알린다.
    console.warn(`⚠️  related-info.json 파싱 실패 — 관련 정보를 이번 빌드에서 생략합니다: ${String(e)}`);
    return {};
  }
}

// 상세 전용 필드(시놉시스 원문·보러가기 URL·평점분포·관련 정보)를 해시 버킷 샤드로 분리 —
// 상세/비교 화면이 작은 샤드 1개만 추가로 받아 병합한다(src/shared/catalog/catalog-static-engine.ts).
function buildDetailShards(
  titles: readonly Title[],
  relatedFile: string,
): { files: DetailShardFile[]; entryCount: number } {
  const files: DetailShardFile[] = Array.from({ length: DETAIL_SHARD_COUNT }, () => ({}));
  const related = loadRelatedInfoSnapshot(relatedFile);
  let entryCount = 0;
  for (const title of titles) {
    // buildDetailExtra 는 s/u/d 가 없으면 null — 관련 정보만 있는 작품도 샤드에 실어야 하므로 {} 로 시작.
    const extra = buildDetailExtra(title) ?? {};
    const rel = related[title.id];
    if (Array.isArray(rel) && rel.length > 0) extra.r = rel;
    if (Object.keys(extra).length === 0) continue;
    files[detailShardBucket(title.id)][title.id] = extra;
    entryCount += 1;
  }
  return { files, entryCount };
}

const ROOT = path.resolve(path.dirname(MODULE_PATH), "..");
// WEBDEX_CATALOG_FILE 이 정식 이름(서버 런타임과 동일), WEBDEX_CATALOG_GZ 는 기존 호환 별칭.
const DEFAULT_SRC_GZ =
  process.env.WEBDEX_CATALOG_FILE ??
  process.env.WEBDEX_CATALOG_GZ ??
  path.join(ROOT, "apps/api/data/catalog.json.gz");
const DEFAULT_RELATED_FILE = path.join(ROOT, "data", "related-info.json");
const DEFAULT_PUBLIC_DIR = path.join(ROOT, "apps", "web", "public");
const DEFAULT_OUT_DIR = path.join(DEFAULT_PUBLIC_DIR, "data");

function resolveDefaultCatalogCacheFile(rootDir = ROOT, env = process.env): string {
  const configured = env.TOONSTUDIO_CATALOG_CACHE_FILE?.trim();
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(rootDir, configured);
  }
  return path.join(rootDir, "node_modules", ".cache", "toonstudio-gen", "static-catalog.json");
}

function loadTitles(srcGz: string): Title[] {
  if (!existsSync(srcGz)) {
    throw new Error(`catalog gz not found: ${srcGz} (먼저 pnpm catalog:update:manual 로 생성)`);
  }
  const raw = gunzipSync(readFileSync(srcGz)).toString("utf8");
  const parsed = JSON.parse(raw) as unknown;
  const titles = Array.isArray(parsed) ? parsed : (parsed as { titles?: unknown })?.titles;
  if (!Array.isArray(titles)) throw new Error("invalid catalog payload (titles 배열 없음)");
  return titles as Title[];
}

// 발견 화면용 정적 추천은 웹툰만 선정한다. 원작·각색 관계와 전체 카탈로그 통계는 유지한다.
const DAY_IDX_FROM_GETDAY = [6, 0, 1, 2, 3, 4, 5];
function buildHome(currentYear: number) {
  const webtoons = TITLES.filter((title) => title.type === "webtoon");
  const featured = webtoons.filter((t) => t.featured);
  const spotlight = [...featured].sort((a, b) => b.stats.views - a.stats.views)[0] ?? null;
  const topRated = rankBy(webtoons, "rating", { limit: 12 }).map((r) => r.title);
  const waitFree = sortTitles(
    webtoons.filter((t) => t.availability.some((a) => a.pricing === "free" || a.pricing === "wait-free")),
    "popular"
  ).slice(0, 12);
  const newest = sortTitles(webtoons.filter(({ releaseYear }) =>
    Number.isInteger(releaseYear) && releaseYear >= 1900 && releaseYear <= currentYear,
  ), "newest").slice(0, 12);
  const families = TITLES.filter((t) => t.type === "webnovel" && adaptationsOf(t).length > 0)
    .map((novel) => ({ original: novel, adaptations: adaptationsOf(novel) }))
    .sort((a, b) => b.original.stats.views - a.original.stats.views)
    .slice(0, 3);
  const tags = activeTags().slice(0, 14);
  const todayDay = WEEK_DAYS[DAY_IDX_FROM_GETDAY[kstDayOfWeek()]];
  const todayReleases = webtoons.filter(
    (t) => t.status === "ongoing" && t.updateDays?.includes(todayDay)
  )
    .sort((a, b) => b.stats.views - a.stats.views)
    .slice(0, 12);
  return {
    featured,
    spotlight,
    topRated,
    waitFree,
    newest,
    families,
    tags,
    todayDay,
    todayReleases,
    genres: GENRES,
    // reviews 는 정적 단계에서 0 — 프론트가 정적 모드에서 /api/reviews/stats 로 보강(있으면)하거나 생략.
    stats: { titles: TITLES.length, platforms: PLATFORM_LIST.length, genres: GENRES.length, reviews: 0 },
    generatedAt: new Date().toISOString(),
  };
}

const STATIC_ASSET_APPLICATION_LIMIT_BYTES = 24 * 1024 * 1024;

function createJsonWriter(outDir: string, log: (line: string) => void) {
  return (name: string, data: unknown): void => {
    const file = path.join(outDir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data));
    const kb = (statSync(file).size / 1024).toFixed(0);
    log(`  ${name.padEnd(16)} ${kb.padStart(7)} KB`);
  };
}

function writeCatalogRangeIndex(publicDir: string, log: (line: string) => void): void {
  // 문서 ID는 인기순이다. 클라이언트와 동일한 필드별 collectHangulIndexKeys를 사용한다.
  const { bytes, manifest } = encodeCatalogRangeIndex(
    sortTitles(TITLES, "popular").map((row) => ({ row, keys: collectCatalogRangeTitleKeys(row) })),
  );
  const digest = createHash("sha256").update(bytes).digest("hex");
  const name = `catalog-range-${digest}.bin`;
  const objectPath = path.posix.join(path.posix.dirname(CATALOG_RANGE_MANIFEST_URL), name);
  const manifestFile = path.join(publicDir, CATALOG_RANGE_MANIFEST_URL);
  const directory = path.dirname(manifestFile);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, name), bytes);
  writeFileSync(manifestFile, JSON.stringify({ ...manifest, objectPath }));
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isFile() && entry.name !== name && /^catalog-range-.*\.bin$/u.test(entry.name)) {
      rmSync(path.join(directory, entry.name));
    }
  }
  log(`  ${objectPath} (${manifest.objectBytes} bytes, ${manifest.docCount} docs)`);
  log(`  ${CATALOG_RANGE_MANIFEST_URL} (${statSync(manifestFile).size} bytes)`);
}

function writeCatalogShards(
  outDir: string,
  titles: readonly Title[],
  writeJson: (name: string, data: unknown) => void,
  log: (line: string) => void,
): void {
  const cards = titles.map(toListTitle);
  const shardCount = Math.min(CATALOG_SHARD_COUNT, Math.max(1, cards.length));
  const shardSize = Math.ceil(cards.length / shardCount);
  const descriptors: CatalogShardDescriptor[] = [];
  let totalBytes = 0;

  for (let bucket = 0; bucket < shardCount; bucket += 1) {
    const shard = cards.slice(bucket * shardSize, (bucket + 1) * shardSize) as TitleCard[];
    if (shard.length === 0) continue;
    const name = catalogShardFileForBucket(bucket);
    const file = path.join(outDir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(shard));
    const bytes = statSync(file).size;
    if (bytes > STATIC_ASSET_APPLICATION_LIMIT_BYTES) {
      throw new Error(
        `${name} exceeds the 24 MiB application guard (${bytes} bytes); increase CATALOG_SHARD_COUNT`,
      );
    }
    descriptors.push({ file: name, count: shard.length });
    totalBytes += bytes;
  }

  const manifest: CatalogShardManifest = {
    version: CATALOG_SHARD_MANIFEST_VERSION,
    count: cards.length,
    shards: descriptors,
  };
  writeJson("catalog/manifest.json", manifest);
  log(
    `  catalog/*.json  ${String(descriptors.length).padStart(5)} files (${cards.length} entries, ${(totalBytes / 1024).toFixed(0)} KB)`,
  );
}

export interface StaticCatalogBuildOptions {
  rootDir?: string;
  srcGz?: string;
  relatedFile?: string;
  publicDir?: string;
  outDir?: string;
  cacheFile?: string;
  kstDate?: string;
  force?: boolean;
  log?: (line: string) => void;
  writeNewsImpl?: (options: WriteNewsOptions) => Promise<unknown>;
}

export interface StaticCatalogBuildResult {
  skipped: boolean;
  reason: string;
  inputsHash: string;
  titleCount: number | null;
}

export function computeCatalogInputsHash({
  rootDir = ROOT,
  srcGz = DEFAULT_SRC_GZ,
  relatedFile = DEFAULT_RELATED_FILE,
  kstDate = getKstDateString(),
}: Pick<StaticCatalogBuildOptions, "rootDir" | "srcGz" | "relatedFile" | "kstDate"> = {}): string {
  const rankKeys = RANK_AXES.flatMap((axis) => RANK_TYPES.map((type) => `${axis.key}-${type}`));
  const files = [
    { path: srcGz, label: "input:catalog.json.gz" },
    { path: relatedFile, label: "input:related-info.json", optional: true },
    ...CATALOG_INPUT_SCRIPT_PATHS.map((relativePath) => ({
      path: path.join(rootDir, relativePath),
      label: relativePath,
    })),
  ];
  return computeInputsDigest({
    rootDir,
    files,
    extraValues: {
      kstDate,
      catalogShardCount: CATALOG_SHARD_COUNT,
      detailShardCount: DETAIL_SHARD_COUNT,
      manifestVersion: CATALOG_SHARD_MANIFEST_VERSION,
      rankKeys,
    },
  }).digest;
}

function collectCatalogExpectedOutputFiles(
  outDir: string,
  publicDir: string,
): { requiredFiles: string[]; hashedFiles: string[]; valid: boolean; reason?: string } {
  const manifestFile = path.join(outDir, "catalog/manifest.json");
  const sitemapIndexFile = path.join(publicDir, "sitemap.xml");
  if (!existsSync(manifestFile)) {
    return { requiredFiles: [], hashedFiles: [], valid: false, reason: "missing-manifest" };
  }
  if (!existsSync(sitemapIndexFile)) {
    return { requiredFiles: [], hashedFiles: [], valid: false, reason: "missing-sitemap-index" };
  }

  let manifest: Partial<CatalogShardManifest>;
  try {
    manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as Partial<CatalogShardManifest>;
  } catch {
    return { requiredFiles: [], hashedFiles: [], valid: false, reason: "invalid-manifest-json" };
  }
  if (
    manifest.version !== CATALOG_SHARD_MANIFEST_VERSION
    || !Array.isArray(manifest.shards)
    || manifest.shards.length === 0
  ) {
    return { requiredFiles: [], hashedFiles: [], valid: false, reason: "invalid-manifest-schema" };
  }

  const rangeManifestFile = path.join(publicDir, CATALOG_RANGE_MANIFEST_URL);
  let rangeManifest;
  try {
    rangeManifest = parseCatalogRangeIndexManifest(JSON.parse(readFileSync(rangeManifestFile, "utf8")));
  } catch {
    return { requiredFiles: [], hashedFiles: [], valid: false, reason: "missing-or-invalid-range-manifest" };
  }
  if (!rangeManifest || rangeManifest.docCount !== manifest.count) {
    return { requiredFiles: [], hashedFiles: [], valid: false, reason: "invalid-range-manifest" };
  }
  const rangeObjectFile = path.join(publicDir, rangeManifest.objectPath);
  if (statSync(rangeObjectFile, { throwIfNoEntry: false })?.size !== rangeManifest.objectBytes) {
    return { requiredFiles: [], hashedFiles: [], valid: false, reason: "missing-or-truncated-range-object" };
  }

  const sitemapXml = readFileSync(sitemapIndexFile, "utf8");
  const sitemapMatches = [...sitemapXml.matchAll(/<loc>https:\/\/www\.toonstudio\.cloud\/(sitemaps\/[^<]+)<\/loc>/gu)];
  if (sitemapMatches.length === 0) {
    return { requiredFiles: [], hashedFiles: [], valid: false, reason: "invalid-sitemap-index" };
  }

  const requiredFiles: string[] = [
    ...CORE_DATA_FILES.map((name) => path.join(outDir, name)),
    ...manifest.shards.map((shard) => path.join(outDir, shard.file)),
    ...Array.from({ length: DETAIL_SHARD_COUNT }, (_, bucket) =>
      path.join(outDir, detailShardFileForBucket(bucket)),
    ),
    ...RANK_AXES.flatMap((axis) =>
      RANK_TYPES.map((type) => path.join(outDir, `ranking/${axis.key}-${type}.json`)),
    ),
    rangeManifestFile,
    rangeObjectFile,
    sitemapIndexFile,
    ...sitemapMatches.map((match) => path.join(publicDir, match[1])),
  ];

  return {
    requiredFiles,
    hashedFiles: [manifestFile, rangeManifestFile, sitemapIndexFile],
    valid: true,
  };
}

export function inspectStaticCatalogCache({
  rootDir = ROOT,
  outDir = DEFAULT_OUT_DIR,
  publicDir = DEFAULT_PUBLIC_DIR,
  cacheFile = resolveDefaultCatalogCacheFile(rootDir),
  inputsHash,
}: {
  rootDir?: string;
  outDir?: string;
  publicDir?: string;
  cacheFile?: string;
  inputsHash: string;
}): { hit: boolean; reason: string } {
  const stamp = readCacheStamp(cacheFile);
  if (!stamp) return { hit: false, reason: "stamp-missing" };
  if (stamp.inputsHash !== inputsHash) return { hit: false, reason: "inputs-changed" };

  const outputs = collectCatalogExpectedOutputFiles(outDir, publicDir);
  if (!outputs.valid) {
    return { hit: false, reason: outputs.reason ?? "invalid-outputs" };
  }

  return verifyCachedOutputs({
    rootDir,
    generator: STATIC_CATALOG_GENERATOR_ID,
    stamp,
    expectedInputsHash: inputsHash,
    requiredFiles: outputs.requiredFiles,
    hashedFiles: outputs.hashedFiles,
  });
}

export async function runStaticCatalogBuild(
  options: StaticCatalogBuildOptions = {},
): Promise<StaticCatalogBuildResult> {
  const rootDir = options.rootDir ?? ROOT;
  const srcGz = options.srcGz ?? DEFAULT_SRC_GZ;
  const relatedFile = options.relatedFile ?? DEFAULT_RELATED_FILE;
  const publicDir = options.publicDir ?? DEFAULT_PUBLIC_DIR;
  const outDir = options.outDir ?? path.join(publicDir, "data");
  const cacheFile = options.cacheFile ?? resolveDefaultCatalogCacheFile(rootDir);
  const kstDate = options.kstDate ?? getKstDateString();
  const force = Boolean(options.force);
  const log = options.log ?? console.log;
  const writeNewsImpl = options.writeNewsImpl ?? writeNews;

  if (!existsSync(srcGz)) {
    throw new Error(`catalog gz not found: ${srcGz} (먼저 pnpm catalog:update:manual 로 생성)`);
  }

  const inputsHash = computeCatalogInputsHash({ rootDir, srcGz, relatedFile, kstDate });
  if (!force) {
    const cacheCheck = inspectStaticCatalogCache({
      rootDir,
      outDir,
      publicDir,
      cacheFile,
      inputsHash,
    });
    if (cacheCheck.hit) {
      log(
        `정적 카탈로그 캐시 적중 — 입력 해시 일치 및 출력 유효(${inputsHash.slice(0, 12)}, --force로 강제 재생성)`,
      );
      return { skipped: true, reason: cacheCheck.reason, inputsHash, titleCount: null };
    }
  }

  const titles = loadTitles(srcGz);
  replaceCatalogData(titles, { source: "cli-ingest", sourceVersion: "static-build" });
  log(`정적 카탈로그 생성: ${TITLES.length}편 → ${path.relative(rootDir, outDir)}/`);

  // 산출물 초기화(낡은 파일 제거) 후 재생성. 뉴스는 수집 전체 실패 시 직전 스냅샷을
  // 보존해야 하므로(빈 파일로 덮지 않기) 삭제 전에 원문을 확보해 둔다.
  const newsFallbackRaw = readFileIfExists(path.join(outDir, "news.json"));
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const writeJson = createJsonWriter(outDir, log);

  // 전체 카탈로그(클라이언트 검색·탐색·랭킹·추천 계산용)는 Static Assets의 개별 파일
  // 제한을 넘지 않도록 경량 카드 순서 보존 샤드 + manifest로 생성한다. 상세 전용 필드
  // (시놉시스 원문·availability.url·ratingDist)는 detail/<bucket>.json 샤드로 별도 분리한다.
  // 메모리 스토어(TITLES)는 풀 데이터를 유지 — insights·뉴스 매칭 등 빌드 계산은 원본 사용.
  writeCatalogShards(outDir, TITLES, writeJson, log);
  writeCatalogRangeIndex(publicDir, log);
  const sourceBytes = readFileSync(srcGz);
  const sourceMetadata: unknown = JSON.parse(gunzipSync(sourceBytes).toString("utf8"));
  const sourceHash = createHash("sha256").update(sourceBytes).digest("hex").slice(0, 16);
  writeJson("research-index.json", buildResearchSnapshot(TITLES, sourceMetadata, sourceHash));
  const { files: detailShards, entryCount: detailEntryCount } = buildDetailShards(TITLES, relatedFile);
  let detailBytes = 0;
  detailShards.forEach((shard, bucket) => {
    const file = path.join(outDir, detailShardFileForBucket(bucket));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(shard));
    detailBytes += statSync(file).size;
  });
  log(
    `  detail/*.json    ${String(DETAIL_SHARD_COUNT).padStart(5)} files (${detailEntryCount} entries, ${(detailBytes / 1024).toFixed(0)} KB)`
  );
  // 파라미터 없는 공통 페이지 — 사전 계산(즉시 로드).
  writeJson("home.json", buildHome(Number(kstDate.slice(0, 4))));
  const calendar = await getCalendarData();
  // 캘린더 항목도 경량 카드로 — CalItem·공용 필터·ICS 내보내기가 읽는 필드만 유지(시놉시스 제외).
  writeJson("calendar.json", {
    ...calendar,
    days: calendar.days.map((d) => ({ ...d, items: d.items.map(toCalendarTitle) })),
  });
  writeJson("insights.json", await getInsightsData());
  writeJson("tags.json", { tags: activeTags() });
  writeJson("authors.json", getAuthorDirectory());
  writeJson("titles.json", buildTitlesSnapshot());

  // 랭킹 기본 뷰 사전계산(축×타입). /ranking 즉시 로드.
  let rankingCount = 0;
  await buildRankingFiles((name, data) => {
    const file = path.join(outDir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data));
    rankingCount += 1;
  });
  log(`  ranking/*.json   ${String(rankingCount).padStart(5)} files (축×타입 사전계산)`);

  writeSitemap(publicDir, log);
  // 웹툰·웹소설 뉴스 — 수집·정제·작품 매칭은 scripts/news-gen.ts 담당(단독 실행도 가능).
  // 실패해도 빌드는 계속(직전 스냅샷 보존 → 없으면 빈 목록 폴백).
  await writeNewsImpl({ outFile: path.join(outDir, "news.json"), titles: TITLES, fallbackRaw: newsFallbackRaw, log });

  writeCacheStamp(cacheFile, {
    generator: STATIC_CATALOG_GENERATOR_ID,
    inputsHash,
    rootDir,
    hashedFiles: [
      path.join(outDir, "catalog/manifest.json"),
      path.join(publicDir, CATALOG_RANGE_MANIFEST_URL),
      path.join(publicDir, "sitemap.xml"),
    ],
  });

  log("완료.");
  return { skipped: false, reason: force ? "forced" : "rebuilt", inputsHash, titleCount: TITLES.length };
}

// SEO 사이트맵 — 검색 가치가 있는 canonical 공개 URL만 노출한다.
// 검색/비교/편집기/계정/레거시 alias는 색인 대상이 아니므로 sitemap에서 제외한다.
const SEO_BASE_URL = "https://www.toonstudio.cloud";
const SITEMAP_MAX_URLS = 45_000;
const STATIC_ROUTES = [
  "/", "/ranking", "/recommend", "/explore", "/calendar", "/reviews",
  "/community", "/community/cafes", "/insights", "/insights/resources", "/authors", "/tags",
  "/about", "/about/workflow", "/about/principles", "/about/data", "/about/crawler",
  "/about/technology", "/about/technology/architecture", "/about/technology/libraries", "/about/technology/story", "/about/technology/playbook", "/about/technology/guides",
  "/about/technology/references", "/about/technology/field-notes", "/about/technology/deck",
  "/about/technology/videos", "/about/technology/licenses", "/about/technology/glossary", "/about/technology/drawing-compare", "/about/technology/atlas", "/accessibility", "/copyright",
  "/design", "/guide", "/help", "/news", "/showcase", "/showcase/challenges",
  "/showcase/promo", "/market", "/market/browse", "/market/fit", "/research",
  "/research/assets", "/research/books", "/research/3d-assets", "/references",
  "/story-lab", "/learn", "/learn/recipes", "/contact", "/business", "/support",
  "/support-us", "/support-creators", "/sitemap", "/product-tour", "/brand-film",
];

function sitemapEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sitemapUrlEntry(loc: string): string {
  return `  <url><loc>${sitemapEscape(loc)}</loc></url>`;
}

function writeSitemapUrlSet(publicDir: string, relativeFile: string, urls: readonly string[]): void {
  const file = path.join(publicDir, relativeFile);
  mkdirSync(path.dirname(file), { recursive: true });
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map(sitemapUrlEntry).join("\n") +
    `\n</urlset>\n`;
  writeFileSync(file, xml);
}

function writeChunkedSitemaps(
  stem: string,
  urls: readonly string[],
  sitemapFiles: string[],
  publicDir = DEFAULT_PUBLIC_DIR,
): void {
  for (let offset = 0; offset < urls.length; offset += SITEMAP_MAX_URLS) {
    const chunk = urls.slice(offset, offset + SITEMAP_MAX_URLS);
    const index = Math.floor(offset / SITEMAP_MAX_URLS) + 1;
    const relativeFile = `sitemaps/${stem}-${index}.xml`;
    writeSitemapUrlSet(publicDir, relativeFile, chunk);
    sitemapFiles.push(relativeFile);
  }
}

// 높은 순위의 판본이 차지하던 자리에 대표작을 한 번만 싣는다.
// 대표작 자체가 공개·평점 조건을 통과하지 못하면 다른 판본을 통해 끼워 넣지 않는다.
export function selectSitemapTitleSlugs(eligible: readonly Pick<Title, "slug">[], limit: number): string[] {
  const allowed = new Set(eligible.map((title) => title.slug));
  const result = new Set<string>();
  for (const title of eligible) {
    if (result.size >= limit) break;
    const slug = canonicalCatalogSlug(title.slug);
    if (allowed.has(slug)) result.add(slug);
  }
  return [...result];
}

function writeSitemap(publicDir: string, log: (line: string) => void): void {
  // thin-content 방지를 위해 평점 참여가 있는 비성인 작품 중 조회수 상위 15,000편만 노출한다.
  const eligible = TITLES
    .filter((title) => title.ageRating !== "19" && title.stats.ratingCount > 0)
    .sort((a, b) => b.stats.views - a.stats.views);
  const titleUrls = selectSitemapTitleSlugs(eligible, 15_000)
    .map((slug) => `${SEO_BASE_URL}/title/${encodeURIComponent(slug)}`);

  const authorUrls = getAuthorDirectory(Number.MAX_SAFE_INTEGER).authors
    .filter((author) => author.name !== "미상" && author.workCount > 0)
    .map((author) => `${SEO_BASE_URL}/author/${encodeURIComponent(author.name)}`);

  const pageUrls = STATIC_ROUTES.map((route) => `${SEO_BASE_URL}${route}`);
  const sitemapDirectory = path.join(publicDir, "sitemaps");
  rmSync(sitemapDirectory, { recursive: true, force: true });

  const sitemapFiles: string[] = [];
  writeChunkedSitemaps("pages", pageUrls, sitemapFiles, publicDir);
  writeChunkedSitemaps("titles", titleUrls, sitemapFiles, publicDir);
  writeChunkedSitemaps("authors", authorUrls, sitemapFiles, publicDir);

  const indexXml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    sitemapFiles
      .map((relativeFile) => `  <sitemap><loc>${SEO_BASE_URL}/${sitemapEscape(relativeFile)}</loc></sitemap>`)
      .join("\n") +
    `\n</sitemapindex>\n`;
  const indexFile = path.join(publicDir, "sitemap.xml");
  writeFileSync(indexFile, indexXml);
  log(
    `  sitemap.xml      ${String(sitemapFiles.length).padStart(5)} files (${pageUrls.length + titleUrls.length + authorUrls.length} URLs)`,
  );
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === MODULE_PATH;
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  if (process.argv.includes("--print-cache-key")) {
    process.stdout.write(`${computeCatalogInputsHash()}\n`);
  } else {
    const force = process.argv.includes("--force") || process.env.TOONSTUDIO_FORCE_CATALOG_GEN === "1";
    runStaticCatalogBuild({ force }).catch((error) => {
      console.error("정적 카탈로그 생성 실패:", error?.message ?? error);
      process.exit(1);
    });
  }
}
