import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveRequiredTargets } from "../run-core-vitest.mjs";

const DEFAULT_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const JSDOM_ENV_HEADER = /(?:^|\n)\s*(?:\/\/|\/?\*+)\s*@vitest-environment\s+jsdom\b/u;
const WORKER_INCOMPATIBLE_NODE_CALL = /(?:^|[^\w.])process\.(?:chdir|exit)\s*\(/u;

export const DEFAULT_FORKS_ONLY_NODE_FILES = Object.freeze([]);
export const DEFAULT_JSDOM_BATCH_COUNT = 2;
// Bound the lifetime of a jsdom Vitest process as the mandatory list grows. A fresh
// invocation drops its transformation/module graph and worker heaps without increasing heap limits.
export const MAX_JSDOM_FILES_PER_BATCH = 32;
export const DEFAULT_SHARD_MAX_WORKERS = 4;

/** Classify a studio-foundation test file into its safest Vitest worker pool. */
export function classifyStudioFoundationFile(
  file,
  source,
  { workerIncompatibleFiles = DEFAULT_FORKS_ONLY_NODE_FILES } = {},
) {
  if (JSDOM_ENV_HEADER.test(source)) return "jsdom";
  const incompatible = workerIncompatibleFiles instanceof Set
    ? workerIncompatibleFiles
    : new Set(workerIncompatibleFiles);
  if (incompatible.has(file) || WORKER_INCOMPATIBLE_NODE_CALL.test(source)) {
    return "node-forks";
  }
  return "node-threads";
}
/** Split sorted test targets into balanced contiguous batches for heap isolation. */
export function splitIntoBalancedBatches(items, batchCount) {
  if (items.length === 0) return [];
  const count = Math.max(1, Math.min(batchCount, items.length));
  const baseSize = Math.floor(items.length / count);
  const remainder = items.length % count;
  const batches = [];
  let offset = 0;
  for (let index = 0; index < count; index += 1) {
    const size = baseSize + (index < remainder ? 1 : 0);
    batches.push(items.slice(offset, offset + size));
    offset += size;
  }
  return batches;
}

/** Partition expanded files into Node threads, Node forks fallback, and jsdom lanes. */
export function partitionStudioFoundationFiles(
  files,
  { cwd = DEFAULT_ROOT, readFile = readFileSync, workerIncompatibleFiles = DEFAULT_FORKS_ONLY_NODE_FILES } = {},
) {
  const incompatible = workerIncompatibleFiles instanceof Set ? workerIncompatibleFiles : new Set(workerIncompatibleFiles);
  const buckets = { nodeThreadsFiles: [], nodeForksFiles: [], jsdomFiles: [] };
  for (const file of files) {
    const source = readFile(resolve(cwd, file), "utf8");
    const lane = classifyStudioFoundationFile(file, source, { workerIncompatibleFiles: incompatible });
    if (lane === "jsdom") buckets.jsdomFiles.push(file);
    else if (lane === "node-forks") buckets.nodeForksFiles.push(file);
    else buckets.nodeThreadsFiles.push(file);
  }
  return buckets;
}
function assertExactBatchCoverage(expectedFiles, batches) {
  const seen = new Set();
  for (const file of batches.flat()) {
    if (seen.has(file)) {
      throw new Error(`Duplicate studio-foundation batch target: ${file}`);
    }
    seen.add(file);
  }
  if (seen.size !== expectedFiles.length || expectedFiles.some((file) => !seen.has(file))) {
    throw new Error(`studio-foundation batch coverage mismatch (${seen.size}/${expectedFiles.length})`);
  }
}

function buildVitestBatchCommand(label, files, pool, maxWorkers) {
  return {
    label: `${label} (${files.length} files, --pool=${pool}, --maxWorkers=${maxWorkers})`,
    argv: ["pnpm", "exec", "vitest", "run", ...files, `--pool=${pool}`, `--maxWorkers=${maxWorkers}`],
  };
}

function collectBatchCommands({ shardName, nodeThreadsFiles, nodeForksFiles, jsdomBatches, maxWorkers }) {
  const commands = [];
  if (nodeThreadsFiles.length > 0) {
    commands.push(buildVitestBatchCommand(`Vitest shard ${shardName} [node threads]`, nodeThreadsFiles, "threads", maxWorkers));
  }
  if (nodeForksFiles.length > 0) {
    commands.push(buildVitestBatchCommand(`Vitest shard ${shardName} [node forks]`, nodeForksFiles, "forks", maxWorkers));
  }
  jsdomBatches.forEach((batch, index) => {
    commands.push(buildVitestBatchCommand(`Vitest shard ${shardName} [jsdom batch ${index + 1}/${jsdomBatches.length}]`, batch, "forks", maxWorkers));
  });
  return commands;
}

/** Build split Vitest invocations for a named CI shard across Node and jsdom lanes. */
export function buildShardVitestCommands(shardName, targets, options = {}) {
  const {
    cwd = DEFAULT_ROOT,
    exists = existsSync,
    glob = globSync,
    stat = statSync,
    readFile = readFileSync,
    excludeTargets = [],
    workerIncompatibleFiles = DEFAULT_FORKS_ONLY_NODE_FILES,
    jsdomBatchCount,
    maxWorkers = DEFAULT_SHARD_MAX_WORKERS,
    foundationPart,
  } = options;
  const excluded = new Set(excludeTargets);
  const runnableFiles = resolveRequiredTargets(targets, { cwd, exists, glob, stat }).filter((file) => !excluded.has(file));
  const buckets = partitionStudioFoundationFiles(runnableFiles, {
    cwd,
    readFile,
    workerIncompatibleFiles,
  });
  if (foundationPart !== undefined && (shardName !== "studio-foundation" || ![1, 2].includes(foundationPart))) {
    throw new Error("Invalid studio-foundation parallel part; expected 1 or 2");
  }
  // 각 환경의 파일을 별도로 균등 분할해 풀·최대 worker·jsdom 배치 상한을 유지한다.
  const poolFiles = [buckets.nodeThreadsFiles, buckets.nodeForksFiles, buckets.jsdomFiles];
  const halves = foundationPart === undefined ? undefined
    : poolFiles.map((files) => splitIntoBalancedBatches(files, 2));
  if (halves) assertExactBatchCoverage(runnableFiles, halves.flat());
  const [nodeThreadsFiles, nodeForksFiles, jsdomFiles] = halves
    ? halves.map((partitions) => partitions[foundationPart - 1] ?? []) : poolFiles;
  const selectedFiles = [...nodeThreadsFiles, ...nodeForksFiles, ...jsdomFiles];
  if (foundationPart !== undefined && selectedFiles.length === 0) {
    throw new Error(`Empty studio-foundation parallel part ${foundationPart}`);
  }
  const requestedJsdomBatchCount = jsdomBatchCount
    ?? (shardName === "studio-foundation" ? DEFAULT_JSDOM_BATCH_COUNT : 1);
  const effectiveJsdomBatchCount = Math.max(
    requestedJsdomBatchCount,
    Math.ceil(jsdomFiles.length / MAX_JSDOM_FILES_PER_BATCH),
  );
  const jsdomBatches = splitIntoBalancedBatches(jsdomFiles, effectiveJsdomBatchCount);
  assertExactBatchCoverage(halves ? selectedFiles : runnableFiles, [nodeThreadsFiles, nodeForksFiles, ...jsdomBatches]);
  return collectBatchCommands({ shardName, nodeThreadsFiles, nodeForksFiles, jsdomBatches, maxWorkers });
}

/** Build split Vitest invocations preserving exact target coverage across Node and jsdom lanes. */
export function buildStudioFoundationCommands(targets, options = {}) {
  return buildShardVitestCommands(options.shardName ?? "studio-foundation", targets, options);
}
