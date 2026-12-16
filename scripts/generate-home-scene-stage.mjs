#!/usr/bin/env node
/**
 * 홈 히어로 원고 무대(책상 + 장면 넷)와 시작 카드 그림을 만든다. 외부 의존성 0, 결정적 출력(고정 시드).
 *
 *   node scripts/generate-home-scene-stage.mjs          # 산출물 생성
 *   node scripts/generate-home-scene-stage.mjs --check  # 산출물이 생성기와 같은지 + 바이트 예산(쓰지 않음)
 *
 * 산출물
 * - 무대 첫 청크: apps/web/src/domains/marketing/home-scene-reel/stage/home-scene-stage-first.generated.ts
 *   (책상 + 1장면. 히어로와 함께 싣는다)
 * - 무대 늦은 청크: …/stage/home-scene-stage-late.generated.ts (2~4장면. 히어로가 뜬 뒤 동적 import)
 * - 시작 카드: apps/web/public/brand/manuscript-cards/{start,story,together}-{wide,tall}.svg
 *   (색 값을 박은 정적 판. `<img>`로 쓴다. 홈 밖 화면도 같은 파일을 쓴다)
 * - 마무리 밴드 그림: apps/web/public/brand/home/finale-{wide,tall}.svg(완성본 휴대폰 화면, 같은 규칙)
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { cards } from "./lib/home-scene-stage/cards.mjs";
import { deskSvg, sceneCut, sceneDraw, sceneFinish, sceneStory } from "./lib/home-scene-stage/scenes.mjs";
import {
  computeInputsDigest,
  listFilesSorted,
  readCacheStamp,
  verifyCachedOutputs,
  writeCacheStamp,
} from "./lib/static-gen-cache.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = resolve(dirname(MODULE_PATH), "..");
const STAGE_DIRECTORY = "apps/web/src/domains/marketing/home-scene-reel/stage";
const CARD_DIRECTORY = "apps/web/public/brand/manuscript-cards";
/** 홈에만 쓰는 그림(마무리 밴드의 완성본). 시작 카드와 같은 생성기·같은 색 규칙을 쓴다. */
const HOME_ART_DIRECTORY = "apps/web/public/brand/home";
const GENERATOR_ID = "home-scene-stage";

export const EXPECTED_HOME_SCENE_STAGE_OUTPUTS = Object.freeze([
  `${STAGE_DIRECTORY}/home-scene-stage-first.generated.ts`,
  `${STAGE_DIRECTORY}/home-scene-stage-late.generated.ts`,
  `${CARD_DIRECTORY}/start-wide.svg`,
  `${CARD_DIRECTORY}/start-tall.svg`,
  `${CARD_DIRECTORY}/story-wide.svg`,
  `${CARD_DIRECTORY}/story-tall.svg`,
  `${CARD_DIRECTORY}/together-wide.svg`,
  `${CARD_DIRECTORY}/together-tall.svg`,
  `${HOME_ART_DIRECTORY}/finale-wide.svg`,
  `${HOME_ART_DIRECTORY}/finale-tall.svg`,
]);

/**
 * 장면 하나 25,000B, 장면 넷 gzip 21,000B, 카드 한 장 30,000B.
 * 장면 넷 gzip은 1장면 끝 그림에 말풍선·대사 한 줄(끝 그림이 웹툰 원고로 읽히게)을 더하며 20,480B에서 올렸다.
 */
export const HOME_SCENE_STAGE_BUDGET = Object.freeze({ scene: 25_000, scenesGzip: 21_000, card: 30_000 });

const RENAME = { "ink-scene": "home-reel-scene", "ink-desk": "home-reel-desk" };
/** 시안의 지역 변수를 저장소 무대 토큰으로 바꾼다. 토큰 이름을 바꾸면 이 표도 같이 바꾼다. */
const VARS = [
  ["var(--guide,oklch(0.8 0.022 70))", "var(--home-stage-guide)"],
  ["var(--paper)", "var(--home-stage-paper)"],
  ["var(--ink)", "var(--home-stage-ink)"],
];

