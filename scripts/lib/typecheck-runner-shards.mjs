import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, resolve } from "node:path";

import {
  assertCompleteCoverage,
  extractReusableCheckpoint,
  mergeDiagnostics,
  REPOSITORY_ROOT,
} from "./typecheck-shards-checkpoint.mjs";

export function validateRunnerShard(runnerShard) {
  if (!runnerShard) return null;
  const { index, count } = runnerShard;
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(count) || count < 2 || index < 1 || index > count) {
    throw new Error(`유효하지 않은 runnerShard 설정입니다: ${JSON.stringify(runnerShard)}`);
  }
  return { index, count };
}

// 선언을 건너뛰는 컴파일러 설정이어도 파일 누락 없이 검사 영수증에 포함한다.
// 선언이 수천 개 연속으로 나오는 경우 한 실행기에만 몰리지 않도록 먼저 분리한다.
export function sliceRunnerShardGroups(groups, runnerShard, identity) {
  const skipped = new Set(identity.files
    .filter((file) => (identity.options.skipLibCheck && file.declaration)
      || (identity.options.skipDefaultLibCheck && file.defaultLibrary))
    .map((file) => file.path));
  const declarations = [];
  const activeGroups = [];
  for (const group of groups) {
    const active = [];
    for (const path of group) {
      if (skipped.has(path)) declarations.push(path);
      else active.push(path);
    }
    if (active.length > 0) activeGroups.push(active);
  }
  const matchesShard = (_, index) => index % runnerShard.count === runnerShard.index - 1;
  const assigned = activeGroups.filter(matchesShard);
  const assignedDeclarations = declarations.filter(matchesShard);
  if (assignedDeclarations.length === 0) return assigned;
  if (assigned.length === 0) return [assignedDeclarations];
  // 별도 워커 초기화를 늘리지 않으면서 기존 활성 파일의 순서는 유지한다.
  const declarationCountPerGroup = Math.ceil(assignedDeclarations.length / assigned.length);
  return assigned.map((group, index) => [
    ...group,
    ...assignedDeclarations.slice(index * declarationCountPerGroup, (index + 1) * declarationCountPerGroup),
  ]);
}

// 시간 제한에 걸려도 마지막으로 완료한 샤드의 JSON을 잘라 쓰지 않는다.
export function writeCheckpointFile(path, payload) {
  const next = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(next, payload);
    renameSync(next, path);
  } finally {
    rmSync(next, { force: true });
  }
}

export function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeCheckpointFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

const RUNNER_SHARD_ARTIFACT_DIR_RE = /^core-typecheck-shard-(\d+)-(\d+)-(\d+)$/u;

function parseRunnerShardIndex(entryName, entryPath, shardCount) {
  const match = /^typecheck-shard-(.+)\.json$/u.exec(entryName);
  if (!match) return null;
  if (!/^\d+$/u.test(match[1])) {
    throw new Error(`잘못된 샤드 리포트 파일명입니다: ${entryPath}`);
  }
  const index = Number(match[1]);
  if (!Number.isSafeInteger(index) || index < 1 || index > shardCount) {
    throw new Error(`샤드 리포트 인덱스(${index})가 1..${shardCount} 범위를 벗어났습니다: ${entryPath}`);
  }
  return index;
}

function parseArtifactLocation(resolvedDir, entryPath, index) {
  const parentDir = dirname(entryPath);
  if (parentDir === resolvedDir) return { kind: "flat", runId: null, attempt: null };
  if (dirname(parentDir) !== resolvedDir) {
    throw new Error(`샤드 리포트는 아티팩트 하위 디렉터리 바로 아래에 있어야 합니다: ${entryPath}`);
  }
  const dirName = basename(parentDir);
  const match = RUNNER_SHARD_ARTIFACT_DIR_RE.exec(dirName);
  if (!match) {
    throw new Error(`잘못된 샤드 아티팩트 디렉터리 이름입니다(${dirName}): ${entryPath}`);
  }
  const dirShard = Number(match[1]);
  const attempt = Number(match[3]);
  if (!Number.isSafeInteger(dirShard) || dirShard !== index) {
    throw new Error(`아티팩트 디렉터리의 샤드 번호(${match[1]})가 파일 인덱스(${index})와 다릅니다: ${entryPath}`);
  }
  if (!Number.isSafeInteger(attempt) || attempt < 1) {
    throw new Error(`잘못된 샤드 아티팩트 시도 번호입니다(${match[3]}): ${entryPath}`);
  }
  return { kind: "artifact-subdir", runId: match[2], attempt };
}

