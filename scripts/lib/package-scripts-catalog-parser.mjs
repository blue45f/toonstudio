/**
 * package.json 스크립트 및 JSON 카탈로그 정적 분석용 순수 파서 모음.
 * 외부 의존성 없이 Node 내장 모듈만 사용한다.
 */
import path from "node:path";

const REDIRECT_OP_RE = /^(?:\d*|&)(?:>>?|<|<>)$/u;
const ATTACHED_REDIRECT_RE = /^(?:\d*|&)(?:>>?|<)(.+)$/u;
const OUTPUT_FLAGS_LOWER = new Set([
  "-o", "--out", "--output", "--report", "--output-file", "--out-file", "--write-step-summary",
  "--generatetrace", "--tsbuildinfofile", "--outdir", "--declarationdir",
]);
const OUTPUT_FLAG_PREFIXES_LOWER = [
  "-o=", "--out=", "--output=", "--report=", "--output-file=", "--out-file=",
  "--write-step-summary=", "--tsbuildinfofile=", "--outdir=", "--declarationdir=",
];
const NON_SUBCOMMAND_VALUE_FLAGS = new Set(["-e", "--eval", "-p", "--print", "--grep", "-g", "--reason", "-m"]);
const SUBCOMMAND_RUNNERS = new Set([
  "node", "tsx", "pnpm", "npm", "npx", "vitest", "playwright", "python3", "python",
  "sh", "bash", "zsh", "tsc", "tsgo", "vite", "vercel", "vc", "supabase", "neon", "neonctl", "render",
]);
const SHELL_BINARIES = new Set(["sh", "bash", "zsh"]);
const NESTED_COMMAND_WRAPPERS = new Set(["concurrently", "npm-run-all", "npm-run-all2", "run-p", "run-s"]);

const PNPM_VALUE_FLAGS = new Set([
  "-C", "--dir", "--prefix", "-F", "--filter", "--filter-prod",
  "--test-pattern", "--workspace-concurrency", "--reporter", "--loglevel",
]);
const PNPM_TRUE_BUILTINS = new Set([
  "exec", "dlx", "install", "i", "add", "remove", "rm", "uninstall", "update", "up",
  "audit", "list", "ls", "why", "outdated", "prune", "rebuild", "store", "env", "config",
  "publish", "pack", "link", "unlink", "fetch", "patch", "patch-commit", "licenses",
  "deploy", "doctor", "server", "setup", "root", "bin", "help", "init", "create", "approve-builds",
]);
export const KNOWN_LOCAL_BINS = new Set([
  "vitest", "tsc", "tsgo", "tsx", "eslint", "oxlint", "vite", "playwright", "wrangler", "knip",
  "drizzle-kit", "prettier", "turbo", "cap", "lhci", "type-coverage", "sonar-scanner",
  "secretlint", "commitlint", "husky", "lint-staged", "analyze-trace",
]);

const PINNED_ACTIVE_ORIGIN_SCRIPTS = Object.freeze({
  "verify:core-api-origin": "scripts/verify-core-api-origin.mjs",
  "test:core-api-origin": "scripts/verify-core-api-origin.test.mjs",
  "deploy:status:origin": "scripts/verify-core-api-origin.mjs",
});

const FILE_LIKE_EXT_RE = /\.(?:[cm]?[jt]sx?|py|sh|zsh|bash|jsonc?|ya?ml|html|md|mdx|sql|txt|csv)$/iu;
const CONFIG_FILE_RE = /^(?:tsconfig(?:\.[^/]+)?\.json|vite(?:\.[^/]+)?\.config\.[cm]?[jt]s|playwright(?:\.[^/]+)?\.config\.[cm]?[jt]s|vitest(?:\.[^/]+)?\.config\.[cm]?[jt]s|lighthouserc(?:\.[^/]+)?\.json)$/u;

