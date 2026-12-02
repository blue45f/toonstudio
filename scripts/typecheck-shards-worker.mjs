import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const digest = (value) => createHash("sha256").update(value).digest("hex");

/** 진단 체인과 관련 위치를 보존하고 SourceFile AST 자체는 프로세스 밖으로 보내지 않는다. */
export function serializeDiagnostic(diagnostic) {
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
  const reads = new Map();
  // 전체 파일 본문(text)을 Map에 중복 보관하지 않고 길이·바이트·해시 메타만 유지해
  // 대규모 모노레포(3만+ 파일) 로드 시 불필요한 힙 점유를 줄인다.
  const readMeta = new Map();
  const read = (path) => {
    const text = ts.sys.readFile(path);
    if (text !== undefined) {
      const resolvedPath = resolve(path);
      const buffer = Buffer.from(text, "utf8");
      const sha256 = digest(buffer);
      reads.set(resolvedPath, sha256);
      readMeta.set(resolvedPath, { sha256, bytes: buffer.byteLength, length: text.length });
    }
    return text;
  };
  const loaded = ts.readConfigFile(project, read);
  const parseHost = { ...ts.sys, readFile: read };
  const parsed = ts.parseJsonConfigFileContent(loaded.config ?? {}, parseHost, dirname(project), undefined, project);
  if (loaded.error) parsed.errors.unshift(loaded.error);
  // CLI와 같은 기본 parent-node 생성 정책을 사용한다. 바인더가 필요한 부모를 설정한다.
  const host = ts.createCompilerHost(parsed.options);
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
    const buffer = Buffer.from(file.text, "utf8");
    return {
      path: resolvedPath,
      bytes: buffer.byteLength,
      sha256: digest(buffer),
      declaration: file.isDeclarationFile,
      defaultLibrary: program.isSourceFileDefaultLibrary(file),
    };
  }).sort((left, right) => left.path.localeCompare(right.path, "en"));
  readMeta.clear();
  const options = { ...parsed.options };
  delete options.configFile;
  const inputs = [...reads].sort(([left], [right]) => left.localeCompare(right, "en"));
  const identity = {
    version: ts.version,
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
  const { program, identity, fingerprint } = loaded;
  assertReadOnlyMode(program.getCompilerOptions());
  if (job.fingerprint && fingerprint !== job.fingerprint) {
    throw new Error("검사 중 프로젝트 입력이 바뀌었습니다. 모든 파일이 고정된 상태에서 전체 검증을 다시 실행하세요.");
  }
  let result;
  if (job.phase === "inventory") result = { identity, fingerprint };
  else if (job.phase === "preflight") result = { fingerprint, ...preflightDiagnostics(program) };
  else if (job.phase === "inventory-preflight") result = { identity, fingerprint, ...preflightDiagnostics(program) };
  else if (job.phase === "semantic") {
    const files = new Map(program.getSourceFiles().map((file) => [resolve(file.fileName), file]));
    const checked = [];
    const diagnostics = [];
    for (const path of job.files) {
      const source = files.get(path);
      if (!source) throw new Error(`전체 프로그램에 없는 검사 파일: ${path}`);
      // 파일 없는 지연 global 진단도 반환될 수 있어 진단을 파일명으로 필터링하지 않는다.
      diagnostics.push(...program.getSemanticDiagnostics(source));
      checked.push(path);
    }
    diagnostics.push(...program.getGlobalDiagnostics());
    result = { fingerprint, checked, diagnostics: ts.sortAndDeduplicateDiagnostics(diagnostics).map(serializeDiagnostic) };
  } else throw new Error(`알 수 없는 worker 단계: ${job.phase}`);
  return { ...result, elapsedMs: Date.now() - started, peakRssBytes: process.resourceUsage().maxRSS * 1024 };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const job = JSON.parse(readFileSync(process.argv[2], "utf8"));
    const result = runWorker(job);
    writeFileSync(job.output, `${JSON.stringify(result)}\n`);
  } catch (error) {
    process.stderr.write(`전체 타입 검사 worker 실패: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}
