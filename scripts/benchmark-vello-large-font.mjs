#!/usr/bin/env node

// 실행: pnpm exec tsx scripts/benchmark-vello-large-font.mjs --baseline <이전 pkg>
//       --unoptimized <재사용 적용 전 pkg> --candidate <최종 pkg> [--font <AppleGothic.ttf>]
import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { cpus, platform, release } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { shapedTextSchema } from "../packages/studio-engine-vello/src/text.ts";
import { verticalShapedTextSchema } from "../packages/studio-engine-vello/src/text-vertical.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WARMUP = 30;
const SAMPLES = 160;
const FONT_SIZE = 32;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const SOURCE_FILES = [
  "scripts/benchmark-vello-large-font.mjs",
  "packages/studio-engine-vello/src/text.ts",
  "packages/studio-engine-vello/src/text-vertical.ts",
  "pnpm-lock.yaml",
];

async function sourceHashes() {
  return Object.fromEntries(await Promise.all(SOURCE_FILES.map(async (file) => [file, sha256(await readFile(join(ROOT, file)))])));
}

function argumentsFrom(argv) {
  const result = {
    font: "/System/Library/Fonts/Supplemental/AppleGothic.ttf",
    output: join(ROOT, "tests/benchmarks/results/vello-large-font-performance.json"),
  };
  const names = new Set(["baseline", "unoptimized", "candidate", "font", "output"]);
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index]?.replace(/^--/u, "");
    const value = argv[index + 1];
    if (!argv[index]?.startsWith("--") || !names.has(name) || !value || value.startsWith("--")) {
      throw new Error("--baseline, --unoptimized, --candidate 경로와 선택적 --font, --output 경로를 지정하세요.");
    }
    result[name] = resolve(value);
  }
  for (const name of ["baseline", "unoptimized", "candidate"]) {
    if (!result[name]) throw new Error(`--${name}에 검증할 실제 pkg 폴더를 지정하세요.`);
  }
  return result;
}

function statistics(samples) {
  if (samples.length !== SAMPLES || samples.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new Error("유효한 양수 원시 표본 160개가 필요합니다. 측정을 다시 실행하세요.");
  }
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    p50: sorted[Math.floor(sorted.length * 0.5)],
    p95: sorted[Math.floor(sorted.length * 0.95)],
    p99: sorted[Math.floor(sorted.length * 0.99)],
    max: sorted.at(-1),
  };
}

async function loadArtifact(label, directory) {
  const paths = {
    js: await realpath(join(directory, "studio_engine_vello.js")),
    wasm: await realpath(join(directory, "studio_engine_vello_bg.wasm")),
  };
  const [jsBytes, wasmBytes] = await Promise.all([readFile(paths.js), readFile(paths.wasm)]);
  const module = await import(pathToFileURL(paths.js).href);
  module.initSync({ module: wasmBytes });
  return {
    label, paths, module,
    evidence: { wasmSha256: sha256(wasmBytes), wasmBytes: wasmBytes.length, jsSha256: sha256(jsBytes) },
  };
}

function rawShape(artifact, entry, direction) {
  const json = direction === "vertical"
    ? artifact.module.shape_text_vertical_json(entry.text, entry.bytes, FONT_SIZE, entry.limit)
    : artifact.module.shape_text_json(entry.text, entry.bytes, FONT_SIZE, entry.limit);
  return JSON.parse(json);
}

function shape(artifact, entry, direction) {
  return (direction === "vertical" ? verticalShapedTextSchema : shapedTextSchema).parse(rawShape(artifact, entry, direction));
}

function exactOutputs(before, after, entries, direction) {
  return entries.map((entry) => {
    const leftRaw = rawShape(before, entry, direction);
    const rightRaw = rawShape(after, entry, direction);
    if (!isDeepStrictEqual(leftRaw, rightRaw)) throw new Error(`${entry.id}: 정규화 전 원본 JSON이 달라졌습니다.`);
    const schema = direction === "vertical" ? verticalShapedTextSchema : shapedTextSchema;
    const left = schema.parse(leftRaw);
    const right = schema.parse(rightRaw);
    if (!isDeepStrictEqual(left, right)) throw new Error(`${entry.id}: 글리프·좌표·윤곽이 달라졌습니다.`);
    if (left.glyphs.length !== [...entry.text].length
      || left.glyphs.some((glyph) => glyph.id <= 0 || glyph.path.verbs.length === 0)) {
      throw new Error(`${entry.id}: 글리프가 누락되거나 빈 윤곽입니다. 폰트 입력을 확인하세요.`);
    }
    return {
      id: entry.id, glyphs: left.glyphs.length, rawJsonValueEquality: true,
      rawJsonBeforeSha256: sha256(JSON.stringify(leftRaw)), rawJsonAfterSha256: sha256(JSON.stringify(rightRaw)),
      glyphOutputSha256: sha256(JSON.stringify(left)),
    };
  });
}

