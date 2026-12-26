import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { totalmem } from "node:os";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { getHeapStatistics } from "node:v8";

import { CoreMinimumHeapUnavailableError, evaluateWorkerMemoryHeadroom, readHostAvailableMemoryBytes, resolveWorkerRecycleThresholds } from "./lib/typecheck-memory-budget.mjs";

const require = createRequire(import.meta.url);
let cachedTypeScript = null;

function getTypeScript() {
  return (cachedTypeScript ??= require("typescript"));
}

const digest = (value) => createHash("sha256").update(value).digest("hex");
const digestUtf8 = (text) => createHash("sha256").update(text, "utf8").digest("hex");

/** 진단 체인과 관련 위치를 보존하고 SourceFile AST 자체는 프로세스 밖으로 보내지 않는다. */
export function serializeDiagnostic(diagnostic) {
  const ts = getTypeScript();
  const record = {
    code: diagnostic.code,
    category: diagnostic.category,
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
  };
  if (diagnostic.file) record.file = resolve(diagnostic.file.fileName);
  if (diagnostic.start !== undefined) {
    record.start = diagnostic.start;
    if (diagnostic.file) {
      const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
      record.line = position.line + 1;
      record.column = position.character + 1;
    }
  }
  if (diagnostic.length !== undefined) record.length = diagnostic.length;
  if (diagnostic.relatedInformation?.length) {
    record.relatedInformation = diagnostic.relatedInformation.map(serializeDiagnostic);
  }
  return record;
}

function assertReadOnlyMode(options) {
  if (options.noEmit !== true || options.incremental || options.composite
    || options.declaration || options.emitDeclarationOnly) {
    throw new Error("이 검증기는 noEmit:true, incremental/composite/declaration 비활성 프로젝트 전용입니다. 기존 tsc로 해당 프로젝트를 검사하세요.");
  }
}

export function loadFullProgram(project, cwd) {
  const ts = getTypeScript();
  const reads = new Map();
  // 전체 파일 본문(text)을 Map에 중복 보관하지 않고 길이·바이트·해시 메타만 유지해
  // 대규모 모노레포(3만+ 파일) 로드 시 불필요한 힙 점유를 줄인다.
  const readMeta = new Map();
  const read = (path) => {
    const text = ts.sys.readFile(path);
    if (text !== undefined) {
      const resolvedPath = resolve(path);
      const sha256 = digestUtf8(text);
      const bytes = Buffer.byteLength(text, "utf8");
      reads.set(resolvedPath, sha256);
      readMeta.set(resolvedPath, { sha256, bytes, length: text.length });
    }
    return text;
  };
  const loaded = ts.readConfigFile(project, read);
  const parseHost = { ...ts.sys, readFile: read };
  const parsed = ts.parseJsonConfigFileContent(loaded.config ?? {}, parseHost, dirname(project), undefined, project);
  if (loaded.error) parsed.errors.unshift(loaded.error);
  // CLI와 같은 기본 parent-node 생성 정책을 사용한다. 바인더가 필요한 부모를 설정한다.
  const host = ts.createCompilerHost(parsed.options);
  // TypeScript CLI와 같은 오류 검사용 JSDoc만 파싱하며 JS의 타입 주석은 보존한다.
  host.jsDocParsingMode = ts.JSDocParsingMode.ParseForTypeErrors;
  // getSourceFile는 생성 당시 host.readFile을 호출한다. 모든 읽기 입력의 해시를 보존한다.
  host.readFile = read;
  host.getCurrentDirectory = () => cwd;
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
    projectReferences: parsed.projectReferences,
    configFileParsingDiagnostics: parsed.errors,
    host,
  });
  const files = program.getSourceFiles().map((file) => {
    const resolvedPath = resolve(file.fileName);
    const meta = readMeta.get(resolvedPath);
    const sameLength = meta !== undefined && meta.length === file.text.length;
    if (sameLength) {
      return {
        path: resolvedPath,
        bytes: meta.bytes,
        sha256: meta.sha256,
        declaration: file.isDeclarationFile,
        defaultLibrary: program.isSourceFileDefaultLibrary(file),
      };
    }
    return {
      path: resolvedPath,
      bytes: Buffer.byteLength(file.text, "utf8"),
      sha256: digestUtf8(file.text),
      declaration: file.isDeclarationFile,
      defaultLibrary: program.isSourceFileDefaultLibrary(file),
    };
  }).sort((left, right) => left.path.localeCompare(right.path, "en"));
  readMeta.clear();
  const options = { ...parsed.options };
  delete options.configFile;
  const inputs = [...reads].sort(([left], [right]) => left.localeCompare(right, "en"));
  reads.clear();
  const identity = {
    version: ts.version,
    jsDocParsingMode: host.jsDocParsingMode,
    cwd,
    project,
    roots: [...parsed.fileNames].map((file) => resolve(file)).sort(),
    options,
    references: parsed.projectReferences ?? [],
    files,
    inputs,
  };
  return { program, identity, fingerprint: digest(JSON.stringify(identity)) };
}

