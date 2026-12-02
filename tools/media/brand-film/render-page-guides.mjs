import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(cwd, "../../../apps/web/public/brand/page-guides");
const publicDirectory = `--public-dir=${resolve(cwd, "../../../apps/web/public")}`;
const executable = resolve(cwd, "node_modules/.bin/remotion");

const PRESET_TARGETS = [
  { presetId: "integrations-mcp", outputFileName: "integrations-mcp.mp4" },
  { presetId: "multi-device-watch", outputFileName: "multi-device-watch.mp4" },
  { presetId: "studio-drawing", outputFileName: "studio-manual.mp4" },
  { presetId: "benchmarks-verify", outputFileName: "benchmarks-verify.mp4" },
  { presetId: "bg3d-staging", outputFileName: "bg3d-staging.mp4" },
  { presetId: "story-discover", outputFileName: "story-discover.mp4" },
  { presetId: "market-browse", outputFileName: "market-browse.mp4" },
  { presetId: "ranking-charts", outputFileName: "ranking-charts.mp4" },
];

const requestedFilter = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const targets = requestedFilter.length > 0
  ? PRESET_TARGETS.filter((entry) => requestedFilter.includes(entry.presetId))
  : PRESET_TARGETS;

if (targets.length === 0) {
  throw new Error(`일치하는 PageIntroGuideClip 프리셋이 없습니다: ${requestedFilter.join(", ")}`);
}

mkdirSync(outputDir, { recursive: true });

for (const target of targets) {
  const outPath = resolve(outputDir, target.outputFileName);
  const result = spawnSync(
    executable,
    [
      "render",
      "src/index.tsx",
      "PageIntroGuideClip",
      outPath,
      `--props=${JSON.stringify({ presetId: target.presetId })}`,
      "--codec=h264",
      "--crf=29",
      "--muted",
      "--concurrency=2",
      "--log=error",
      publicDirectory,
    ],
    { cwd, stdio: "inherit", timeout: 300_000 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`PageIntroGuideClip(${target.presetId}) 렌더 실패 (code ${result.status})`);
  }
}