/** 클래스·id에 home-reel- 접두를 붙이고 인라인 변수 이름을 무대 토큰으로 바꾼다. */
function prefix(svg) {
  let s = svg
    .replace(/ class="([^"]+)"/g, (_, v) => ` class="${v.split(/\s+/).map((c) => RENAME[c] ?? `home-reel-${c}`).join(" ")}"`)
    .replace(/ id="([^"]+)"/g, ' id="home-reel-$1"')
    .replace(/url\(#([^)]+)\)/g, "url(#home-reel-$1)")
    .replace(/ href="#([^"]+)"/g, ' href="#home-reel-$1"');
  for (const [from, to] of VARS) s = s.split(from).join(to);
  return s;
}

const inner = (svg) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");

/** 카드 정적 판: 변수를 값으로 풀어 테마와 무관한 고정색 파일로 만든다. */
function cardStatic(svg) {
  let s = svg.replace(/var\(--[a-z-]+,(oklch\([^)]*\))\)/g, "$1");
  const rule = s.match(/\{(--ink:[^}]*)\}/);
  if (rule) {
    const defs = Object.fromEntries(rule[1].split(";").map((kv) => {
      const i = kv.indexOf(":");
      return [kv.slice(0, i), kv.slice(i + 1)];
    }));
    s = s.replace(rule[0], "{}");
    for (const [k, v] of Object.entries(defs)) s = s.split(`var(${k})`).join(v);
  }
  return s;
}

const HEADER = "// 생성물: scripts/generate-home-scene-stage.mjs가 만든다. 손으로 고치지 않는다.\n";

export function buildHomeSceneStage() {
  const [draw, panel, story, finish] = [sceneDraw(), sceneCut(), sceneStory(), sceneFinish()].map((x) => prefix(x.svg));
  const desk = prefix(deskSvg());
  const scenes = [draw, panel, story, finish];
  const files = new Map();
  files.set(`${STAGE_DIRECTORY}/home-scene-stage-first.generated.ts`,
    `${HEADER}export const HOME_STAGE_DESK_INNER = ${JSON.stringify(inner(desk))};\n`
    + `export const HOME_STAGE_DRAW_INNER = ${JSON.stringify(inner(draw))};\n`);
  files.set(`${STAGE_DIRECTORY}/home-scene-stage-late.generated.ts`,
    `${HEADER}export const HOME_STAGE_LATE_INNER = {\n`
    + `  panel: ${JSON.stringify(inner(panel))},\n`
    + `  story: ${JSON.stringify(inner(story))},\n`
    + `  finish: ${JSON.stringify(inner(finish))},\n`
    + "} as const;\n");
  const ratio = { "16x10": "wide", "4x5": "tall" };
  for (const card of cards()) {
    const [kind, size] = card.name.split(/-(?=\d)/);
    const directory = kind === "finale" ? HOME_ART_DIRECTORY : CARD_DIRECTORY;
    files.set(`${directory}/${kind}-${ratio[size]}.svg`, `${cardStatic(card.svg)}\n`);
  }

  const sizes = scenes.map((s) => Buffer.byteLength(s));
  const scenesGzip = gzipSync(scenes.join(""), { level: 9 }).length;
  const problems = [];
  sizes.forEach((n, i) => { if (n > HOME_SCENE_STAGE_BUDGET.scene) problems.push(`scene-${i + 1} ${n}B > ${HOME_SCENE_STAGE_BUDGET.scene}B`); });
  if (scenesGzip > HOME_SCENE_STAGE_BUDGET.scenesGzip) problems.push(`scenes gzip ${scenesGzip}B > ${HOME_SCENE_STAGE_BUDGET.scenesGzip}B`);
  for (const [rel, body] of files) {
    if (rel.endsWith(".svg") && Buffer.byteLength(body) > HOME_SCENE_STAGE_BUDGET.card) problems.push(`${rel} ${Buffer.byteLength(body)}B > ${HOME_SCENE_STAGE_BUDGET.card}B`);
  }
  return { files, sizes, scenesGzip, deskBytes: Buffer.byteLength(desk), problems };
}

export function checkHomeSceneStage(root = REPOSITORY_ROOT) {
  const result = buildHomeSceneStage();
  for (const [rel, body] of result.files) {
    const target = join(root, rel);
    if (!existsSync(target)) result.problems.push(`없음: ${rel}`);
    else if (readFileSync(target, "utf8") !== body) result.problems.push(`생성기와 다름: ${rel}`);
  }
  return result;
}