function recordRunnerShardCandidate(state, resolvedDir, entryPath, index) {
  const location = parseArtifactLocation(resolvedDir, entryPath, index);
  if (state.layoutMode && state.layoutMode !== location.kind) {
    throw new Error(`평면 샤드 리포트와 아티팩트 하위 디렉터리를 함께 병합할 수 없습니다: ${entryPath}`);
  }
  state.layoutMode = location.kind;
  if (location.kind === "artifact-subdir") {
    if (state.runId !== null && state.runId !== location.runId) {
      throw new Error(`서로 다른 실행 ID(runId: ${state.runId}, ${location.runId})의 샤드 아티팩트를 함께 병합할 수 없습니다: ${entryPath}`);
    }
    state.runId = location.runId;
  }
  const existingList = state.candidatesByIndex.get(index) ?? [];
  for (const existing of existingList) {
    if (existing.attempt === null || location.attempt === null || existing.attempt === location.attempt) {
      throw new Error(`중복된 샤드 리포트 인덱스(${index}): ${existing.filePath}, ${entryPath}`);
    }
  }
  existingList.push({ filePath: entryPath, attempt: location.attempt });
  state.candidatesByIndex.set(index, existingList);
}

function collectRunnerShardFiles(dir, shardCount) {
  if (!Number.isSafeInteger(shardCount) || shardCount < 2) {
    throw new Error(`--shard-count는 2 이상의 정수여야 합니다: ${shardCount}`);
  }
  if (typeof dir !== "string" || dir.length === 0) {
    throw new Error("샤드 리포트 디렉터리를 지정하세요.");
  }
  const resolvedDir = resolve(REPOSITORY_ROOT, dir);
  if (!existsSync(resolvedDir) || !statSync(resolvedDir).isDirectory()) {
    throw new Error(`샤드 리포트 디렉터리를 찾을 수 없습니다: ${resolvedDir}`);
  }
  const state = { layoutMode: null, runId: null, candidatesByIndex: new Map() };
  const walk = (currentDir) => {
    const entries = readdirSync(currentDir, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name, "en"));
    for (const entry of entries) {
      const entryPath = resolve(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(entryPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const index = parseRunnerShardIndex(entry.name, entryPath, shardCount);
      if (index !== null) recordRunnerShardCandidate(state, resolvedDir, entryPath, index);
    }
  };
  walk(resolvedDir);
  const missing = [];
  for (let index = 1; index <= shardCount; index += 1) {
    if (!state.candidatesByIndex.has(index)) missing.push(index);
  }
  if (missing.length > 0 || state.candidatesByIndex.size !== shardCount) {
    throw new Error(`샤드 리포트가 불완전합니다(기대 ${shardCount}개, 발견 ${state.candidatesByIndex.size}개, 누락: ${missing.join(", ") || "없음"}).`);
  }
  return Array.from({ length: shardCount }, (_, idx) => {
    const candidates = state.candidatesByIndex.get(idx + 1);
    const chosen = candidates.reduce((best, candidate) => (
      (candidate.attempt ?? -1) > (best.attempt ?? -1) ? candidate : best
    ));
    let report;
    try {
      report = JSON.parse(readFileSync(chosen.filePath, "utf8"));
    } catch (error) {
      throw new Error(`샤드 리포트 JSON 파싱 실패(${chosen.filePath}): ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    return { filePath: chosen.filePath, report };
  });
}

function mergeReusedCompleteReports(entries, shardCount, expectedProject, reportPath) {
  const first = entries[0].report;
  for (let idx = 0; idx < entries.length; idx += 1) {
    const shardIndex = idx + 1;
    const shard = entries[idx].report;
    if (
      !shard
      || typeof shard !== "object"
      || shard.schemaVersion !== 1
      || shard.reusedComplete !== true
      || shard.complete !== true
      || shard.failure
      || !Array.isArray(shard.diagnostics)
      || shard.diagnostics.length > 0
    ) {
      throw new Error(`샤드 ${shardIndex}의 재사용 완료 리포트 형식이 올바르지 않습니다.`);
    }
    if (typeof shard.project !== "string" || shard.project.length === 0) {
      throw new Error(`샤드 ${shardIndex}의 project가 비어 있습니다.`);
    }
    if (expectedProject && shard.project !== expectedProject) {
      throw new Error(`샤드 ${shardIndex}의 project(${shard.project})가 기대(${expectedProject})와 다릅니다.`);
    }
    if (shard.project !== first.project || typeof shard.fingerprint !== "string" || shard.fingerprint !== first.fingerprint) {
      throw new Error(`샤드 ${shardIndex}의 project 또는 fingerprint가 일치하지 않습니다.`);
    }
    if (shard.runnerShard && (shard.runnerShard.index !== shardIndex || shard.runnerShard.count !== shardCount)) {
      throw new Error(`샤드 ${shardIndex}의 runnerShard 메타데이터가 일치하지 않습니다.`);
    }
    const check = extractReusableCheckpoint(shard, {
      project: shard.project,
      identity: shard.identity,
      fingerprint: shard.fingerprint,
    });
    if (check.mode !== "complete") {
      throw new Error(`샤드 ${shardIndex}의 재사용 완료 리포트가 완전성 검증을 통과하지 못했습니다.`);
    }
  }
  const canonical = structuredClone(first);
  delete canonical.reusedComplete;
  delete canonical.runnerShard;
  canonical.scope = "full";
  canonical.complete = true;
  if (reportPath) writeJsonAtomic(resolve(REPOSITORY_ROOT, reportPath), canonical);
  return canonical;
}

function identityTsVersion(report) {
  return report?.identity?.version ?? report?.identity?.typescriptVersion ?? report?.typescriptVersion;
}

function identityJsdocMode(report) {
  return report?.identity?.jsDocParsingMode ?? report?.identity?.jsdocMode;
}

function buildMergeReference(first, shardCount, expectedProject) {
  if (!first || typeof first !== "object" || first.schemaVersion !== 1 || first.scope !== "runner-shard" || first.complete !== false || first.failure) {
    throw new Error("샤드 1 리포트가 유효한 미완료 runner-shard 리포트가 아닙니다.");
  }
  if (typeof first.project !== "string" || first.project.length === 0) {
    throw new Error("샤드 1의 project가 누락되었습니다.");
  }
  if (expectedProject && first.project !== expectedProject) {
    throw new Error(`샤드 1의 project(${first.project})가 기대(${expectedProject})와 다릅니다.`);
  }
  if (typeof first.fingerprint !== "string" || first.fingerprint.length === 0) {
    throw new Error("샤드 1의 fingerprint가 누락되었습니다.");
  }
  if (!first.identity || typeof first.identity !== "object" || !Array.isArray(first.identity.files)) {
    throw new Error("샤드 1의 identity.files가 누락되었습니다.");
  }
  const tsVersion = identityTsVersion(first);
  if (typeof tsVersion !== "string" || tsVersion.length === 0) {
    throw new Error("샤드 1의 TypeScript 버전이 누락되었습니다.");
  }
  const expectedPaths = first.identity.files.map((file) => {
    if (!file || typeof file.path !== "string" || file.path.length === 0) {
      throw new Error("샤드 1의 identity.files 항목에 유효한 path가 없습니다.");
    }
    return file.path;
  });
  const expectedSet = new Set(expectedPaths);
  if (expectedSet.size !== expectedPaths.length) {
    throw new Error("샤드 1의 identity.files에 중복 경로가 있습니다.");
  }
  const preflight = first.phases?.preflight;
  const finalSnapshot = first.phases?.finalSnapshot;
  if (!preflight || preflight.fingerprint !== first.fingerprint || preflight.semanticAllowed !== true
    || !Array.isArray(preflight.diagnostics) || preflight.diagnostics.length > 0) {
    throw new Error("샤드 1의 preflight가 통과하지 않아 병합할 수 없습니다.");
  }
  if (!finalSnapshot || finalSnapshot.fingerprint !== first.fingerprint || finalSnapshot.fastVerified === false) {
    throw new Error("샤드 1의 finalSnapshot 검증이 누락되었거나 일치하지 않습니다.");
  }
  if (!first.runnerShard || first.runnerShard.count !== shardCount || first.runnerShard.index !== 1) {
    throw new Error("샤드 1의 runnerShard 메타데이터가 일치하지 않습니다.");
  }
  return {
    expectedProject,
    project: first.project,
    fingerprint: first.fingerprint,
    tsVersion,
    jsdocMode: identityJsdocMode(first),
    rawJsDocParsingMode: first.identity.jsDocParsingMode,
    rawJsdocMode: first.identity.jsdocMode,
    expectedPaths,
    expectedSet,
    fastVerified: Boolean(finalSnapshot.fastVerified),
    totalGroups: first.runnerShard.totalGroups,
    preflight,
  };
}

function validateShardReportForMerge(shard, shardIndex, shardCount, reference) {
  if (!shard || typeof shard !== "object" || shard.schemaVersion !== 1 || shard.scope !== "runner-shard" || shard.complete !== false || shard.failure) {
    throw new Error(`샤드 ${shardIndex}가 유효한 runner-shard 리포트가 아닙니다.`);
  }
  if (shard.project !== reference.project || (reference.expectedProject && shard.project !== reference.expectedProject)) {
    throw new Error(`샤드 ${shardIndex}의 project가 일치하지 않습니다.`);
  }
  if (shard.fingerprint !== reference.fingerprint) {
    throw new Error(`샤드 ${shardIndex}의 fingerprint가 일치하지 않습니다.`);
  }
  const shardTsVersion = identityTsVersion(shard);
  if (typeof shardTsVersion !== "string" || shardTsVersion !== reference.tsVersion
    || (shard.typescriptVersion !== undefined && shard.typescriptVersion !== shardTsVersion)
    || (shard.identity?.typescriptVersion !== undefined && shard.identity.typescriptVersion !== shardTsVersion)) {
    throw new Error(`샤드 ${shardIndex}의 TypeScript 버전이 일치하지 않습니다.`);
  }
  if (identityJsdocMode(shard) !== reference.jsdocMode
    || shard.identity?.jsDocParsingMode !== reference.rawJsDocParsingMode
    || shard.identity?.jsdocMode !== reference.rawJsdocMode) {
    throw new Error(`샤드 ${shardIndex}의 JSDoc 파싱 모드가 일치하지 않습니다.`);
  }
  if (!Array.isArray(shard.identity?.files) || shard.identity.files.length !== reference.expectedPaths.length) {
    throw new Error(`샤드 ${shardIndex}의 identity.files 길이가 일치하지 않습니다.`);
  }
  const shardPaths = new Set();
  for (const file of shard.identity.files) {
    if (!file || typeof file.path !== "string" || !reference.expectedSet.has(file.path) || shardPaths.has(file.path)) {
      throw new Error(`샤드 ${shardIndex}의 identity.files 경로 집합이 일치하지 않습니다.`);
    }
    shardPaths.add(file.path);
  }
  const preflight = shard.phases?.preflight;
  if (!preflight || preflight.fingerprint !== reference.fingerprint || preflight.semanticAllowed !== true
    || !Array.isArray(preflight.diagnostics) || preflight.diagnostics.length > 0) {
    throw new Error(`샤드 ${shardIndex}의 preflight가 허용 상태가 아닙니다.`);
  }
  const finalSnapshot = shard.phases?.finalSnapshot;
  if (!finalSnapshot || finalSnapshot.fingerprint !== reference.fingerprint || finalSnapshot.fastVerified === false
    || Boolean(finalSnapshot.fastVerified) !== reference.fastVerified) {
    throw new Error(`샤드 ${shardIndex}의 finalSnapshot 일관성 검증에 실패했습니다.`);
  }
  if (!shard.runnerShard || shard.runnerShard.count !== shardCount || shard.runnerShard.index !== shardIndex
    || shard.runnerShard.totalGroups !== reference.totalGroups) {
    throw new Error(`샤드 ${shardIndex}의 runnerShard 메타데이터가 일치하지 않습니다.`);
  }
  const semantic = shard.phases?.semantic;
  if (!semantic || semantic.checkedFiles !== semantic.expectedFiles
    || (shard.runnerShard.assignedFileCount !== undefined && semantic.expectedFiles !== shard.runnerShard.assignedFileCount)) {
    throw new Error(`샤드 ${shardIndex}의 semantic 검사 완료 수가 할당 수와 일치하지 않습니다.`);
  }
  if (!Array.isArray(shard.workers)) {
    throw new Error(`샤드 ${shardIndex}의 workers 배열이 누락되었습니다.`);
  }
  if (shard.workers.some((worker) => worker && worker.failed && !worker.retry)) {
    throw new Error(`샤드 ${shardIndex}에 실패한 워커가 남아 있습니다.`);
  }
  const completed = [];
  let checkedCount = 0;
  for (const worker of shard.workers) {
    if (!worker || worker.failed || worker.retry) continue;
    if (
      worker.fingerprint !== reference.fingerprint
      || !Array.isArray(worker.files)
      || worker.files.length === 0
      || worker.checked !== worker.files.length
      || !Array.isArray(worker.diagnostics)
    ) {
      throw new Error(`샤드 ${shardIndex}의 완료 워커 메타데이터가 유효하지 않습니다.`);
    }
    completed.push(worker);
    checkedCount += worker.files.length;
  }
  if (checkedCount !== semantic.checkedFiles) {
    throw new Error(`샤드 ${shardIndex}의 워커 검사 파일 수(${checkedCount})가 semantic.checkedFiles(${semantic.checkedFiles})와 다릅니다.`);
  }
  if (!Array.isArray(shard.diagnostics)) {
    throw new Error(`샤드 ${shardIndex}의 diagnostics가 누락되었습니다.`);
  }
  const shardExpectedDiag = mergeDiagnostics([preflight.diagnostics, ...completed.map((worker) => worker.diagnostics)]);
  if (JSON.stringify(mergeDiagnostics([shard.diagnostics])) !== JSON.stringify(shardExpectedDiag)) {
    throw new Error(`샤드 ${shardIndex}의 diagnostics가 워커 진단 합계와 일치하지 않습니다.`);
  }
  return completed;
}

/** 분산 러너 샤드 리포트(1..N)를 fail-closed 검증 후 단일 정본 리포트로 병합한다. */
export function mergeRunnerShardReports({ dir, shardCount, reportPath, project } = {}) {
  const entries = collectRunnerShardFiles(dir, shardCount);
  const expectedProject = project ? resolve(REPOSITORY_ROOT, project) : null;
  const anyReusedComplete = entries.some((entry) => entry.report?.reusedComplete === true);
  if (anyReusedComplete) {
    const allReusedComplete = entries.every(
      (entry) => entry.report?.reusedComplete === true
        && entry.report?.complete === true
        && Array.isArray(entry.report?.diagnostics)
        && entry.report.diagnostics.length === 0,
    );
    if (!allReusedComplete) {
      throw new Error("일부 샤드만 reusedComplete 상태여서 분산 병합할 수 없습니다.");
    }
    return mergeReusedCompleteReports(entries, shardCount, expectedProject, reportPath);
  }
  const first = entries[0].report;
  const reference = buildMergeReference(first, shardCount, expectedProject);
  const mergedWorkers = [];
  const mergedCheckedGroups = [];
  for (let idx = 0; idx < entries.length; idx += 1) {
    const completed = validateShardReportForMerge(entries[idx].report, idx + 1, shardCount, reference);
    for (const worker of completed) {
      mergedWorkers.push(worker);
      mergedCheckedGroups.push(worker.files);
    }
  }
  assertCompleteCoverage(reference.expectedPaths, mergedCheckedGroups);
  const mergedDiagnostics = mergeDiagnostics([
    reference.preflight.diagnostics,
    ...mergedWorkers.map((worker) => worker.diagnostics),
  ]);
  const finalSnapshot = reference.fastVerified
    ? { fingerprint: reference.fingerprint, fastVerified: true }
    : { fingerprint: reference.fingerprint };
  const mergedReport = {
    schemaVersion: 1,
    scope: "full",
    complete: mergedDiagnostics.length === 0,
    project: reference.project,
    typescriptVersion: reference.tsVersion,
    ...(first.limits ? { limits: first.limits } : {}),
    fingerprint: reference.fingerprint,
    identity: first.identity,
    phases: {
      preflight: reference.preflight,
      semantic: {
        checkedFiles: reference.expectedPaths.length,
        expectedFiles: reference.expectedPaths.length,
      },
      finalSnapshot,
    },
    workers: mergedWorkers,
    diagnostics: mergedDiagnostics,
  };
  if (reportPath) writeJsonAtomic(resolve(REPOSITORY_ROOT, reportPath), mergedReport);
  return mergedReport;
}