/**
 * 전체 TS AST를 다시 파싱하지 않고 tsconfig·루트 목록·읽기 입력 전체의 SHA-256을 대조한다.
 * 파일 1바이트 변경, 신규 파일 추가, 삭제, 옵션 변경, TS 버전·경로 변경, 체크포인트 변조가
 * 하나라도 있으면 fail-closed({ matched: false })를 반환한다.
 */
export function verifyProgramInputsSnapshot(project, cwd, expectedIdentity, expectedFingerprint) {
  const ts = getTypeScript();
  if (
    !expectedIdentity
    || typeof expectedIdentity !== "object"
    || typeof expectedFingerprint !== "string"
    || !Array.isArray(expectedIdentity.roots)
    || !Array.isArray(expectedIdentity.inputs)
    || expectedIdentity.inputs.length === 0
    || !Array.isArray(expectedIdentity.files)
    || !expectedIdentity.options
    || typeof expectedIdentity.options !== "object"
  ) {
    return { matched: false, reason: "invalid-identity" };
  }
  const resolvedProject = resolve(project);
  const resolvedCwd = resolve(cwd);
  if (
    expectedIdentity.version !== ts.version
    || resolve(String(expectedIdentity.project ?? "")) !== resolvedProject
    || resolve(String(expectedIdentity.cwd ?? "")) !== resolvedCwd
  ) {
    return { matched: false, reason: "metadata-mismatch" };
  }
  if (expectedIdentity.jsDocParsingMode !== ts.JSDocParsingMode.ParseForTypeErrors) {
    return { matched: false, reason: "jsdoc-parsing-mode-mismatch" };
  }
  if (digest(JSON.stringify(expectedIdentity)) !== expectedFingerprint) {
    return { matched: false, reason: "fingerprint-mismatch" };
  }

  const configReads = new Map();
  const readConfig = (filePath) => {
    const text = ts.sys.readFile(filePath);
    if (text !== undefined) {
      configReads.set(resolve(filePath), digest(Buffer.from(text, "utf8")));
    }
    return text;
  };
  const loaded = ts.readConfigFile(resolvedProject, readConfig);
  const parseHost = { ...ts.sys, readFile: readConfig };
  const parsed = ts.parseJsonConfigFileContent(
    loaded.config ?? {},
    parseHost,
    dirname(resolvedProject),
    undefined,
    resolvedProject,
  );
  if (loaded.error) parsed.errors.unshift(loaded.error);
  if (parsed.errors.length > 0) return { matched: false, reason: "config-errors" };
  assertReadOnlyMode(parsed.options);

  const currentRoots = [...parsed.fileNames].map((file) => resolve(file)).sort();
  if (currentRoots.length !== expectedIdentity.roots.length) {
    return { matched: false, reason: "roots-length-mismatch" };
  }
  for (let index = 0; index < currentRoots.length; index += 1) {
    if (currentRoots[index] !== expectedIdentity.roots[index]) {
      return { matched: false, reason: "roots-mismatch" };
    }
  }

  const currentOptions = { ...parsed.options };
  delete currentOptions.configFile;
  if (JSON.stringify(currentOptions) !== JSON.stringify(expectedIdentity.options)) {
    return { matched: false, reason: "options-mismatch" };
  }
  if (JSON.stringify(parsed.projectReferences ?? []) !== JSON.stringify(expectedIdentity.references ?? [])) {
    return { matched: false, reason: "references-mismatch" };
  }

  const checkedInputs = new Map();
  for (const entry of expectedIdentity.inputs) {
    if (!Array.isArray(entry) || entry.length !== 2) {
      return { matched: false, reason: "invalid-input-entry" };
    }
    const [filePath, expectedSha] = entry;
    const text = ts.sys.readFile(filePath);
    if (text === undefined) return { matched: false, reason: "missing-input" };
    const actualSha = digest(Buffer.from(text, "utf8"));
    if (actualSha !== expectedSha) return { matched: false, reason: "input-sha-mismatch" };
    checkedInputs.set(filePath, actualSha);
  }

  for (const [cfgPath, cfgSha] of configReads) {
    if (checkedInputs.get(cfgPath) !== cfgSha) {
      return { matched: false, reason: "config-read-mismatch" };
    }
  }

  for (const file of expectedIdentity.files) {
    if (!file || typeof file.path !== "string" || typeof file.sha256 !== "string") {
      return { matched: false, reason: "invalid-file-entry" };
    }
    if (checkedInputs.get(file.path) === file.sha256) continue;
    const text = ts.sys.readFile(file.path);
    if (text === undefined) return { matched: false, reason: "missing-file" };
    if (digest(Buffer.from(text, "utf8")) !== file.sha256) {
      return { matched: false, reason: "file-sha-mismatch" };
    }
  }

  return {
    matched: true,
    identity: expectedIdentity,
    fingerprint: expectedFingerprint,
  };
}

