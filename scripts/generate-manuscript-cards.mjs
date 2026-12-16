#!/usr/bin/env node
/**
 * 별색 인쇄 원고 그림 생성기 — 진입 그림·빈 원고·구역 머리·장르 컷.
 *
 * 재료는 종이 시트·먹·별색 하나뿐이다. 망점·집중선·말풍선·재단선은 모두 path로 그리고
 * 외부 참조·<image>·스크립트를 넣지 않는다. 그림 안 낱말은 굽지 않고 이름표 자리로 기록한다.
 * 고정 씨앗 난수라 같은 코드면 같은 파일이 나온다.
 *
 * 사용: node scripts/generate-manuscript-cards.mjs [--check]
 *   --check  파일을 쓰지 않고, 디스크의 파일이 지금 생성 결과와 같은지만 확인한다.
 * 출력:
 *   apps/web/public/brand/manuscript-cards/<이름>[-{wide,tall}].svg
 *   apps/web/src/shared/components/manuscript/art/manuscript-art-catalog.generated.ts (그림 목록)
 *   apps/web/src/shared/components/manuscript/art/manuscript-art-labels.generated.ts (이름표 자리)
 *   apps/web/src/shared/components/manuscript/art/inline/<이름>.generated.tsx (인라인 판)
 */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { catalogSource, labelsSource } from "./lib/manuscript-cards/emit-ts.mjs";
import { inlineModuleSource } from "./lib/manuscript-cards/emit-inline.mjs";
import { KINDS, LEGACY_ENTRY_MAX_BYTES, fileNameFor, kindOrients } from "./lib/manuscript-cards/kinds.mjs";
import { slotProblems } from "./lib/manuscript-cards/labels.mjs";
import { SPOTS, createCard } from "./lib/manuscript-cards/print.mjs";
import { MANUSCRIPT_ART_ENTRIES } from "./lib/manuscript-cards/registry.mjs";
import {
  computeInputsDigest,
  listFilesSorted,
  readCacheStamp,
  verifyCachedOutputs,
  writeCacheStamp,
} from "./lib/static-gen-cache.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
const ROOT = path.resolve(path.dirname(MODULE_PATH), "..");
const OUT_REL = "apps/web/public/brand/manuscript-cards";
const ART_REL = "apps/web/src/shared/components/manuscript/art";
const OUT = path.join(ROOT, OUT_REL);
const ART_DIR = path.join(ROOT, ART_REL);
const GENERATOR_ID = "manuscript-cards";

export { MANUSCRIPT_ART_ENTRIES };

