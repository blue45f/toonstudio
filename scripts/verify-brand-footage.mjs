#!/usr/bin/env node
// 제품 화면 녹화 점검(Node 만): apps/web/public/brand/footage/<장면>/manifest.json 마다
// 파일이 있고 sha256·바이트가 맞는지, 1MiB 이하인지, MP4 는 moov 가 mdat 앞·소리 트랙 0·길이 4~8초인지,
// 포스터는 WebP 인지, 장면마다 ink/paper × ko/en 네 판에 d·m 이 다 있는지 본다.
// 사용: node scripts/verify-brand-footage.mjs [--root <public 폴더>]
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { inspectMp4, isWebp } from "./footage/lib/mp4-boxes.mjs";

export const FOOTAGE_MAX_BYTES = 1_048_576;
export const FOOTAGE_MIN_SEC = 4;
export const FOOTAGE_MAX_SEC = 8;
const VARIANTS = ["ink-ko", "ink-en", "paper-ko", "paper-en"];

/** 한 장면 폴더를 검사해 문제 목록을 돌려준다(빈 배열이면 통과). */
export function verifyFootageScene(publicRoot, sceneDir) {
  const problems = [];
  const manifestPath = join(sceneDir, "manifest.json");
  if (!existsSync(manifestPath)) return [`${sceneDir}: manifest.json 없음`];
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const id = manifest.id ?? sceneDir;
  if (manifest.footageKind !== "product-screen-capture") problems.push(`${id}: footageKind 가 product-screen-capture 가 아님`);
  for (const name of VARIANTS) {
    const variant = manifest.variants?.[name];
    if (!variant?.d?.src720 || !variant.d.poster) problems.push(`${id}: ${name} d 판 없음`);
    if (!variant?.m?.src720 || !variant.m.poster) problems.push(`${id}: ${name} m 판 없음`);
  }
  const listed = new Set();
  for (const entry of manifest.files ?? []) {
    listed.add(`/${entry.path}`);
    const file = join(publicRoot, entry.path);
    if (!existsSync(file)) { problems.push(`${id}: 파일 없음 ${entry.path}`); continue; }
    const buffer = readFileSync(file);
    if (buffer.length !== entry.bytes) problems.push(`${id}: 바이트 불일치 ${entry.path} (${buffer.length} ≠ ${entry.bytes})`);
    if (buffer.length > FOOTAGE_MAX_BYTES) problems.push(`${id}: 1MiB 초과 ${entry.path} (${buffer.length})`);
    const digest = createHash("sha256").update(buffer).digest("hex");
    if (digest !== entry.sha256) problems.push(`${id}: sha256 불일치 ${entry.path}`);
    if (entry.path.endsWith(".mp4")) {
      const info = inspectMp4(buffer);
      if (info.topLevel[0] !== "ftyp") problems.push(`${id}: ftyp 가 맨 앞이 아님 ${entry.path}`);
      if (!info.moovBeforeMdat) problems.push(`${id}: moov 가 mdat 뒤(faststart 아님) ${entry.path}`);
      if (info.handlers.includes("soun")) problems.push(`${id}: 소리 트랙 있음 ${entry.path}`);
      if (!info.handlers.includes("vide")) problems.push(`${id}: 영상 트랙 없음 ${entry.path}`);
      if (!(info.durationSec >= FOOTAGE_MIN_SEC && info.durationSec <= FOOTAGE_MAX_SEC)) problems.push(`${id}: 길이 ${info.durationSec}초(4~8초 밖) ${entry.path}`);
    } else if (entry.path.endsWith(".webp")) {
      if (!isWebp(buffer)) problems.push(`${id}: WebP 머리 아님 ${entry.path}`);
    } else {
      problems.push(`${id}: 모르는 파일 종류 ${entry.path}`);
    }
  }
  for (const name of VARIANTS) {
    for (const width of ["d", "m"]) {
      const file = manifest.variants?.[name]?.[width];
      for (const url of [file?.src720, file?.src1440, file?.poster].filter(Boolean)) {
        if (!listed.has(url)) problems.push(`${id}: ${name} ${width} 의 ${url} 가 files 목록에 없음`);
      }
    }
  }
  return problems;
}

export function verifyBrandFootage(publicRoot) {
  const footageRoot = join(publicRoot, "brand", "footage");
  if (!existsSync(footageRoot)) return { scenes: 0, problems: [`${footageRoot} 없음`] };
  const scenes = readdirSync(footageRoot).filter((name) => statSync(join(footageRoot, name)).isDirectory());
  const problems = scenes.flatMap((name) => verifyFootageScene(publicRoot, join(footageRoot, name)));
  if (scenes.length === 0) problems.push("녹화 장면이 하나도 없음");
  return { scenes: scenes.length, problems };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { root: { type: "string" } } });
  const publicRoot = resolve(values.root ?? join(dirname(fileURLToPath(import.meta.url)), "..", "apps/web/public"));
  const { scenes, problems } = verifyBrandFootage(publicRoot);
  if (problems.length) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    process.exit(1);
  }
  console.log(`✓ 녹화 ${scenes}장면 점검 통과`);
}
