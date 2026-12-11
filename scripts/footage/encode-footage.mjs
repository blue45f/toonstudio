#!/usr/bin/env node
// 촬영 프레임 → 웹용 무음 H.264(High@L4.0, crf 26, animation, faststart, 30fps) + 끝 프레임 WebP 포스터 + 매니페스트 + 장면 모듈.
// 판마다 d(16:10, 720·1440px)와 m(그리는 면만 4:5로 잘라 낸 720px)을 만든다.
// 사용: node scripts/footage/encode-footage.mjs <장면> --takes <촬영 폴더> [--ffmpeg /opt/homebrew/bin/ffmpeg] [--cwebp /opt/homebrew/bin/cwebp]
// 산출: apps/web/public/brand/footage/<장면>/<장면>-<ink|paper>-<ko|en>-<d|m>-<720|1440>.mp4 · .poster.webp · manifest.json
//       apps/web/src/shared/components/manuscript/footage/clips/<장면>.generated.ts
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { inspectMp4, isWebp } from "./lib/mp4-boxes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const VARIANTS = ["ink-ko", "ink-en", "paper-ko", "paper-en"];
const FPS = 30;
const MAX_BYTES = 1_048_576;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    takes: { type: "string" },
    ffmpeg: { type: "string", default: process.env.FFMPEG ?? "/opt/homebrew/bin/ffmpeg" },
    cwebp: { type: "string", default: process.env.CWEBP ?? "/opt/homebrew/bin/cwebp" },
  },
});
const sceneId = positionals[0];
if (!sceneId || !values.takes) {
  console.error("사용: node scripts/footage/encode-footage.mjs <장면> --takes <촬영 폴더>");
  process.exit(2);
}
const { scene } = await import(`./shots/${sceneId}.mjs`);
const takesRoot = resolve(values.takes);
const publicDir = join(repoRoot, "apps/web/public/brand/footage", sceneId);
const urlBase = `/brand/footage/${sceneId}`;
mkdirSync(publicDir, { recursive: true });

function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")}\n${result.stderr}`);
  return result.stdout;
}

const ffmpeg = (args) => run(values.ffmpeg, ["-v", "error", "-y", ...args]);
const h264 = ["-an", "-c:v", "libx264", "-profile:v", "high", "-level", "4.0", "-preset", "slow", "-crf", "26",
  "-tune", "animation", "-g", "60", "-r", String(FPS), "-pix_fmt", "yuv420p", "-movflags", "+faststart"];

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** 끝 프레임을 WebP 로. */
function poster(video, out, scaleWidth) {
  const png = out.replace(/\.webp$/u, ".last.png");
  ffmpeg(["-sseof", "-0.05", "-i", video, "-frames:v", "1", "-update", "1", ...(scaleWidth ? ["-vf", `scale=${scaleWidth}:-2:flags=lanczos`] : []), png]);
  run(values.cwebp, ["-quiet", "-q", "82", "-m", "6", png, "-o", out]);
  rmSync(png, { force: true });
}

const files = [];
function record(file, kind) {
  const bytes = statSync(file).size;
  const entry = { path: relative(join(repoRoot, "apps/web/public"), file).split("\\").join("/"), kind, bytes, sha256: sha256(file) };
  if (kind === "video") {
    const info = inspectMp4(readFileSync(file));
    Object.assign(entry, { durationSec: Number(info.durationSec.toFixed(3)), moovBeforeMdat: info.moovBeforeMdat, handlers: info.handlers });
    if (!info.moovBeforeMdat || info.handlers.includes("soun") || bytes > MAX_BYTES) throw new Error(`검사 실패: ${entry.path} ${JSON.stringify(info)}`);
  } else if (!isWebp(readFileSync(file))) {
    throw new Error(`WebP 아님: ${entry.path}`);
  }
  files.push(entry);
  return entry;
}

