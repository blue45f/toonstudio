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
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { catalogSource, labelsSource } from "./lib/manuscript-cards/emit-ts.mjs";
import { inlineModuleSource } from "./lib/manuscript-cards/emit-inline.mjs";
import { KINDS, LEGACY_ENTRY_MAX_BYTES, fileNameFor, kindOrients } from "./lib/manuscript-cards/kinds.mjs";
import { slotProblems } from "./lib/manuscript-cards/labels.mjs";
import { SPOTS, createCard } from "./lib/manuscript-cards/print.mjs";
import { MANUSCRIPT_ART_ENTRIES } from "./lib/manuscript-cards/registry.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "apps/web/public/brand/manuscript-cards");
const ART_DIR = path.join(ROOT, "apps/web/src/shared/components/manuscript/art");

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
export function buildManuscriptArt() {
  const rendered = [];
  const files = [];
  for (const entry of MANUSCRIPT_ART_ENTRIES) {
    for (const orient of kindOrients(entry.kind)) {
      const item = renderManuscriptArt(entry, orient);
      rendered.push(item);
      files.push([path.join(OUT, fileNameFor(entry.name, orient)), item.svg]);
    }
    if (entry.inline) {
      const item = renderManuscriptArt(entry, "wide", { inline: true });
      files.push([path.join(ART_DIR, "inline", `${entry.name}.generated.tsx`), inlineModuleSource({ name: entry.name, svg: item.svg, spotHex: item.spotHex, viewBox: [item.W, item.H] })]);
    }
  }
  files.push([path.join(ART_DIR, "manuscript-art-catalog.generated.ts"), catalogSource(MANUSCRIPT_ART_ENTRIES, rendered)]);
  files.push([path.join(ART_DIR, "manuscript-art-labels.generated.ts"), labelsSource(rendered)]);
  return { rendered, files };
}

function main() {
  const check = process.argv.includes("--check");
  const stale = [];
  const { files } = buildManuscriptArt();
  for (const [file, content] of files) {
    if (check) {
      let current = "";
      try { current = readFileSync(file, "utf8"); } catch { /* 없음 */ }
      if (current !== content) stale.push(path.relative(ROOT, file));
    } else {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, content);
      console.log(`${path.relative(ROOT, file)} ${Buffer.byteLength(content)}B`);
    }
  }
  if (stale.length > 0) {
    console.error(`다시 생성해야 하는 원고 그림: ${stale.join(", ")}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