export function resolveDefaultHomeSceneStageCacheFile(rootDir = REPOSITORY_ROOT, env = process.env) {
  const configured = env.TOONSTUDIO_HOME_SCENE_STAGE_CACHE_FILE?.trim();
  if (configured) {
    return resolve(rootDir, configured);
  }
  return join(rootDir, "node_modules", ".cache", "toonstudio-gen", "home-scene-stage.json");
}

export function computeHomeSceneStageInputsHash() {
  const libDir = join(REPOSITORY_ROOT, "scripts/lib/home-scene-stage");
  const files = [
    { path: MODULE_PATH, label: "scripts/generate-home-scene-stage.mjs" },
    { path: join(REPOSITORY_ROOT, "scripts/lib/static-gen-cache.mjs"), label: "scripts/lib/static-gen-cache.mjs" },
    ...listFilesSorted(libDir, (rel) => /\.m?js$/u.test(rel) && !rel.endsWith(".test.mjs")).map((rel) => ({
      path: join(libDir, rel),
      label: `scripts/lib/home-scene-stage/${rel}`,
    })),
  ];
  return computeInputsDigest({
    rootDir: REPOSITORY_ROOT,
    files,
    extraValues: { budget: HOME_SCENE_STAGE_BUDGET, outputs: EXPECTED_HOME_SCENE_STAGE_OUTPUTS },
  }).digest;
}

export function writeHomeSceneStage(
  root = REPOSITORY_ROOT,
  { force = false, cacheFile = resolveDefaultHomeSceneStageCacheFile(root) } = {},
) {
  const inputsHash = computeHomeSceneStageInputsHash();
  if (!force && cacheFile) {
    const stamp = readCacheStamp(cacheFile);
    const verification = verifyCachedOutputs({
      rootDir: root,
      generator: GENERATOR_ID,
      stamp,
      expectedInputsHash: inputsHash,
      requiredFiles: EXPECTED_HOME_SCENE_STAGE_OUTPUTS,
      hashedFiles: EXPECTED_HOME_SCENE_STAGE_OUTPUTS,
    });
    if (verification.hit) {
      return {
        files: new Map(),
        sizes: [],
        scenesGzip: 0,
        deskBytes: 0,
        problems: [],
        skipped: true,
        reason: verification.reason,
        inputsHash,
        wrote: [],
        unchanged: [...EXPECTED_HOME_SCENE_STAGE_OUTPUTS],
      };
    }
  }

  const result = buildHomeSceneStage();
  const wrote = [];
  const unchanged = [];
  for (const [rel, body] of result.files) {
    const target = join(root, rel);
    let current = null;
    try { current = readFileSync(target, "utf8"); } catch { /* 없음 */ }
    if (!force && current === body) {
      unchanged.push(rel);
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body);
    wrote.push(rel);
  }

  if (cacheFile) {
    writeCacheStamp(cacheFile, {
      generator: GENERATOR_ID,
      inputsHash,
      rootDir: root,
      hashedFiles: [...result.files.keys()],
    });
  }
  return { ...result, skipped: false, reason: force ? "forced" : "rebuilt", inputsHash, wrote, unchanged };
}

function main() {
  const check = process.argv.includes("--check");
  const force = process.argv.includes("--force") || process.env.TOONSTUDIO_FORCE_HOME_SCENE_STAGE_GEN === "1";
  const result = check ? checkHomeSceneStage() : writeHomeSceneStage(REPOSITORY_ROOT, { force });
  if (result.skipped) {
    console.log(`[home-scene-stage] up-to-date (cache hit ${result.inputsHash.slice(0, 12)}, ${EXPECTED_HOME_SCENE_STAGE_OUTPUTS.length} files; pass --force to regenerate)`);
  } else {
    console.log(`scenes ${result.sizes.join(" / ")}B, gzip ${result.scenesGzip}B, desk ${result.deskBytes}B${check ? " (check)" : ""}`);
  }
  if (result.problems.length > 0) {
    console.error(result.problems.join("\n"));
    process.exitCode = 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === MODULE_PATH) main();