export const FORBIDDEN = [/<image\b/i, /<script\b/i, /\bhref=/i, /url\((?!#)/i, /@import/i, /<foreignObject/i];

function cardId(name, orient, inline = false) {
  const letters = name.replace(/[^a-z]/g, "");
  return `${letters.slice(0, 5)}${letters.slice(-2)}${orient[0]}${inline ? "i" : ""}`;
}

export function maxBytesFor(entry) {
  return entry.legacy ? LEGACY_ENTRY_MAX_BYTES : KINDS[entry.kind].maxBytes;
}

/** 한 그림·한 방향을 굽는다. 반환: svg 와 이름표 자리·판형. */
export function renderManuscriptArt(entry, orient, { inline = false } = {}) {
  const spot = inline ? { ...SPOTS[entry.plate], hex: SPOTS[entry.plate].hex } : SPOTS[entry.plate];
  const card = createCard({ id: cardId(entry.name, orient, inline), kind: entry.kind, orient, spot, seed: entry.seed + (orient === "tall" ? 1000 : 0) });
  entry.scene(card);
  const svg = card.render();
  const label = `${entry.name}-${orient}`;
  for (const pattern of FORBIDDEN) if (pattern.test(svg)) throw new Error(`${label}: 금지된 참조 ${pattern}`);
  const bytes = Buffer.byteLength(svg);
  if (!inline && bytes > maxBytesFor(entry)) throw new Error(`${label}: ${bytes}B > ${maxBytesFor(entry)}B`);
  const sheetRect = { x: card.origin.sx, y: card.origin.sy, w: card.sheet.w, h: card.sheet.h };
  const problems = card.slots.flatMap((slot) => slotProblems(slot, { W: card.W, H: card.H, sheetRect }));
  if (problems.length > 0) throw new Error(`${label}: ${problems.join("; ")}`);
  return { entry, orient, svg, bytes, W: card.W, H: card.H, tilt: card.tilt, origin: card.origin, sheetRect, slots: card.slots, spotHex: spot.hex };
}

/** 생성 결과 전부 — [상대 경로, 내용] 목록. */
export function buildManuscriptArt({ outDir = OUT, artDir = ART_DIR } = {}) {
  const rendered = [];
  const files = [];
  for (const entry of MANUSCRIPT_ART_ENTRIES) {
    for (const orient of kindOrients(entry.kind)) {
      const item = renderManuscriptArt(entry, orient);
      rendered.push(item);
      files.push([path.join(outDir, fileNameFor(entry.name, orient)), item.svg]);
    }
    if (entry.inline) {
      const item = renderManuscriptArt(entry, "wide", { inline: true });
      files.push([path.join(artDir, "inline", `${entry.name}.generated.tsx`), inlineModuleSource({ name: entry.name, svg: item.svg, spotHex: item.spotHex, viewBox: [item.W, item.H] })]);
    }
  }
  files.push([path.join(artDir, "manuscript-art-catalog.generated.ts"), catalogSource(MANUSCRIPT_ART_ENTRIES, rendered)]);
  files.push([path.join(artDir, "manuscript-art-labels.generated.ts"), labelsSource(rendered)]);
  return { rendered, files };
}

export function resolveDefaultManuscriptCardsCacheFile(rootDir = ROOT, env = process.env) {
  const configured = env.TOONSTUDIO_MANUSCRIPT_CARDS_CACHE_FILE?.trim();
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(rootDir, configured);
  }
  return path.join(rootDir, "node_modules", ".cache", "toonstudio-gen", "manuscript-cards.json");
}

export function collectExpectedManuscriptCardOutputs() {
  const outputs = [];
  for (const entry of MANUSCRIPT_ART_ENTRIES) {
    for (const orient of kindOrients(entry.kind)) {
      outputs.push(`${OUT_REL}/${fileNameFor(entry.name, orient)}`);
    }
    if (entry.inline) {
      outputs.push(`${ART_REL}/inline/${entry.name}.generated.tsx`);
    }
  }
  outputs.push(`${ART_REL}/manuscript-art-catalog.generated.ts`);
  outputs.push(`${ART_REL}/manuscript-art-labels.generated.ts`);
  return outputs;
}

export function computeManuscriptCardsInputsHash() {
  const libDir = path.join(ROOT, "scripts/lib/manuscript-cards");
  const files = [
    { path: MODULE_PATH, label: "scripts/generate-manuscript-cards.mjs" },
    { path: path.join(ROOT, "scripts/lib/static-gen-cache.mjs"), label: "scripts/lib/static-gen-cache.mjs" },
    ...listFilesSorted(libDir, (rel) => /\.m?js$/u.test(rel) && !rel.endsWith(".test.mjs")).map((rel) => ({
      path: path.join(libDir, rel),
      label: `scripts/lib/manuscript-cards/${rel}`,
    })),
  ];
  return computeInputsDigest({
    rootDir: ROOT,
    files,
    extraValues: { outputs: collectExpectedManuscriptCardOutputs() },
  }).digest;
}

export function runManuscriptCardsGen({
  rootDir = ROOT,
  check = false,
  force = false,
  cacheFile = resolveDefaultManuscriptCardsCacheFile(rootDir),
  log = console.log,
  errorLog = console.error,
} = {}) {
  const expectedOutputs = collectExpectedManuscriptCardOutputs();
  let inputsHash = null;
  if (!check) {
    inputsHash = computeManuscriptCardsInputsHash();
    if (!force && cacheFile) {
      const stamp = readCacheStamp(cacheFile);
      const verification = verifyCachedOutputs({
        rootDir,
        generator: GENERATOR_ID,
        stamp,
        expectedInputsHash: inputsHash,
        requiredFiles: expectedOutputs,
        hashedFiles: expectedOutputs,
      });
      if (verification.hit) {
        log(`[manuscript-cards] up-to-date (cache hit ${inputsHash.slice(0, 12)}, ${expectedOutputs.length} files; pass --force to regenerate)`);
        return { skipped: true, reason: verification.reason, inputsHash, wrote: [], unchanged: expectedOutputs, stale: [] };
      }
    }
  }

  const outDir = path.join(rootDir, OUT_REL);
  const artDir = path.join(rootDir, ART_REL);
  const stale = [];
  const wrote = [];
  const unchanged = [];
  const { files } = buildManuscriptArt({ outDir, artDir });

  for (const [file, content] of files) {
    const rel = path.relative(rootDir, file).replaceAll("\\", "/");
    let current = null;
    try { current = readFileSync(file, "utf8"); } catch { /* 없음 */ }
    if (check) {
      if (current !== content) stale.push(rel);
      continue;
    }
    if (!force && current === content) {
      unchanged.push(rel);
      continue;
    }
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
    wrote.push(rel);
    log(`${rel} ${Buffer.byteLength(content)}B`);
  }

  if (check) {
    if (stale.length > 0) errorLog(`다시 생성해야 하는 원고 그림: ${stale.join(", ")}`);
    return { skipped: false, reason: "check", inputsHash: null, wrote, unchanged, stale };
  }

  if (cacheFile) {
    writeCacheStamp(cacheFile, {
      generator: GENERATOR_ID,
      inputsHash: inputsHash ?? computeManuscriptCardsInputsHash(),
      rootDir,
      hashedFiles: expectedOutputs,
    });
  }
  if (wrote.length === 0) {
    log(`[manuscript-cards] unchanged (${unchanged.length} files)`);
  }
  return { skipped: false, reason: force ? "forced" : "rebuilt", inputsHash, wrote, unchanged, stale: [] };
}

function main() {
  const check = process.argv.includes("--check");
  const force = process.argv.includes("--force") || process.env.TOONSTUDIO_FORCE_MANUSCRIPT_CARDS_GEN === "1";
  const result = runManuscriptCardsGen({ check, force });
  if (result.stale.length > 0) process.exit(1);
}

if (process.argv[1] && realpathSync(process.argv[1]) === MODULE_PATH) main();