/** CLI noEmit의 진단 단계 순서를 유지한다. 구문 오류 때 의미 검사를 통과했다고 기록하지 않는다. */
export function preflightDiagnostics(program) {
  const ts = getTypeScript();
  const diagnostics = [...program.getConfigFileParsingDiagnostics()];
  const configCount = diagnostics.length;
  diagnostics.push(...program.getSyntacticDiagnostics());
  if (diagnostics.length === configCount) {
    diagnostics.push(...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics());
  }
  return {
    diagnostics: ts.sortAndDeduplicateDiagnostics(diagnostics).map(serializeDiagnostic),
    semanticAllowed: diagnostics.length === configCount,
  };
}

function executePhaseOnLoaded(loaded, job) {
  const { program, identity, fingerprint } = loaded;
  assertReadOnlyMode(program.getCompilerOptions());
  if (job.fingerprint && fingerprint !== job.fingerprint) {
    throw new Error("검사 중 프로젝트 입력이 바뀌었습니다. 모든 파일이 고정된 상태에서 전체 검증을 다시 실행하세요.");
  }
  if (job.phase === "inventory") return { identity, fingerprint };
  if (job.phase === "preflight") return { fingerprint, ...preflightDiagnostics(program) };
  if (job.phase === "inventory-preflight") return { identity, fingerprint, ...preflightDiagnostics(program) };
  if (job.phase === "semantic") {
    if (!loaded.filesMap) {
      loaded.filesMap = new Map(program.getSourceFiles().map((file) => [resolve(file.fileName), file]));
    }
    const checked = [];
    const diagnostics = [];
    for (const path of job.files) {
      const source = loaded.filesMap.get(path);
      if (!source) throw new Error(`전체 프로그램에 없는 검사 파일: ${path}`);
      // 파일 없는 지연 global 진단도 반환될 수 있어 진단을 파일명으로 필터링하지 않는다.
      diagnostics.push(...program.getSemanticDiagnostics(source));
      checked.push(path);
    }
    diagnostics.push(...program.getGlobalDiagnostics());
    const ts = getTypeScript();
    return {
      fingerprint,
      checked,
      diagnostics: ts.sortAndDeduplicateDiagnostics(diagnostics).map(serializeDiagnostic),
    };
  }
  throw new Error(`알 수 없는 worker 단계: ${job.phase}`);
}

