#!/usr/bin/env node
// 제품 화면 녹화 촬영기. 장면마다 테마(ink·paper) × 언어(ko·en) 네 판을 새 브라우저 문맥에서 찍는다.
// 사용: node scripts/footage/capture-footage.mjs <장면> --out <폴더> [--variants ink-ko,ink-en,paper-ko,paper-en] [--base http://127.0.0.1:5183] [--reopen]
// 산출: <폴더>/<판>/frames/*.png · frames.txt · capture-report.json, <폴더>/capture-summary.json
// --reopen: 판을 찍은 뒤 같은 문맥에서 언어만 바꿔 같은 편집기를 다시 여는 시간을 함께 잰다(측정만).
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { forbiddenOverlayCount, launchCaptureBrowser, openCaptureContext } from "./lib/capture-session.mjs";
import { createFrameRecorder } from "./lib/frame-recorder.mjs";

const VARIANTS = ["ink-ko", "ink-en", "paper-ko", "paper-en"];
const VIEWPORT = { width: 1440, height: 900 };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    variants: { type: "string", default: VARIANTS.join(",") },
    base: { type: "string", default: process.env.BASE ?? "http://127.0.0.1:5183" },
    reopen: { type: "boolean", default: false },
  },
});
const sceneId = positionals[0];
if (!sceneId || !values.out) {
  console.error("사용: node scripts/footage/capture-footage.mjs <장면> --out <폴더> [--variants …] [--base …] [--reopen]");
  process.exit(2);
}
const shot = await import(`./shots/${sceneId}.mjs`);
const outRoot = resolve(values.out);
const wanted = values.variants.split(",").map((name) => name.trim()).filter(Boolean);
for (const name of wanted) if (!VARIANTS.includes(name)) throw new Error(`모르는 판: ${name}`);

async function waitForQuiet(page, log) {
  const deadline = Date.now() + 30_000;
  let counts = await forbiddenOverlayCount(page);
  while (Date.now() < deadline && (counts.serviceChip || counts.toasts)) {
    await page.waitForTimeout(1000);
    counts = await forbiddenOverlayCount(page);
  }
  log(`overlay check ${JSON.stringify(counts)}`);
  return counts;
}

const summary = { scene: sceneId, base: values.base, startedAt: new Date().toISOString(), variants: [] };
const allStarted = Date.now();
const browser = await launchCaptureBrowser();
try {
  for (const name of wanted) {
    const [theme, lang] = name.split("-");
    const outDir = join(outRoot, name);
    mkdirSync(outDir, { recursive: true });
    const steps = [];
    const log = (line) => { steps.push(`${new Date().toISOString().slice(11, 19)} ${line}`); console.error(`[${name}] ${line}`); };
    const variantStarted = Date.now();
    const context = await openCaptureContext(browser, { theme, lang }, VIEWPORT);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error).slice(0, 160)));
    try {
      const opened = await shot.openScene(page, values.base, log);
      const prepared = await shot.prepareScene(page);
      const before = await waitForQuiet(page, log);
      await page.screenshot({ path: join(outDir, "probe-before.png") });
      const recorder = createFrameRecorder(page, outDir, prepared.clip);
      const performed = await shot.performScene({ page, context, recorder, box: prepared.box, viewport: VIEWPORT, log });
      const after = await forbiddenOverlayCount(page);
      const timeline = recorder.finish();
      await page.screenshot({ path: join(outDir, "probe-after.png") });
      let reopenMs = null;
      if (values.reopen) reopenMs = await shot.measureReopen(page, opened.url, lang === "ko" ? "en" : "ko");
      const report = {
        variant: name, theme, lang, openMs: opened.openMs, reopenMs, editorUrl: opened.url,
        clip: prepared.clip, box: prepared.box, viewport: VIEWPORT, dpr: 2,
        beats: performed.beats, savedSeen: performed.savedSeen,
        overlays: { before, after }, ...timeline,
        captureMs: Date.now() - variantStarted, errors: errors.slice(0, 12), steps,
      };
      writeFileSync(join(outDir, "capture-report.json"), JSON.stringify(report, null, 2));
      summary.variants.push({ variant: name, openMs: report.openMs, reopenMs, captureMs: report.captureMs, durationSec: report.durationSec, savedSeen: report.savedSeen, overlays: report.overlays });
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
summary.totalMs = Date.now() - allStarted;
summary.finishedAt = new Date().toISOString();
writeFileSync(join(outRoot, "capture-summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