const variants = {};
let canonicalBeats = null;
let durationSec = null;
for (const name of VARIANTS) {
  const takeDir = join(takesRoot, name);
  const reportPath = join(takeDir, "capture-report.json");
  if (!existsSync(reportPath)) throw new Error(`촬영 기록 없음: ${reportPath}`);
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const total = report.frames / FPS;
  const ref = join(takeDir, "ref.mkv");
  // 무손실 기준본(2배 밀도 원본 그대로, 30fps)
  ffmpeg(["-f", "concat", "-safe", "0", "-i", join(takeDir, "frames.txt"), "-t", total.toFixed(6), "-vf", `fps=${FPS},format=yuv444p`, "-c:v", "ffv1", ref]);
  const stem = `${sceneId}-${name}`;
  const d720 = join(publicDir, `${stem}-d-720.mp4`);
  const d1440 = join(publicDir, `${stem}-d-1440.mp4`);
  const m720 = join(publicDir, `${stem}-m-720.mp4`);
  ffmpeg(["-i", ref, "-vf", "scale=720:-2:flags=lanczos", ...h264, d720]);
  ffmpeg(["-i", ref, "-vf", "scale=1440:-2:flags=lanczos", ...h264, d1440]);
  // 폰 판: 머리줄 아래 그리는 면(획 상자 가운데)을 4:5 로 잘라 720×900 으로. 원본은 2배 밀도.
  const frameW = report.clip.width * 2; const frameH = report.clip.height * 2;
  const cropTop = Math.round((scene.mobileCropTop ?? 0) * 2 / 2) * 2;
  const cropH = Math.floor((frameH - cropTop) / 10) * 10;
  const cropW = (cropH * 4) / 5;
  const centerX = (report.box.x + report.box.w / 2 - report.clip.x) * 2;
  const cropX = Math.round(Math.max(0, Math.min(frameW - cropW, centerX - cropW / 2)) / 2) * 2;
  ffmpeg(["-i", ref, "-vf", `crop=${cropW}:${cropH}:${cropX}:${cropTop},scale=720:900:flags=lanczos`, ...h264, m720]);
  const dPoster = join(publicDir, `${stem}-d.poster.webp`);
  const mPoster = join(publicDir, `${stem}-m.poster.webp`);
  poster(d1440, dPoster);
  poster(m720, mPoster);
  const d720Entry = record(d720, "video");
  record(d1440, "video");
  const m720Entry = record(m720, "video");
  record(dPoster, "poster");
  record(mPoster, "poster");
  rmSync(ref, { force: true });
  const mHeight = 900;
  variants[name] = {
    theme: name.split("-")[0], lang: name.split("-")[1], viewport: report.viewport, clip: report.clip, dpr: report.dpr,
    openMs: report.openMs, reopenMs: report.reopenMs, savedSeen: report.savedSeen, overlays: report.overlays,
    d: { src720: `${urlBase}/${stem}-d-720.mp4`, src1440: `${urlBase}/${stem}-d-1440.mp4`, poster: `${urlBase}/${stem}-d.poster.webp`, bytes: d720Entry.bytes, width: 720, height: Math.round((720 * frameH) / frameW / 2) * 2 },
    m: { src720: `${urlBase}/${stem}-m-720.mp4`, poster: `${urlBase}/${stem}-m.poster.webp`, bytes: m720Entry.bytes, width: 720, height: mHeight },
  };
  const beats = report.beats.map((beat) => ({ at: Number(beat.at.toFixed(2)), ko: beat.label.ko, en: beat.label.en }));
  canonicalBeats ??= beats;
  durationSec ??= Number(total.toFixed(2));
  if (JSON.stringify(beats) !== JSON.stringify(canonicalBeats)) throw new Error(`판마다 박자가 다릅니다: ${name}`);
}

const captureCommit = run("git", ["--no-optional-locks", "-C", repoRoot, "rev-parse", "HEAD"]).trim();
const manifest = {
  id: sceneId,
  footageKind: "product-screen-capture",
  route: scene.route,
  script: `scripts/footage/shots/${sceneId}.mjs`,
  captureCommit,
  encodedAt: new Date().toISOString(),
  fps: FPS,
  durationSec,
  label: scene.label,
  beats: canonicalBeats,
  sample: "새 빈 원고(사람·견본 그림 없음), 촬영 중 펜으로 그은 한 획",
  watch: "서비스 상태 확인 응답은 정상 고정값(scripts/footage/fixtures/service-health.json), 베타 안내는 확인한 상태",
  variants,
  files,
};
writeFileSync(join(publicDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

const fileLiteral = (file, pad) => [
  "{",
  `  src720: ${JSON.stringify(file.src720)},`,
  ...(file.src1440 ? [`  src1440: ${JSON.stringify(file.src1440)},`] : []),
  `  poster: ${JSON.stringify(file.poster)},`,
  `  bytes: ${file.bytes},`,
  `  width: ${file.width},`,
  `  height: ${file.height},`,
  "}",
].join(`\n${pad}`);
const variantLines = VARIANTS.map((name) => [
  `    "${name}": {`,
  `      d: ${fileLiteral(variants[name].d, "      ")},`,
  `      m: ${fileLiteral(variants[name].m, "      ")},`,
  "    },",
].join("\n")).join("\n");
const moduleText = `// 이 파일은 scripts/footage/encode-footage.mjs 가 만든다. 손으로 고치지 말고 다시 촬영·인코딩한다.
import type { FootageClip } from "../footage-types";

export const ${scene.exportName}: FootageClip = {
  id: ${JSON.stringify(sceneId)},
  durationSec: ${durationSec},
  label: { ko: ${JSON.stringify(scene.label.ko)}, en: ${JSON.stringify(scene.label.en)} },
  beats: [
${canonicalBeats.map((beat) => `    { at: ${beat.at}, label: { ko: ${JSON.stringify(beat.ko)}, en: ${JSON.stringify(beat.en)} } },`).join("\n")}
  ],
  variants: {
${variantLines}
  },
};
`;
const clipsDir = join(repoRoot, "apps/web/src/shared/components/manuscript/footage/clips");
mkdirSync(clipsDir, { recursive: true });
writeFileSync(join(clipsDir, `${sceneId}.generated.ts`), moduleText);
console.log(JSON.stringify({ scene: sceneId, durationSec, files: files.map((file) => `${file.path} ${file.bytes}`) }, null, 2));