export function runWorker(job) {
  const started = Date.now();
  const resolvedProject = resolve(job.project);
  const resolvedCwd = resolve(job.cwd);

  if (job.phase === "verify-snapshot") {
    const verification = verifyProgramInputsSnapshot(
      resolvedProject,
      resolvedCwd,
      job.identity,
      job.fingerprint,
    );
    return {
      ...verification,
      elapsedMs: Date.now() - started,
      peakRssBytes: process.resourceUsage().maxRSS * 1024,
    };
  }

  const loaded = loadFullProgram(resolvedProject, resolvedCwd);
  const result = executePhaseOnLoaded(loaded, job);
  return { ...result, elapsedMs: Date.now() - started, peakRssBytes: process.resourceUsage().maxRSS * 1024 };
}

function exceedsMemoryThresholds(memoryUsage, thresholds) {
  return Boolean(memoryUsage && thresholds
    && (memoryUsage.rss > thresholds.maxRssBytes || memoryUsage.heapUsed > thresholds.maxHeapUsedBytes));
}

export function readMemoryResources({
  getHeapStatisticsFn = getHeapStatistics,
  processMemory = process,
  hostMemoryOptions,
  totalmemFn = totalmem,
} = {}) {
  const heap = getHeapStatisticsFn();
  return {
    heapSizeLimitBytes: heap.heap_size_limit,
    heapAvailableBytes: heap.total_available_size,
    heapUsedBytes: heap.used_heap_size,
    processAvailableBytes: processMemory.availableMemory?.(),
    // 초기 예산과 같은 OS 가용량 정의를 GC 뒤 새로 읽는다. macOS의 free만으로 판정하지 않는다.
    hostAvailableBytes: readHostAvailableMemoryBytes(hostMemoryOptions),
    hostTotalBytes: totalmemFn(),
    processLimitBytes: processMemory.constrainedMemory?.(),
  };
}

/**
 * 한 워커 프로세스 안에서 `loadFullProgram()`을 최초 1회만 호출해 전체 AST/바인더를 유지하고,
 * 여러 샤드를 순차 검사한다. `verify-snapshot`과 입력 fingerprint 대조는 매번 디스크 기준으로 검증한다.
 */