function comparePair(before, after, entries, direction) {
  const glyphsBefore = exactOutputs(before, after, entries, direction);
  const run = (artifact) => { for (const entry of entries) shape(artifact, entry, direction); };
  for (let index = 0; index < WARMUP; index += 1) {
    run(before);
    run(after);
  }
  const samples = [[], []];
  const pair = [before, after];
  for (let index = 0; index < SAMPLES; index += 1) {
    // AB/BA를 같은 횟수로 실행해 항상 뒤에 실행되는 산출물이 생기지 않게 한다.
    for (const artifactIndex of index % 2 === 0 ? [0, 1] : [1, 0]) {
      const started = performance.now();
      run(pair[artifactIndex]);
      samples[artifactIndex].push(performance.now() - started);
    }
  }
  const glyphsAfter = exactOutputs(before, after, entries, direction);
  if (!isDeepStrictEqual(glyphsBefore, glyphsAfter)) throw new Error("반복 실행 뒤 셰이핑 결과가 달라졌습니다.");
  return {
    before: before.label, after: after.label, direction,
    warmupRounds: WARMUP, samplesPerArtifact: SAMPLES, balancedOrder: { beforeFirst: 80, afterFirst: 80 },
    cases: entries.map(({ id, text, font, limit }) => ({ id, text, font, fontSizePx: FONT_SIZE, limitPx: limit })),
    exactGlyphEquality: true, glyphEvidence: glyphsBefore,
    latencyMs: pair.map((artifact, index) => ({
      artifact: artifact.label, ...statistics(samples[index]), rawSamplesMs: samples[index],
    })),
    pairedAfterBeforeRatio: statistics(samples[1].map((value, index) => value / samples[0][index])),
  };
}

async function main() {
  const options = argumentsFrom(process.argv.slice(2));
  const sourcesBefore = await sourceHashes();
  const [cjk, roboto] = await Promise.all([
    readFile(options.font), readFile(join(ROOT, "tests/corpus/text/fonts/Roboto-Regular.ttf")),
  ]);
  const artifacts = [];
  for (const label of ["baseline", "unoptimized", "candidate"]) {
    artifacts.push(await loadArtifact(label, options[label]));
  }
  if (new Set(artifacts.map((artifact) => artifact.paths.js)).size !== artifacts.length
    || new Set(artifacts.map((artifact) => artifact.evidence.wasmSha256)).size !== artifacts.length) {
    throw new Error("이전·미최적화·최종 산출물은 서로 다른 실제 JS/WASM 경로여야 합니다.");
  }
  const entries = [
    { id: "cjk-tate-chu-yoko", text: "세로쓰기2026。한글", bytes: cjk, font: "cjk", limit: 104 },
    ...["1", "12", "123", "2026", "12345"].map((text) => ({
      id: `roboto-${text}`, text, bytes: roboto, font: "roboto", limit: 300,
    })),
  ];
  const [baseline, unoptimized, candidate] = artifacts;
  const vertical = {
    shippedToCandidate: comparePair(baseline, candidate, entries, "vertical"),
    unoptimizedToCandidate: comparePair(unoptimized, candidate, entries, "vertical"),
  };
  const horizontalFreshInitialization = ["한", "2026"].map((text) => comparePair(
    baseline, candidate,
    [{ id: `cjk-horizontal-${text === "한" ? "hangul" : "digits"}`, text, bytes: cjk, font: "cjk", limit: 1000 }],
    "horizontal",
  ));
  for (const artifact of artifacts) {
    const [jsBytes, wasmBytes] = await Promise.all([readFile(artifact.paths.js), readFile(artifact.paths.wasm)]);
    if (sha256(jsBytes) !== artifact.evidence.jsSha256 || sha256(wasmBytes) !== artifact.evidence.wasmSha256) {
      throw new Error(`${artifact.label}: 측정 도중 산출물이 변경됐습니다. 빌드가 끝난 뒤 다시 측정하세요.`);
    }
  }
  if (!isDeepStrictEqual(sourcesBefore, await sourceHashes())) {
    throw new Error("측정 도중 실행기·제품 검증·lockfile이 변경됐습니다. 변경이 끝난 뒤 다시 측정하세요.");
  }
  const report = {
    schema: "toon-vello-large-font-performance-v1", generatedAtUtc: new Date().toISOString(),
    runtime: { node: process.version, platform: `${platform()} ${release()}`, cpu: cpus()[0]?.model ?? "unknown" },
    runner: { files: sourcesBefore },
    scope: "동일 Node 프로세스의 실제 CPU WASM 셰이핑·JSON 파싱·제품 Zod 검증, 폰트 입력과 실행 순서 고정",
    fonts: {
      cjk: { file: basename(options.font), bytes: cjk.length, sha256: sha256(cjk) },
      roboto: { file: "Roboto-Regular.ttf", bytes: roboto.length, sha256: sha256(roboto) },
    },
    artifacts: Object.fromEntries(artifacts.map((artifact) => [artifact.label, artifact.evidence])),
    vertical, horizontalFreshInitialization,
    limitations: [
      "지연 시간은 실측 시점의 시스템 부하 영향을 받는다. 이 결과는 전체 편집기나 GPU 성능 동등성을 주장하지 않는다.",
      "미최적화 산출물과 최종 산출물을 별도로 기록한다. 세로쓰기 호출 안의 폰트/AAT 문맥만 재사용하며 전역 캐시는 두지 않는다.",
      "단일 가로쓰기 호출의 새 AAT 초기화 비용은 별도 측정값으로 남긴다. 모든 텍스트 작업이 이전과 같은 속도라는 주장은 하지 않는다.",
      "시스템 폰트 바이트는 저장소에 복사하지 않는다. 동일 입력 여부는 기록된 SHA-256으로 검증한다.",
    ],
  };
  await mkdir(dirname(options.output), { recursive: true });
  await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    output: options.output, exactGlyphEquality: true,
    shippedToCandidateRatio: vertical.shippedToCandidate.pairedAfterBeforeRatio,
    unoptimizedToCandidateRatio: vertical.unoptimizedToCandidate.pairedAfterBeforeRatio,
    horizontalFreshInitialization: horizontalFreshInitialization.map((entry) => ({
      id: entry.cases[0].id, pairedAfterBeforeRatio: entry.pairedAfterBeforeRatio,
    })),
  }, null, 2));
}

try { await main(); } catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