function stripExecutableVersion(rawToken) {
  const token = rawToken.replace(/^['"]|['"]$/gu, "");
  if (!token) return "";
  if (token.startsWith("@")) {
    const slash = token.indexOf("/");
    if (slash > 0) {
      const rest = token.slice(slash + 1);
      const at = rest.indexOf("@");
      return at >= 0 ? `${token.slice(0, slash + 1)}${rest.slice(0, at)}` : token;
    }
  }
  const base = path.posix.basename(token.replace(/\\/gu, "/"));
  const at = base.indexOf("@");
  return at > 0 ? base.slice(0, at) : base;
}

function isEnvAssignment(token) {
  return /^[A-Za-z_][A-Za-z0-9_]*=/u.test(token);
}

/**
 * 셸 명령을 세그먼트 단위로 분해하고, 리다이렉트·인용 중첩 명령·cd 작업 디렉터리를 추적한다.
 */
export function splitCommandSegments(command, initialCwd = ".") {
  const rawSegments = [];
  let current = [];
  let token = "";
  let quote = "";
  let wasQuoted = false;
  let inSubshellDepth = 0;

  const flushToken = () => {
    if (token.length > 0 || wasQuoted) {
      current.push({ value: token, quoted: wasQuoted });
      token = "";
      wasQuoted = false;
    }
  };
  const flushSegment = (separator) => {
    flushToken();
    if (current.length > 0) {
      rawSegments.push({ tokens: current, separator, subshellDepth: inSubshellDepth });
      current = [];
    }
  };

  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    const next = command[i + 1];

    if (quote) {
      if (ch === "\\" && quote !== "'" && i + 1 < command.length) {
        token += command[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = "";
      } else {
        token += ch;
      }
      continue;
    }

    if (ch === "\\" && i + 1 < command.length) {
      token += command[i + 1];
      i += 1;
      continue;
    }
    if (ch === "'" || ch === "\"" || ch === "`") {
      quote = ch;
      wasQuoted = true;
      continue;
    }
    if ((ch === "&" && next === "&") || (ch === "|" && next === "|")) {
      flushSegment(ch + next);
      i += 1;
      continue;
    }
    if (ch === ";" || ch === "|" || ch === "\n") {
      flushSegment(ch);
      continue;
    }
    if (ch === "(") {
      flushSegment("(");
      inSubshellDepth += 1;
      continue;
    }
    if (ch === ")") {
      flushSegment(")");
      inSubshellDepth = Math.max(0, inSubshellDepth - 1);
      continue;
    }
    if (/\s/u.test(ch)) {
      flushToken();
      continue;
    }
    token += ch;
  }
  flushSegment("");

  const expanded = [];
  let cwd = path.posix.normalize(initialCwd.replace(/\\/gu, "/"));
  let savedCwdBeforeSubshell = null;

  for (const seg of rawSegments) {
    if (seg.subshellDepth > 0 && savedCwdBeforeSubshell === null) {
      savedCwdBeforeSubshell = cwd;
    } else if (seg.subshellDepth === 0 && savedCwdBeforeSubshell !== null) {
      cwd = savedCwdBeforeSubshell;
      savedCwdBeforeSubshell = null;
    }

    const annotated = [];
    let nextIsRedirect = false;
    for (const item of seg.tokens) {
      const val = item.value;
      if (!item.quoted && REDIRECT_OP_RE.test(val)) {
        nextIsRedirect = true;
        continue;
      }
      if (!item.quoted && ATTACHED_REDIRECT_RE.test(val)) {
        annotated.push({ ...item, isRedirectTarget: true });
        continue;
      }
      if (nextIsRedirect) {
        annotated.push({ ...item, isRedirectTarget: true });
        nextIsRedirect = false;
        continue;
      }
      annotated.push({ ...item, isRedirectTarget: false });
    }

    const segCwd = cwd;
    const words = annotated.filter((t) => !t.isRedirectTarget).map((t) => t.value);
    if (words[0] === "cd" && words[1] && !words[1].startsWith("-") && !words[1].includes("$")) {
      cwd = path.posix.normalize(path.posix.join(cwd, words[1].replace(/\\/gu, "/")));
    }

    expanded.push({ cwd: segCwd, tokens: annotated });

    // 셸 -c 또는 concurrently / 인용된 하위 명령 재귀 파싱
    const firstNonEnvIdx = annotated.findIndex((t) => !t.isRedirectTarget && !isEnvAssignment(t.value));
    const headBase = firstNonEnvIdx >= 0 ? stripExecutableVersion(annotated[firstNonEnvIdx].value).toLowerCase() : "";
    for (let i = Math.max(0, firstNonEnvIdx + 1); i < annotated.length; i += 1) {
      const item = annotated[i];
      if (!item.quoted || item.isRedirectTarget || !/\s/u.test(item.value)) continue;
      const prevVal = annotated[i - 1]?.value ?? "";
      if (NON_SUBCOMMAND_VALUE_FLAGS.has(prevVal)) continue;

      const isShellC = SHELL_BINARIES.has(headBase) && /^-[a-z]*c[a-z]*$/u.test(prevVal);
      const isWrapper = NESTED_COMMAND_WRAPPERS.has(headBase);
      const innerFirst = item.value.trim().split(/\s+/u, 1)[0] ?? "";
      const innerHead = stripExecutableVersion(innerFirst).toLowerCase();
      const looksSubcommand = SUBCOMMAND_RUNNERS.has(innerHead);

      if (isShellC || isWrapper || looksSubcommand) {
        for (const nested of splitCommandSegments(item.value, segCwd)) {
          expanded.push(nested);
        }
      }
    }
  }

  return expanded;
}

/**
 * 세그먼트 내 pnpm 호출을 정확히 파싱한다(플래그·필터·디렉터리·빌트인·run·단축 호출 구분).
 */
export function parsePnpmInvocation(tokens) {
  const words = tokens.filter((t) => !t.isRedirectTarget).map((t) => t.value);
  let idx = 0;
  while (idx < words.length && isEnvAssignment(words[idx])) idx += 1;
  while (idx < words.length && ["env", "command", "exec", "sudo"].includes(stripExecutableVersion(words[idx]))) idx += 1;
  if (idx >= words.length || stripExecutableVersion(words[idx]) !== "pnpm") return null;

  idx += 1;
  const filters = [];
  let dirArg = null;
  let recursive = false;

  const consumeFlags = () => {
    while (idx < words.length) {
      const w = words[idx];
      if (w === "--") {
        idx += 1;
        break;
      }
      if (!w.startsWith("-")) break;
      if (w === "-r" || w === "--recursive") {
        recursive = true;
        idx += 1;
        continue;
      }
      if (PNPM_VALUE_FLAGS.has(w)) {
        const val = words[idx + 1] ?? "";
        if (w === "-F" || w === "--filter" || w === "--filter-prod") filters.push(val);
        else if (w === "-C" || w === "--dir" || w === "--prefix") dirArg = val;
        idx += 2;
        continue;
      }
      const eq = w.indexOf("=");
      if (eq > 0) {
        const flag = w.slice(0, eq);
        const val = w.slice(eq + 1);
        if (flag === "--filter" || flag === "-F" || flag === "--filter-prod") filters.push(val);
        else if (flag === "--dir" || flag === "-C" || flag === "--prefix") dirArg = val;
      }
      idx += 1;
    }
  };

  consumeFlags();
  if (idx >= words.length) return { kind: "empty", filters, dirArg, recursive, restTokens: [] };

  const cmd = words[idx];
  idx += 1;

  if (cmd === "run" || cmd === "run-script") {
    consumeFlags();
    const target = words[idx] ?? null;
    return { kind: "run", target, filters, dirArg, recursive, restTokens: words.slice(idx + 1) };
  }
  if (cmd === "exec" || cmd === "dlx") {
    if (words[idx] === "--") idx += 1;
    return { kind: cmd, target: null, filters, dirArg, recursive, restTokens: words.slice(idx) };
  }
  if (PNPM_TRUE_BUILTINS.has(cmd)) {
    return { kind: "builtin", target: cmd, filters, dirArg, recursive, restTokens: words.slice(idx) };
  }
  return { kind: "bare", target: cmd, filters, dirArg, recursive, restTokens: words.slice(idx) };
}

export function isWorkspaceSelectorPattern(selector) {
  return !selector
    || selector.includes("*")
    || selector.includes("...")
    || selector.startsWith("!")
    || selector.startsWith("^")
    || selector.startsWith("{")
    || selector.startsWith("./")
    || selector.startsWith("../");
}

function resolveSegmentExecutable(tokens) {
  const words = tokens.filter((t) => !t.isRedirectTarget).map((t) => t.value);
  let i = 0;
  const skipAssignments = () => {
    while (i < words.length && isEnvAssignment(words[i])) i += 1;
  };
  skipAssignments();
  while (i < words.length) {
    const base = stripExecutableVersion(words[i]).toLowerCase();
    if (["env", "command", "exec", "sudo"].includes(base)) {
      i += 1;
      while (i < words.length && words[i].startsWith("-")) {
        if (words[i] === "-u" || words[i] === "-C") i += 2;
        else i += 1;
      }
      skipAssignments();
      continue;
    }
    if (base === "npx") {
      i += 1;
      while (i < words.length && words[i].startsWith("-")) {
        if (words[i] === "-p" || words[i] === "--package" || words[i] === "-c" || words[i] === "--call") i += 2;
        else i += 1;
      }
      if (words[i] === "--") i += 1;
      continue;
    }
    if (base === "pnpm") {
      const parsed = parsePnpmInvocation(tokens);
      if (parsed && (parsed.kind === "dlx" || parsed.kind === "exec") && parsed.restTokens.length > 0) {
        const sub = parsed.restTokens;
        let k = 0;
        while (k < sub.length && sub[k].startsWith("-")) {
          if (sub[k] === "--package") k += 2;
          else k += 1;
        }
        if (sub[k] === "--") k += 1;
        const execRaw = sub[k] ?? "";
        return { executable: stripExecutableVersion(execRaw).toLowerCase(), args: sub.slice(k + 1) };
      }
    }
    return { executable: base, args: words.slice(i + 1) };
  }
  return { executable: "", args: [] };
}

/**
 * 퇴역 공급자(Vercel·Render 배포·Supabase·Neon) 스크립트명·실행 파일·엔드포인트 유입을 탐지한다.
 */
export function detectRetiredProvider(scriptName, command, segments) {
  // 1) 스크립트명 기반 검사 (Vercel / Supabase / Neon은 예외 없음)
  if (/(?:^|[:_-])vercel(?:$|[:_-])|vercel\.app/iu.test(scriptName)) {
    return "퇴역 공급자(Vercel) 스크립트 유입 금지";
  }
  if (/(?:^|[:_-])supabase(?:$|[:_-])|supabase\.co/iu.test(scriptName)) {
    return "퇴역·미사용 공급자(Supabase) 스크립트 유입 금지";
  }
  if (/(?:^|[:_-])neon(?:$|[:_-])|neon\.tech/iu.test(scriptName)) {
    return "퇴역 공급자(Neon) 스크립트 유입 금지";
  }

  const pinnedRenderTarget = Object.hasOwn(PINNED_ACTIVE_ORIGIN_SCRIPTS, scriptName)
    ? PINNED_ACTIVE_ORIGIN_SCRIPTS[scriptName]
    : null;
  const isPinnedActiveOrigin = Boolean(pinnedRenderTarget && command.includes(pinnedRenderTarget));

  if (
    !isPinnedActiveOrigin
    && (
      /^(?:deploy|publish|release|cloud|infra):(?:.*[:_-])?render(?:$|[:_-])/iu.test(scriptName)
      || /(?:^|[:_-])render-(?:deploy|service|blueprint|api|web)(?:$|[:_-])/iu.test(scriptName)
    )
  ) {
    return "퇴역 공급자(Render) 배포 스크립트 유입 금지";
  }

  // 2) 세그먼트 실행 파일 위치 기반 검사 (인자값 --provider supabase 등은 오탐하지 않음)
  for (const seg of segments) {
    const { executable, args } = resolveSegmentExecutable(seg.tokens);
    if (!executable) continue;
    if (executable === "vercel" || executable === "vc") {
      return "퇴역 공급자(Vercel) CLI 실행 금지";
    }
    if (executable === "supabase") {
      return "퇴역·미사용 공급자(Supabase) CLI 실행 금지";
    }
    if (executable === "neon" || executable === "neonctl" || executable.startsWith("@neondatabase/")) {
      return "퇴역 공급자(Neon) CLI 실행 금지";
    }
    if (executable === "render" && !args.includes("--help") && !args.includes("-h")) {
      return "퇴역 공급자(Render) CLI 실행 금지";
    }
  }

  // 3) 퇴역 호스트·배포 훅·설정 파일 직접 참조 차단
  if (/(?:^|[\s"'/=:(])(?:[\w.-]+\.)?vercel\.app\b|api\.vercel\.com|\bvercel\.json\b/iu.test(command)) {
    return "퇴역 공급자(Vercel) 호스트·설정 참조 금지";
  }
  if (/(?:^|[\s"'/=:(])(?:[\w.-]+\.)?supabase\.co\b/iu.test(command)) {
    return "퇴역·미사용 공급자(Supabase) 호스트 참조 금지";
  }
  if (/(?:^|[\s"'/=:(])(?:[\w.-]+\.)?neon\.tech\b/iu.test(command)) {
    return "퇴역 공급자(Neon) 호스트 참조 금지";
  }
  if (/(?:api\.render\.com|(?:[\w.-]+\.)?onrender\.com|\bRENDER_DEPLOY_HOOK\w*)/iu.test(command)) {
    return "퇴역 공급자(Render) 엔드포인트·배포 훅 참조 금지";
  }

  return null;
}

function classifyPathCandidate(rawVal, segCwd) {
  if (!rawVal) return null;
  if (
    rawVal.startsWith("http://") || rawVal.startsWith("https://")
    || rawVal.startsWith("/tmp/") || rawVal.startsWith("/dev/")
    || rawVal.startsWith("dist/") || rawVal.startsWith("node_modules/")
    || rawVal.startsWith(".tstrace") || rawVal.startsWith(".tsbuild/") || rawVal.startsWith("android/app/build/")
    || rawVal.toLowerCase().endsWith(".tsbuildinfo")
    || rawVal.includes("*") || rawVal.includes("$")
  ) {
    return null;
  }

  const slashVal = rawVal.replace(/\\/gu, "/");
  const stripped = slashVal.replace(/^(?:\.\/)+/u, "");
  const hasExplicitParent = slashVal.startsWith("../") || slashVal === "..";
  const looksRepoPrefix = /^(?:scripts|apps|packages|e2e|tests|tools|deploy|config|docs)\//u.test(stripped);
  const looksConfigFile = CONFIG_FILE_RE.test(stripped);
  const looksRelativeFile = (slashVal.startsWith("./") || hasExplicitParent) && FILE_LIKE_EXT_RE.test(stripped);

  if (!looksRepoPrefix && !looksConfigFile && !looksRelativeFile) return null;

  const base = segCwd && segCwd !== "." ? segCwd : ".";
  const normalized = path.posix.normalize(base === "." ? stripped : path.posix.join(base, slashVal));
  if (normalized === ".." || normalized.startsWith("../") || path.posix.isAbsolute(normalized)) {
    return { path: normalized, escapedRoot: true, expectFile: FILE_LIKE_EXT_RE.test(stripped) };
  }
  if (
    normalized.startsWith("dist/") || normalized.includes("/dist/")
    || normalized.startsWith("node_modules/") || normalized.includes("/node_modules/")
  ) {
    return null;
  }
  return { path: normalized, escapedRoot: false, expectFile: FILE_LIKE_EXT_RE.test(normalized) };
}

/**
 * 세그먼트 목록에서 검증해야 할 로컬 파일/디렉터리 경로 후보를 추출한다.
 */
export function extractPathCandidates(segments, workspaceDirByName = new Map()) {
  const candidates = [];
  for (const seg of segments) {
    let effectiveCwd = seg.cwd;
    const pnpmInfo = parsePnpmInvocation(seg.tokens);
    if (pnpmInfo) {
      if (pnpmInfo.dirArg) {
        effectiveCwd = path.posix.normalize(path.posix.join(effectiveCwd, pnpmInfo.dirArg.replace(/\\/gu, "/")));
      } else if (pnpmInfo.kind === "exec" && pnpmInfo.filters.length === 1) {
        const wsDir = workspaceDirByName.get(pnpmInfo.filters[0]);
        if (wsDir) effectiveCwd = wsDir;
      }
    }

    const nonRedirectWords = seg.tokens.filter((t) => !t.isRedirectTarget).map((t) => t.value);
    if (nonRedirectWords[0] === "cd") continue;

    let skipNextAsOutput = false;
    for (let i = 0; i < seg.tokens.length; i += 1) {
      const item = seg.tokens[i];
      if (item.isRedirectTarget) continue;
      const val = item.value;
      if (skipNextAsOutput) {
        skipNextAsOutput = false;
        continue;
      }
      if (OUTPUT_FLAGS_LOWER.has(val.toLowerCase()) || (pnpmInfo && PNPM_VALUE_FLAGS.has(val))) {
        skipNextAsOutput = true;
        continue;
      }
      const lowerVal = val.toLowerCase();
      if (OUTPUT_FLAG_PREFIXES_LOWER.some((prefix) => lowerVal.startsWith(prefix))) continue;
      if (pnpmInfo && /^(?:-C|--dir|--prefix|-F|--filter|--filter-prod)=/u.test(val)) continue;

      let toInspect = val;
      if (val.startsWith("--") || isEnvAssignment(val)) {
        const eq = val.indexOf("=");
        if (eq <= 0) continue;
        toInspect = val.slice(eq + 1);
      } else if (val.startsWith("-")) {
        continue;
      }

      const candidate = classifyPathCandidate(toInspect, effectiveCwd);
      if (candidate) candidates.push(candidate);
    }
  }
  return candidates;
}

/**
 * 원문 JSON 텍스트에서 동일 객체 내 중복 키를 탐지한다(JSON.parse가 덮어쓰기 전에 차단).
 */
export function findDuplicateJsonKeys(rawText) {
  const duplicates = [];
  const stack = [];
  const len = rawText.length;
  let i = 0;

  const currentObj = () => (stack.length > 0 && stack[stack.length - 1].type === "object" ? stack[stack.length - 1] : null);
  const formatPath = (key) => {
    const parts = [];
    for (const frame of stack) {
      if (frame.key !== null) parts.push(frame.key);
      if (frame.type === "array") parts.push(`[${frame.index}]`);
    }
    parts.push(key);
    return parts.join(".").replace(/\.\[/gu, "[");
  };

  while (i < len) {
    const ch = rawText[i];
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i += 1;
      continue;
    }
    if (ch === "{") {
      const parent = stack[stack.length - 1];
      const frameKey = parent?.type === "object" ? parent.pendingKey : null;
      if (parent?.type === "object") parent.pendingKey = null;
      stack.push({ type: "object", keys: new Set(), expectKey: true, pendingKey: null, key: frameKey });
      i += 1;
      continue;
    }
    if (ch === "[") {
      const parent = stack[stack.length - 1];
      const frameKey = parent?.type === "object" ? parent.pendingKey : null;
      if (parent?.type === "object") parent.pendingKey = null;
      stack.push({ type: "array", index: 0, key: frameKey });
      i += 1;
      continue;
    }
    if (ch === "}" || ch === "]") {
      stack.pop();
      const parent = currentObj();
      if (parent) parent.expectKey = false;
      i += 1;
      continue;
    }
    if (ch === ",") {
      const top = stack[stack.length - 1];
      if (top?.type === "object") {
        top.expectKey = true;
        top.pendingKey = null;
      } else if (top?.type === "array") {
        top.index += 1;
      }
      i += 1;
      continue;
    }
    if (ch === ":") {
      const top = currentObj();
      if (top) top.expectKey = false;
      i += 1;
      continue;
    }
    if (ch === "\"") {
      let j = i + 1;
      while (j < len) {
        if (rawText[j] === "\\") {
          j += 2;
          continue;
        }
        if (rawText[j] === "\"") break;
        j += 1;
      }
      const rawStr = rawText.slice(i, j + 1);
      i = j + 1;
      const top = currentObj();
      if (top && top.expectKey) {
        let decoded = rawStr.slice(1, -1);
        try {
          decoded = JSON.parse(rawStr);
        } catch {
          // 구문 오류 JSON은 JSON.parse 단계에서 별도로 보고한다.
        }
        if (top.keys.has(decoded)) duplicates.push(formatPath(decoded));
        else top.keys.add(decoded);
        top.pendingKey = decoded;
        top.expectKey = false;
      }
      continue;
    }
    // 숫자·불리언·null 리터럴 소비
    while (i < len && !/[\s,}\]:"[{]/u.test(rawText[i])) i += 1;
    const top = currentObj();
    if (top) top.expectKey = false;
  }

  return duplicates;
}