export function createPersistentWorkerSession({
  loadProgram = loadFullProgram,
  verifySnapshot = verifyProgramInputsSnapshot,
  getMemoryUsage = () => process.memoryUsage(),
  getPeakRssBytes = () => process.resourceUsage().maxRSS * 1024,
  getMemoryResources = readMemoryResources,
  collectGarbage = typeof globalThis.gc === "function" ? () => globalThis.gc() : null,
} = {}) {
  let cached = null;

  return {
    get hasLoadedProgram() {
      return cached !== null;
    },
    runJob(job) {
      const started = Date.now();
      const resolvedProject = resolve(job.project);
      const resolvedCwd = resolve(job.cwd);
      let memoryCollection = null;
      let memoryResources;
      const memSnapshot = () => {
        const readUsage = () => {
          const usage = getMemoryUsage();
          return { rss: usage.rss, heapUsed: usage.heapUsed };
        };
        const before = readUsage();
        if (!exceedsMemoryThresholds(before, job.recycleThresholds) || typeof collectGarbage !== "function") return before;
        memoryCollection = { attempted: true, status: "failed", before, after: null };
        try {
          const collection = collectGarbage();
          // 비동기 GC는 이 샤드 경계에서 완료를 확인할 수 없어 기존 폐기 판정을 유지한다.
          if (collection && typeof collection.then === "function") {
            memoryCollection.status = "unsupported-async";
            void Promise.resolve(collection).catch(() => {});
            return before;
          }
          const after = readUsage();
          if (Number.isFinite(after.rss) && after.rss > 0
            && Number.isFinite(after.heapUsed) && after.heapUsed >= 0) {
            memoryCollection = { attempted: true, status: "collected", before, after };
            if (exceedsMemoryThresholds(after, job.recycleThresholds)) {
              try {
                memoryResources = getMemoryResources();
                if (memoryResources && typeof memoryResources.then === "function") {
                  void Promise.resolve(memoryResources).catch(() => {});
                  memoryResources = null;
                }
              } catch { memoryResources = null; }
            }
            return after;
          }
          memoryCollection.status = "invalid-measurement";
        } catch {
          // GC 또는 재측정 실패를 여유 메모리로 간주하지 않는다.
        }
        return before;
      };

      if (job.phase === "verify-snapshot") {
        const verification = verifySnapshot(
          resolvedProject,
          resolvedCwd,
          job.identity,
          job.fingerprint,
        );
        const memoryUsage = memSnapshot();
        return {
          ...verification,
          elapsedMs: Date.now() - started,
          peakRssBytes: getPeakRssBytes(),
          memoryUsage,
          ...(memoryCollection ? { memoryCollection } : {}),
          ...(memoryResources !== undefined ? { memoryResources } : {}),
          reusedProgram: false,
        };
      }

      const needsIdentity = job.phase === "inventory" || job.phase === "inventory-preflight";
      const mustReload = job.forceReload === true
        || (job.phase === "inventory" && Boolean(job.fingerprint))
        || (needsIdentity && cached?.identity === null);
      if (mustReload) cached = null;

      let reusedProgram = false;
      if (!cached || cached.project !== resolvedProject || cached.cwd !== resolvedCwd) {
        const loaded = loadProgram(resolvedProject, resolvedCwd);
        cached = {
          project: resolvedProject,
          cwd: resolvedCwd,
          program: loaded.program,
          identity: loaded.identity,
          fingerprint: loaded.fingerprint,
          filesMap: null,
        };
      } else {
        reusedProgram = true;
      }

      const result = executePhaseOnLoaded(cached, job);
      // semantic 전용으로 처음 로드한 워커는 3만+ 파일·해시 identity 배열을 힙에 남겨 두지 않고 Program만 유지한다.
      if (job.phase === "semantic" && !reusedProgram && cached && cached.identity !== null) {
        cached.identity = null;
      }
      const memoryUsage = memSnapshot();
      return {
        ...result,
        elapsedMs: Date.now() - started,
        peakRssBytes: getPeakRssBytes(),
        memoryUsage,
        ...(memoryCollection ? { memoryCollection } : {}),
        ...(memoryResources !== undefined ? { memoryResources } : {}),
        reusedProgram,
      };
    },
    dispose() {
      cached = null;
    },
  };
}

const WORKER_SCRIPT_PATH = fileURLToPath(import.meta.url);
const WORKER_DEFAULT_CWD = fileURLToPath(new URL("../", import.meta.url));

function withoutHeapOption(value = "") {
  return value.replace(/(?:^|\s)--max[-_]old[-_]space[-_]size(?:=|\s+)\d+/gu, " ").trim();
}

function isOomMessage(text = "") {
  return /heap out of memory|allocation failed|v8::internal::FatalProcessOutOfMemory/iu.test(text);
}

export function createWorkerRunner(options, scratch) {
  let sequence = 0;
  const cwd = options.cwd ?? WORKER_DEFAULT_CWD;
  return (job) => {
    const id = sequence++;
    const input = resolve(scratch, `${id}.input.json`);
    const output = resolve(scratch, `${id}.output.json`);
    writeFileSync(input, JSON.stringify({ project: options.project, cwd, ...job, output }));
    const processResult = spawnSync(process.execPath, [`--max-old-space-size=${options.heapMb}`, WORKER_SCRIPT_PATH, input], {
      cwd,
      env: { ...process.env, NODE_OPTIONS: withoutHeapOption(process.env.NODE_OPTIONS) },
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (processResult.error) throw processResult.error;
    if (processResult.status !== 0) {
      const memoryFailure = [134, 137].includes(processResult.status)
        || ["SIGABRT", "SIGKILL"].includes(processResult.signal);
      return {
        failed: true,
        memoryFailure,
        exit: processResult.status,
        signal: processResult.signal,
        message: String(processResult.stderr).slice(-3000),
      };
    }
    return JSON.parse(readFileSync(output, "utf8"));
  };
}

export function spawnPersistentWorkerClient(options, { spawnProcess = spawn } = {}) {
  const cwd = options.cwd ?? WORKER_DEFAULT_CWD;
  const child = spawnProcess(process.execPath, [`--max-old-space-size=${options.heapMb}`, "--expose-gc", WORKER_SCRIPT_PATH, "--persistent"], {
    cwd,
    env: { ...process.env, NODE_OPTIONS: withoutHeapOption(process.env.NODE_OPTIONS) },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let nextId = 1;
  let stdoutChunks = [];
  let stderrTail = "";
  let closed = false;
  let pending = null;
  const finishPending = (payload) => {
    if (!pending) return;
    const current = pending;
    pending = null;
    current.resolve(payload);
  };
  child.stderr.on("data", (chunk) => {
    stderrTail = `${stderrTail}${String(chunk)}`.slice(-4000);
  });
  child.stdout.on("data", (chunk) => {
    const text = String(chunk);
    let offset = 0;
    for (let nl = text.indexOf("\n", offset); nl !== -1; nl = text.indexOf("\n", offset)) {
      const fragment = text.slice(offset, nl);
      offset = nl + 1;
      const line = (stdoutChunks.length > 0 ? `${stdoutChunks.join("")}${fragment}` : fragment).trim();
      stdoutChunks = [];
      if (!line) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch (error) {
        finishPending({
          failed: true,
          memoryFailure: false,
          exit: 2,
          signal: null,
          message: `IPC JSON 파싱 실패: ${error instanceof Error ? error.message : String(error)}`,
        });
        return;
      }
      if (!pending || (parsed.id !== undefined && parsed.id !== pending.id)) continue;
      finishPending(parsed.ok
        ? parsed.result
        : { failed: true, memoryFailure: isOomMessage(parsed.error), exit: 2, signal: null, message: parsed.error ?? "" });
    }
    if (offset < text.length) stdoutChunks.push(offset === 0 ? text : text.slice(offset));
  });
  child.stdin.on("error", () => {});
  child.on("error", (error) => {
    // spawn·kill 오류만으로 살아 있는 프로세스의 종료를 확인할 수 없다.
    finishPending({ failed: true, memoryFailure: false, exit: null, signal: null, message: error.message });
  });
  child.on("close", (code, signal) => {
    closed = true;
    const memoryFailure = [134, 137].includes(code) || ["SIGABRT", "SIGKILL"].includes(signal) || isOomMessage(stderrTail);
    finishPending({ failed: true, memoryFailure, exit: code, signal, message: stderrTail.slice(-3000) });
  });
  return {
    jobsCompleted: 0,
    run(job) {
      if (closed) {
        return Promise.resolve({ failed: true, memoryFailure: false, exit: null, signal: null, message: "이미 종료된 worker입니다." });
      }
      const id = nextId++;
      return new Promise((resolvePromise) => {
        pending = { id, resolve: resolvePromise };
        child.stdin.write(`${JSON.stringify({ id, job: { project: options.project, cwd, ...job } })}\n`);
      });
    },
    async close() {
      if (closed) return;
      await new Promise((resolveClose) => {
        const timer = setTimeout(() => {
          if (!closed) child.kill("SIGKILL");
          // kill 요청 뒤에도 실제 close 영수증까지 live worker로 계산한다.
        }, 500);
        timer.unref?.();
        child.once("close", () => {
          clearTimeout(timer);
          resolveClose();
        });
        try {
          child.stdin.end(`${JSON.stringify({ type: "shutdown" })}\n`);
        } catch {
          child.kill("SIGKILL");
        }
      });
    },
    async kill() {
      if (closed) return;
      await new Promise((resolveKill) => {
        child.once("close", resolveKill);
        child.kill("SIGKILL");
      });
    },
  };
}

export function createPersistentWorkerPool(
  options,
  scratch,
  {
    onProgress = () => {},
    recycleThresholds = resolveWorkerRecycleThresholds({ heapMb: options.heapMb }),
    spawnClient = spawnPersistentWorkerClient,
    refreshBudget = null,
    waitForRelease = delay,
    runSingleShot = null,
  } = {},
) {
  const workerOptions = { ...options };
  const singleShot = runSingleShot ?? createWorkerRunner(workerOptions, scratch);
  const idleClients = [];
  const liveClients = new Set();
  let refreshAfterClose = false;
  const measureAfterClose = async () => {
    // 워커 종료가 확인된 다음 실제로 다음 작업을 요청할 때만 측정한다.
    // 큰 워커가 종료된 직후에는 가용량 급락과 최소 힙 계산 실패가 모두 일시적일 수 있다.
    // 같은 제한된 재측정 예산을 사용하고 설정 오류는 그대로 실패시킨다.
    // 이전 RSS나 최고값을 더하지 않으며 마지막 측정도 최소 힙 부족이면 새 워커를 시작하지 않는다.
    const releaseDelays = [100, 400, 1000];
    let next;
    for (let attempt = 0; ; attempt += 1) {
      try {
        next = refreshBudget();
        const before = workerOptions.coreMemory;
        const after = next.coreMemory;
        if (attempt === releaseDelays.length || before?.capacityMb == null || before.capacityMb !== after?.capacityMb
          || before.availableMb == null || after.availableMb == null
          || after.availableMb >= before.availableMb * 0.75) break;
      } catch (error) {
        if (!(error instanceof CoreMinimumHeapUnavailableError) || attempt === releaseDelays.length) throw error;
      }
      await waitForRelease(releaseDelays[attempt]);
    }
    refreshAfterClose = false;
    const previous = workerOptions.coreMemory;
    workerOptions.coreMemory = next.coreMemory;
    let heapMb = next.coreMemory?.availableMb == null ? Math.min(workerOptions.heapMb, next.heapMb) : next.heapMb;
    // 같은 실행기에서 직전 워커가 같은 힙으로 끝까지 돌았다면 종료 직후의 낮은 측정만으로 힙을 줄이지 않는다.
    // 12GiB 근처가 필요한 전체 프로그램이 2~4GiB 힙으로 다시 뜨면 이후 모든 워커가 메모리 부족으로 죽는다.
    const sameHost = previous?.capacityMb != null && previous.capacityMb === next.coreMemory?.capacityMb;
    if (sameHost && heapMb < workerOptions.heapMb) {
      onProgress(`워커 종료 후 가용 ${next.coreMemory?.availableMb ?? "?"}MiB로 낮게 측정됐지만 같은 실행기라 힙 ${workerOptions.heapMb}MiB를 유지합니다.`);
      heapMb = workerOptions.heapMb;
    }
    if (heapMb !== workerOptions.heapMb) {
      onProgress(`워커 종료 후 가용 ${next.coreMemory?.availableMb ?? "?"}MiB, 다음 워커 힙 ${workerOptions.heapMb} → ${heapMb}MiB`);
      workerOptions.heapMb = heapMb;
      recycleThresholds = resolveWorkerRecycleThresholds({ heapMb });
    }
  };
  const createClient = () => {
    const created = spawnClient(workerOptions);
    liveClients.add(created);
    return created;
  };
  const exceedsMemory = (result) => exceedsMemoryThresholds(result?.memoryUsage, recycleThresholds);
  return {
    async run(job) {
      if (refreshBudget && refreshAfterClose && !idleClients.length) await measureAfterClose();
      const client = idleClients.pop() ?? createClient();
      const wasReused = client.jobsCompleted > 0;
      let result = await client.run({ ...job, recycleThresholds });
      if (result.failed) {
        await client.kill();
        liveClients.delete(client);
        refreshAfterClose = options.workerConcurrency === 1 && liveClients.size === 0;
        if (wasReused && (job.phase === "semantic" || job.phase === "verify-snapshot")) {
          onProgress(`재사용 워커 중단(${result.signal ?? result.exit ?? "error"})으로 단일 샤드 새 워커 재시도: ${job.files?.length ?? 1}개`);
          return singleShot(job);
        }
        return result;
      }
      client.jobsCompleted += 1;
      const softExceeded = exceedsMemory(result);
      const headroom = softExceeded ? evaluateWorkerMemoryHeadroom({
        memoryUsage: result.memoryUsage, resources: result.memoryResources,
        collection: result.memoryCollection,
        workerConcurrency: liveClients.size === 1 ? (options.workerConcurrency ?? 1) : liveClients.size,
      }) : null;
      const recycle = softExceeded && !headroom.reuse;
      if (headroom) result = { ...result, memoryHeadroom: headroom };
      if (result.memoryCollection?.attempted) {
        const { before, after, status } = result.memoryCollection;
        const describe = (usage) => `RSS ${(usage.rss / 1024 ** 3).toFixed(2)}GiB · heap ${(usage.heapUsed / 1024 ** 3).toFixed(2)}GiB`;
        const decision = headroom?.reuse ? "실측 여유로 재사용" : `같은 한도로 ${recycle ? "재활용" : "재사용"}`;
        onProgress(`워커 GC(${status}): ${describe(before)} → ${after ? describe(after) : "수거 후 측정 불가"} · ${decision}합니다.`);
      }
      if (headroom) {
        const gib = (bytes) => `${(bytes / 1024 ** 3).toFixed(2)}GiB`;
        const details = headroom.heapSizeLimitBytes === undefined ? "추가 여유 확인 불가"
          : `V8 여유 ${gib(headroom.heapHeadroomBytes)}/${gib(headroom.heapReserveBytes)} 이상 필요 · 실제 힙 한도 ${gib(headroom.heapSizeLimitBytes)} · 가용 ${gib(headroom.availableMemoryBytes)}/${gib(headroom.availableReserveBytes)} 이상 필요(process ${gib(headroom.processAvailableBytes)}, host ${gib(headroom.hostAvailableBytes)}) · RSS ${gib(headroom.rssBytes)}/${gib(headroom.rssLimitBytes)} 이하 필요`;
        onProgress(`워커 GC 후 여유 판단: ${headroom.reuse ? "재사용" : "재활용"}(${headroom.reason}) · ${details} · 프로세스 한도 원시 ${headroom.processLimitType}:${headroom.processLimitValue} (${headroom.processLimitKind})`);
      }
      if (recycle) {
        const { rss, heapUsed } = result.memoryUsage;
        onProgress(`워커 메모리 임계치 초과(RSS ${(rss / 1024 ** 3).toFixed(2)}GiB · heap ${(heapUsed / 1024 ** 3).toFixed(2)}GiB)로 다음 샤드 전 워커를 재활용합니다.`);
        await client.close();
        liveClients.delete(client);
        refreshAfterClose = options.workerConcurrency === 1 && liveClients.size === 0;
      } else {
        idleClients.push(client);
      }
      return result;
    },
    async closeAll() {
      const targets = [...liveClients];
      idleClients.length = 0;
      await Promise.allSettled(targets.map(async (client) => {
        await client.close();
        liveClients.delete(client);
      }));
    },
  };
}

function runPersistentStdioLoop() {
  const session = createPersistentWorkerSession();
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      process.stdout.write(`${JSON.stringify({ id: null, ok: false, error: `잘못된 IPC JSON: ${detail}` })}\n`);
      return;
    }
    if (message.type === "shutdown") {
      session.dispose();
      rl.close();
      process.stdin.pause();
      return;
    }
    const id = message.id ?? null;
    try {
      const result = session.runJob(message.job ?? message);
      process.stdout.write(`${JSON.stringify({ id, ok: true, result })}\n`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      process.stdout.write(`${JSON.stringify({ id, ok: false, error: detail })}\n`);
    }
  });
  rl.on("close", () => {
    session.dispose();
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--persistent") {
    runPersistentStdioLoop();
  } else {
    try {
      const job = JSON.parse(readFileSync(process.argv[2], "utf8"));
      const result = runWorker(job);
      writeFileSync(job.output, `${JSON.stringify(result)}\n`);
    } catch (error) {
      process.stderr.write(`전체 타입 검사 worker 실패: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 2;
    }
  }
}
