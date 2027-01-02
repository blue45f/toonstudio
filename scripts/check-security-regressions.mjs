#!/usr/bin/env node
/**
 * 반복 보안 이슈 재발 방지 단방향 래칫 게이트 (무의존성 Node ESM).
 *
 *   node scripts/check-security-regressions.mjs --all              전체 저장소 보안 회귀 래칫 검사
 *   node scripts/check-security-regressions.mjs --staged           스테이징 변경 파일 초고속 검사 (< 1s)
 *   node scripts/check-security-regressions.mjs --tighten          개선된 카운트만 기준선에서 하향 잠금
 *   node scripts/check-security-regressions.mjs --write-baseline   최초 1회 기준선 스냅샷 생성 (재초기화 거부)
 *   옵션: --json, --dry-run, --root <dir>, --baseline <path>, --help
 *
 * 종료 코드: 0 통과 / 1 보안 회귀·하드 0 위반·기준선 변조 거부 / 2 사용법·기준선 오류.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_BASELINE = "config/security-regression-ratchet.json";
export const BASELINE_SCHEMA_VERSION = 1;

const USAGE = [
  "사용법: node scripts/check-security-regressions.mjs [--all | --staged | --tighten | --write-baseline]",
  "        [--json] [--dry-run] [--root <dir>] [--baseline <path>]",
].join("\n");

class UsageError extends Error {}
class BaselineError extends Error {}
class RefusedError extends Error {}

const normalizePath = (p) => p.replaceAll("\\", "/").replace(/^\.\//u, "");
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const blankChar = (ch) => (ch === "\n" ? "\n" : " ");
const JS_EXT_RE = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/u;
const JS_NON_TEST_EXCLUDE = /(?:^|\/)(?:__tests__|__mocks__|fixtures|e2e)\/|\.(?:test|spec|test-support)\.[cm]?[jt]sx?$/u;
const RUST_TEST_FILE_EXCLUDE = /(?:^|\/)(?:tests|benches|examples)\/|(?:^|\/)tests\.rs$|_tests?\.rs$/u;
const WORKFLOW_RE = /^\.github\/workflows\/[^/]+\.ya?ml$/u;
const SERVER_LIB_RE = /^crates\/toonstudio-[^/]+\/src\/lib\.rs$/u;
const SERVER_CARGO_RE = /^crates\/toonstudio-[^/]+\/Cargo\.toml$/u;
const SERVER_RS_RE = /^crates\/toonstudio-[^/]+\/src\/.+\.rs$/u;
const WASM_BRIDGE_PREFIX = "apps/web/src/domains/creator/wasm64/runtime-bridge/";
const isNonTestJs = (f) => JS_EXT_RE.test(f) && !JS_NON_TEST_EXCLUDE.test(f);
const isNonTestRs = (f) => f.endsWith(".rs") && !RUST_TEST_FILE_EXCLUDE.test(f);
const REGEX_PREV_CHAR = new Set("([,{;:!?&|^~+-*%<>=");
const REGEX_PREV_KW = new Set(["return", "case", "throw", "typeof", "void", "yield", "await", "in", "of", "new", "else"]);

function canStartRegex(source, slashIdx) {
  let k = slashIdx - 1;
  while (k >= 0 && /\s/u.test(source[k])) k -= 1;
  if (k < 0 || REGEX_PREV_CHAR.has(source[k])) return true;
  if (/[A-Za-z_$]/u.test(source[k])) {
    let start = k; while (start > 0 && /[\w$]/u.test(source[start - 1])) start -= 1;
    return REGEX_PREV_KW.has(source.slice(start, k + 1));
  }
  return false;
}

/** 줄 번호를 보존하면서 JS/TS 주석 및 선택적으로 문자열·템플릿 리터럴 본문을 공백화한다. */
function maskJs(source, { blankStrings = true, blankTemplates = true } = {}) {
  const out = [];
  const len = source.length;
  let i = 0;
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") { out.push(" "); i += 1; }
    } else if (ch === "/" && next === "*") {
      out.push(" ", " "); i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) { out.push(blankChar(source[i])); i += 1; }
      if (i < len) { out.push(" ", " "); i += 2; }
    } else if (ch === "/" && next !== "\n" && canStartRegex(source, i)) {
      out.push("/"); i += 1;
      for (let inClass = false; i < len && source[i] !== "\n" && (source[i] !== "/" || inClass); i += 1) {
        if (source[i] === "\\" && i + 1 < len) { out.push(source[i], source[i + 1]); i += 1; continue; }
        inClass = source[i] === "[" ? true : source[i] === "]" ? false : inClass;
        out.push(source[i]);
      }
      if (i < len && source[i] === "/") { out.push("/"); i += 1; }
    } else if (ch === "'" || ch === '"') {
      out.push(ch); i += 1;
      for (; i < len && source[i] !== ch && source[i] !== "\n"; i += 1) {
        if (source[i] === "\\" && i + 1 < len) { out.push(blankStrings ? " " : source[i], blankStrings ? blankChar(source[i + 1]) : source[i + 1]); i += 1; continue; }
        out.push(blankStrings ? " " : source[i]);
      }
      if (i < len && source[i] === ch) { out.push(ch); i += 1; }
    } else if (ch === "`") {
      out.push("`"); i += 1;
      for (; i < len && source[i] !== "`"; i += 1) {
        if (source[i] === "\\" && i + 1 < len) { out.push(blankTemplates ? " " : source[i], blankTemplates ? blankChar(source[i + 1]) : source[i + 1]); i += 1; continue; }
        if (source[i] === "$" && source[i + 1] === "{" && blankTemplates) {
          out.push(" ", " "); i += 2;
          for (let depth = 1; i < len && depth > 0; i += 1) { depth += source[i] === "{" ? 1 : source[i] === "}" ? -1 : 0; out.push(blankChar(source[i])); }
          i -= 1; continue;
        }
        out.push(blankTemplates ? blankChar(source[i]) : source[i]);
      }
      if (i < len && source[i] === "`") { out.push("`"); i += 1; }
    } else { out.push(ch); i += 1; }
  }
  return out.join("");
}

/** Rust 주석(line/block), 문자열/raw string, 문자 리터럴 및 cfg(test) 항목을 줄 번호 보존 공백화한다. */
function maskRust(source, { blankStrings = false, stripCfgTest = true } = {}) {
  const commentsOnly = [];
  const braceSafe = [];
  const len = source.length;
  let i = 0;
  const pushBoth = (c, safe = c) => { commentsOnly.push(c); braceSafe.push(safe); };
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") { pushBoth(" "); i += 1; }
    } else if (ch === "/" && next === "*") {
      let depth = 1; pushBoth(" "); pushBoth(" "); i += 2;
      while (i < len && depth > 0) {
        if (source[i] === "/" && source[i + 1] === "*") { depth += 1; pushBoth(" "); pushBoth(" "); i += 2; }
        else if (source[i] === "*" && source[i + 1] === "/") { depth -= 1; pushBoth(" "); pushBoth(" "); i += 2; }
        else { pushBoth(blankChar(source[i])); i += 1; }
      }
    } else if (ch === "r" && (next === '"' || next === "#")) {
      let hashes = 0; let j = i + 1;
      while (source[j] === "#") { hashes += 1; j += 1; }
      if (source[j] === '"') {
        const close = `"${"#".repeat(hashes)}`; const open = source.slice(i, j + 1);
        commentsOnly.push(open); braceSafe.push(open); i = j + 1;
        while (i < len && !source.startsWith(close, i)) { pushBoth(blankStrings ? blankChar(source[i]) : source[i], blankChar(source[i])); i += 1; }
        if (i < len) { commentsOnly.push(close); braceSafe.push(close); i += close.length; }
      } else { pushBoth(ch); i += 1; }
    } else if (ch === '"') {
      pushBoth('"'); i += 1;
      for (; i < len && source[i] !== '"'; i += 1) {
        if (source[i] === "\\" && i + 1 < len) { pushBoth(blankStrings ? " " : source[i], " "); pushBoth(blankStrings ? blankChar(source[i + 1]) : source[i + 1], blankChar(source[i + 1])); i += 1; continue; }
        pushBoth(blankStrings ? blankChar(source[i]) : source[i], blankChar(source[i]));
      }
      if (i < len && source[i] === '"') { pushBoth('"'); i += 1; }
    } else if (ch === "'") {
      const charLit = /^'(?:\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F_]+\}|.)|[^'\n\\])'/u.exec(source.slice(i, i + 16));
      if (charLit) {
        const lit = charLit[0];
        commentsOnly.push(blankStrings ? `'${" ".repeat(lit.length - 2)}'` : lit);
        braceSafe.push(`'${" ".repeat(lit.length - 2)}'`);
        i += lit.length;
      } else { pushBoth(ch); i += 1; }
    } else { pushBoth(ch); i += 1; }
  }
  const target = blankStrings ? braceSafe.join("") : commentsOnly.join("");
  return stripCfgTest ? stripRustCfgTestItems(target, braceSafe.join("")) : target;
}

/** cfg(test) 단일 선언(`;`) 또는 블록(`{...}`)의 범위를 braceSafe 기준으로 계산해 원본에서 공백화한다. */
function stripRustCfgTestItems(target, braceSafe) {
  const chars = [...target];
  for (const match of braceSafe.matchAll(/#\[\s*cfg\s*\(\s*test\s*\)\s*\]/gu)) {
    let i = match.index + match[0].length;
    while (i < braceSafe.length) {
      if (/\s/u.test(braceSafe[i])) { i += 1; continue; }
      if (braceSafe[i] === "#") { const endAttr = braceSafe.indexOf("]", i); if (endAttr >= 0) { i = endAttr + 1; continue; } }
      break;
    }
    let braceDepth = 0; let sawBrace = false;
    while (i < braceSafe.length) {
      const ch = braceSafe[i];
      if (ch === "{") { braceDepth += 1; sawBrace = true; }
      else if (ch === "}") { braceDepth -= 1; if (sawBrace && braceDepth === 0) { i += 1; break; } }
      else if (ch === ";" && braceDepth === 0 && !sawBrace) { i += 1; break; }
      i += 1;
    }
    for (let k = match.index; k < Math.min(i, chars.length); k += 1) if (chars[k] !== "\n") chars[k] = " ";
  }
  return chars.join("");
}

function hasCargoForbidUnsafe(cargoText) {
  let inLintsRust = false;
  for (const rawLine of cargoText.split(/\r?\n/u)) {
    const line = rawLine.replace(/#.*$/u, "").trim(); if (!line) continue;
    if (line.startsWith("[")) { inLintsRust = line === "[lints.rust]"; continue; }
    if (inLintsRust && /^unsafe_code\s*=\s*"forbid"$/u.test(line)) return true;
  }
  return false;
}
function lineOf(source, index) {
  let line = 1; for (let i = 0; i < index; i += 1) if (source.charCodeAt(i) === 10) line += 1;
  return line;
}

function extractCallSpan(source, openIdx, { firstArgOnly = false } = {}) {
  let depth = 0;
  let i = openIdx;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      i += 1;
      while (i < source.length && source[i] !== ch) i += source[i] === "\\" ? 2 : 1;
    } else if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(openIdx + 1, i);
    } else if (firstArgOnly && ch === "," && depth === 1) return source.slice(openIdx + 1, i);
    i += 1;
  }
  return source.slice(openIdx + 1);
}

const RULE_DEFS = [
  {
    id: "js-dom-xss-sink",
    matchesFile: (f) => (f.startsWith("apps/") || f.startsWith("packages/") || f.startsWith("deploy/")) && isNonTestJs(f),
    quickTest: (s) => /innerHTML|outerHTML|document\.write|(?<![.\w$])eval\s*\(|new\s+Function\s*\(|dangerouslySetInnerHTML/u.test(s),
    scan(_file, content) {
      const lines = maskJs(content).split("\n");
      const sinkRe = /\.innerHTML\s*\+?=|\.outerHTML\s*\+?=|\bdocument\.write\s*\(|(?<![.\w$])eval\s*\(|\bnew\s+Function\s*\(|\bdangerouslySetInnerHTML\b/gu;
      const evalMethodRe = /(?:^|[{;])\s*(?:(?:public|private|protected|static|async|override|abstract|get|set)\s+)*eval\s*\([^)]*\)\s*(?::\s*[^{;\n]+[{;]|\{)/u;
      const hits = [];
      for (let idx = 0; idx < lines.length; idx += 1) {
        const line = lines[idx];
        sinkRe.lastIndex = 0;
        let m;
        while ((m = sinkRe.exec(line)) !== null) {
          if (m[0].includes("eval") && evalMethodRe.test(line)) continue;
          hits.push({ line: idx + 1, detail: m[0].trim() });
        }
      }
      return hits;
    },
  },
  {
    id: "js-shell-injection",
    matchesFile: (f) => (f.startsWith("scripts/") || f.startsWith("apps/") || f.startsWith("packages/") || f.startsWith("deploy/")) && isNonTestJs(f),
    quickTest: (s) => /\bexecSync\s*\(|(?<![.\w$])exec\s*\(|\bshell\s*:\s*true\b/u.test(s),
    scan(_file, content) {
      const noComments = maskJs(content, { blankStrings: false, blankTemplates: false });
      const codeOnly = maskJs(content);
      const hits = [];
      for (const m of codeOnly.matchAll(/\bshell\s*:\s*true\b/gu)) {
        hits.push({ line: lineOf(codeOnly, m.index), detail: "shell: true" });
      }
      for (const m of codeOnly.matchAll(/(?:\bexecSync|(?<![.\w$])exec)\s*\(/gu)) {
        const openIdx = noComments.indexOf("(", m.index);
        if (openIdx < 0) continue;
        const firstArg = extractCallSpan(noComments, openIdx, { firstArgOnly: true });
        const firstArgCode = extractCallSpan(codeOnly, openIdx, { firstArgOnly: true });
        if ((firstArg.includes("`") && firstArg.includes("${")) || /(?<![+\w$])\+(?![+=])/u.test(firstArgCode) || /["'`]\s*\+|\+\s*["'`]/u.test(firstArgCode)) {
          hits.push({ line: lineOf(codeOnly, m.index), detail: `${m[0].trim()} 동적 문자열` });
        }
      }
      return hits;
    },
  },
  {
    id: "js-postmessage-wildcard",
    matchesFile: (f) => (f.startsWith("apps/") || f.startsWith("deploy/")) && isNonTestJs(f),
    quickTest: (s) => s.includes("postMessage"),
    scan(_file, content) {
      const noComments = maskJs(content, { blankStrings: false, blankTemplates: false });
      const hits = [];
      for (const m of noComments.matchAll(/\.postMessage\s*\(/gu)) {
        const args = extractCallSpan(noComments, m.index + m[0].length - 1);
        if (/,\s*["']\*["']\s*(?:,|$)/u.test(args)) hits.push({ line: lineOf(noComments, m.index), detail: '.postMessage(..., "*")' });
      }
      return hits;
    },
  },
  {
    id: "js-wasm-free-before-zero",
    matchesFile: (f) => f.startsWith(WASM_BRIDGE_PREFIX) && isNonTestJs(f),
    quickTest: (s) => s.includes("wasm_free") || s.includes("wasmFree"),
    scan(_file, content) {
      const lines = maskJs(content).split("\n");
      const freeRe = /\b(?:wasm_free|wasmFree)\s*\(/u;
      const allocRe = /\b(?:wasm_alloc|wasmAlloc)\s*\(/u;
      const clearRe = /=\s*(?:0|0n|null|undefined)\b|\.delete\s*\(|\bdelete\s+|\.clear\s*\(/u;
      const isPreCleared = (prevLines, freeLine) => {
        const esc = (s) => s.replaceAll("$", "\\$");
        const freeArg = /\b(?:wasm_free|wasmFree)\s*\(\s*([^,)]+)/u.exec(freeLine)?.[1]?.trim() ?? "";
        const directOwner = /^([A-Za-z_$][\w$]*)\.(?:ptr|pointer|handle)\b/u.exec(freeArg)?.[1] ?? null;
        const aliasVar = /^[A-Za-z_$][\w$]*$/u.exec(freeArg)?.[0] ?? /\b([A-Za-z_$][\w$]*)\s*\)?\s*$/u.exec(freeArg)?.[1] ?? null;
        const aliasOwner = !directOwner && aliasVar ? new RegExp(`\\b${esc(aliasVar)}\\s*=\\s*([A-Za-z_$][\\w$]*)\\??\\.(?:ptr|pointer|handle)\\b`, "u").exec(prevLines.join("\n"))?.[1] ?? null : null;
        const owner = directOwner ?? aliasOwner;
        return prevLines.some((line) => !/^\s*(?:let|const|var)\s+/u.test(line) && (
          /\b[A-Za-z_$][\w$]*\[[^\]]+\]\s*=\s*(?:\{\s*(?:ptr|pointer|handle)\s*:\s*0n?\b|0n?|null\b|undefined\b)/u.test(line)
          || (owner && new RegExp(`\\b${esc(owner)}\\.(?:ptr|capacity|pointer|handle)\\s*=\\s*(?:0n?|null\\b|undefined\\b)`, "u").test(line))
          || (/\b[A-Za-z_$][\w$]*\.delete\s*\(/u.test(line) && Boolean(directOwner || aliasOwner))
        ));
      };
      const hits = [];
      for (let i = 0; i < lines.length; i += 1) {
        if (!freeRe.test(lines[i])) continue;
        const win = lines.slice(i + 1, i + 5);
        const allocOffset = win.findIndex((line) => allocRe.test(line));
        if (allocOffset >= 0 && !isPreCleared(lines.slice(Math.max(0, i - 5), i), lines[i]) && !win.slice(0, allocOffset + 1).some((line) => clearRe.test(line))) {
          hits.push({ line: i + 1, detail: "free 직후 초기화 없는 alloc 재호출" });
        }
      }
      return hits;
    },
  },
  {
    id: "js-decompression-stream-unbounded",
    matchesFile: (f) => (f.startsWith("apps/") || f.startsWith("packages/")) && isNonTestJs(f),
    quickTest: (s) => s.includes("DecompressionStream"),
    scan(_file, content) {
      const codeOnly = maskJs(content);
      const m = /\bnew\s+DecompressionStream\s*\(/u.exec(codeOnly);
      if (!m || /\b(?:maxBytes|maxOutputBytes|maxEntryUncompressedBytes|maxRawBytes|expectedBytes)\b|\bMAX_[A-Z0-9_]*(?:BYTES|SIZE|DECOMPRESS|UNCOMPRESS|OUTPUT)\b/u.test(codeOnly)) return [];
      return [{ line: lineOf(codeOnly, m.index), detail: "바이트 상한 미확인 DecompressionStream" }];
    },
  },
  {
    id: "rust-cleartext-logging",
    matchesFile: (f) => f.startsWith("crates/") && isNonTestRs(f),
    quickTest: (s) => s.includes("println!") || s.includes("eprintln!") || s.includes("tracing::"),
    scan(_file, content) {
      const masked = maskRust(content);
      const sensitiveRe = /\b(?:password|secret|token|cookie|authorization|private_key|database_url)\b/iu;
      const hits = [];
      for (const m of masked.matchAll(/\b(?:println!|eprintln!|tracing::(?:info|warn|error|debug|trace)!)\s*\(/gu)) {
        const span = extractCallSpan(masked, m.index + m[0].length - 1);
        if (sensitiveRe.test(span)) hits.push({ line: lineOf(masked, m.index), detail: m[0].trim() });
      }
      return hits;
    },
  },
  {
    id: "rust-hardcoded-crypto-literal",
    matchesFile: (f) => f.startsWith("crates/") && isNonTestRs(f),
    quickTest: (s) => /_KEY|_SECRET|_IV|_SALT/u.test(s),
    scan(_file, content) {
      const masked = maskRust(content);
      const declRe = /(?:^|\n)[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?(?:const|static)[ \t]+([A-Z0-9_]*(?:_KEY|_SECRET|_IV|_SALT))[ \t]*:[^=]+=[ \t]*([^;]+);/gu;
      const hits = [];
      for (const m of masked.matchAll(declRe)) {
        const strMatch = /b?"((?:\\.|[^"\\])*)"/u.exec(m[2]);
        const lit = strMatch?.[1] ?? "";
        if ((/^ENV_/u.test(m[1]) && /^[A-Z][A-Z0-9_]*$/u.test(lit)) || (/_SETTING_KEY$/u.test(m[1]) && /^[a-z][a-z0-9_.:-]*$/u.test(lit))) continue;
        const arrMatch = /\[([^\]]+)\]/u.exec(m[2]);
        const decodedLen = strMatch ? strMatch[1].replace(/\\x[0-9a-fA-F]{2}|\\./gu, "_").length : 0;
        const elemCount = arrMatch ? arrMatch[1].split(",").filter((item) => item.trim().length > 0).length : 0;
        if (decodedLen >= 16 || elemCount >= 16) {
          const offset = m.index + (m[0].startsWith("\n") ? 1 : 0);
          hits.push({ line: lineOf(masked, offset), detail: `${m[1]} (${Math.max(decodedLen, elemCount)}B)` });
        }
      }
      return hits;
    },
  },
  {
    id: "rust-server-unsafe-forbid",
    hardZero: true,
    matchesFile: (f) => SERVER_RS_RE.test(f) || SERVER_CARGO_RE.test(f),
    scan(file, content, root, readSource) {
      const readCompanion = readSource ?? ((rel) => fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), "utf8") : null);
      const hits = [];
      if (SERVER_LIB_RE.test(file) || SERVER_CARGO_RE.test(file)) {
        const crateDir = file.slice(0, file.includes("/src/") ? file.indexOf("/src/") : file.lastIndexOf("/"));
        const libPath = `${crateDir}/src/lib.rs`;
        const cargoPath = `${crateDir}/Cargo.toml`;
        const libText = file === libPath ? content : readCompanion(libPath);
        if (libText !== null) {
          const hasAttr = /#!\[forbid\(\s*unsafe_code\s*\)\]/u.test(maskRust(libText, { blankStrings: true, stripCfgTest: false }));
          let hasCargoForbid = false;
          if (!hasAttr) {
            const cargoText = file === cargoPath ? content : readCompanion(cargoPath);
            hasCargoForbid = cargoText !== null && hasCargoForbidUnsafe(cargoText);
          }
          if (!hasAttr && !hasCargoForbid) hits.push({ line: 1, detail: `${libPath} unsafe_code forbid 누락` });
        }
      }
      if (SERVER_RS_RE.test(file) && content.includes("unsafe")) {
        const codeOnly = maskRust(content, { blankStrings: true, stripCfgTest: false });
        for (const m of codeOnly.matchAll(/\bunsafe\s*(?:\{|fn\b|impl\b|trait\b|extern\b)/gu)) {
          hits.push({ line: lineOf(codeOnly, m.index), detail: m[0].replace(/\s+/gu, " ") });
        }
      }
      return hits;
    },
  },
  {
    id: "rust-cookie-plaintext-fallback",
    matchesFile: (f) => f.startsWith("crates/toonstudio-core-api/src/") && isNonTestRs(f),
    quickTest: (s) => s.includes("encrypt_session_cookie_token"),
    scan(_file, content) {
      const masked = maskRust(content, { blankStrings: true, stripCfgTest: true });
      const hits = [];
      for (const m of masked.matchAll(/\bencrypt_session_cookie_token\s*\(/gu)) {
        const openIdx = m.index + m[0].length - 1;
        const afterIdx = openIdx + extractCallSpan(masked, openIdx).length + 2;
        if (/^\s*\.unwrap_or\s*\(/u.test(masked.slice(afterIdx, afterIdx + 40))) {
          hits.push({ line: lineOf(masked, m.index), detail: "encrypt_session_cookie_token(...).unwrap_or(" });
        }
      }
      return hits;
    },
  },
  {
    id: "workflow-unpinned-action",
    matchesFile: (f) => WORKFLOW_RE.test(f),
    quickTest: (s) => s.includes("uses:"),
    scan(_file, content) {
      const hits = [];
      const lines = content.split(/\r?\n/u);
      const usesRe = /^\s*(?:-\s*)?uses:\s*["']?([^"'\s#]+)["']?/u;
      for (let i = 0; i < lines.length; i += 1) {
        if (/^\s*#/u.test(lines[i])) continue;
        const m = usesRe.exec(lines[i]);
        if (!m || m[1].startsWith("./") || m[1].startsWith("docker://")) continue;
        const sha = m[1].includes("@") ? m[1].slice(m[1].lastIndexOf("@") + 1) : "";
        if (!/^[0-9a-f]{40}$/iu.test(sha)) hits.push({ line: i + 1, detail: m[1] });
      }
      return hits;
    },
  },
];

export const RULE_IDS = Object.freeze(RULE_DEFS.map((r) => r.id));
const RULE_MAP = new Map(RULE_DEFS.map((r) => [r.id, r]));
function runGit(root, args, { allowFailure = false } = {}) {
  const res = spawnSync("git", ["-c", "core.quotepath=false", ...args], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (res.error) throw res.error;
  if ((res.status ?? 1) !== 0 && !allowFailure) throw new BaselineError(`git ${args.join(" ")} 실패: ${res.stderr.trim()}`);
  return res;
}
const gitPaths = (root, args) => [...new Set(runGit(root, args).stdout.split("\0").filter(Boolean).map(normalizePath))].sort(compareText);

/** 스테이징 검사에 동일한 Git 인덱스 블롭 스냅샷을 사용한다. 작업트리 파일을 열지 않는다. */
function readStagedSnapshot(root) {
  const index = new Map();
  const rawEntries = runGit(root, ["ls-files", "--stage", "-z"]).stdout;
  for (const raw of rawEntries.split("\0").filter(Boolean)) {
    const match = /^(\d+) ([0-9a-f]+) ([0-3])\t([\s\S]+)$/u.exec(raw);
    if (!match) throw new BaselineError("Git 인덱스 엔트리를 읽을 수 없습니다.");
    const [, mode, oid, stage, filename] = match;
    const file = normalizePath(filename);
    if (stage !== "0" || index.has(file)) throw new BaselineError(`해결되지 않은 Git 인덱스: ${file}`);
    index.set(file, { mode, oid });
  }
  const cache = new Map();
  const readSource = (file) => {
    if (cache.has(file)) return cache.get(file);
    const entry = index.get(file);
    if (!entry) return null;
    if (!/^100(?:644|755)$/u.test(entry.mode)) throw new BaselineError(`일반 파일이 아닌 Git 인덱스 엔트리: ${file}`);
    const content = runGit(root, ["cat-file", "blob", entry.oid]).stdout;
    cache.set(file, content);
    return content;
  };
  const rawChanges = runGit(root, ["diff", "--cached", "--no-renames", "--name-status", "--diff-filter=ACDMRTU", "-z", "--"]).stdout.split("\0");
  if (rawEntries !== runGit(root, ["ls-files", "--stage", "-z"]).stdout) throw new BaselineError("검사 도중 Git 인덱스가 변경됐습니다.");
  if (rawChanges.pop() !== "" || rawChanges.length % 2 !== 0) throw new BaselineError("스테이징 변경 목록을 읽을 수 없습니다.");
  const files = new Set();
  for (let i = 0; i < rawChanges.length; i += 2) {
    const status = rawChanges[i];
    const file = normalizePath(rawChanges[i + 1]);
    if (status === "D") {
      if (index.has(file)) throw new BaselineError(`삭제된 파일의 Git 인덱스가 일치하지 않습니다: ${file}`);
      // Cargo.toml 삭제로 남은 lib의 forbid 선언까지 사라졌는지 검사한다.
      if (SERVER_CARGO_RE.test(file)) {
        const lib = `${file.slice(0, file.lastIndexOf("/"))}/src/lib.rs`;
        if (index.has(lib)) files.add(lib);
      }
      continue;
    }
    if (!index.has(file)) throw new BaselineError(`스테이징 파일의 Git 인덱스가 없습니다: ${file}`);
    files.add(file);
  }
  return { files: [...files].sort(compareText), readSource };
}

function listTargetFiles(root, mode) {
  if (mode === "staged") return readStagedSnapshot(root).files;
  const deleted = new Set(gitPaths(root, ["ls-files", "-z", "--deleted"]));
  return gitPaths(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).filter((f) => !deleted.has(f));
}

export function scanFiles(root, files, fileCache = null, readSource = null) {
  const getSource = (rel) => {
    if (fileCache?.has(rel)) return fileCache.get(rel);
    if (readSource) return readSource(rel);
    try { return fs.readFileSync(path.join(root, rel), "utf8"); } catch { return null; }
  };
  const rules = Object.fromEntries(RULE_DEFS.map((r) => [r.id, { total: 0, files: {}, details: [] }]));
  for (const rel of files) {
    const matching = RULE_DEFS.filter((r) => r.matchesFile(rel));
    if (matching.length === 0) continue;
    const content = getSource(rel);
    if (content === null) continue;
    for (const rule of matching) {
      if (rule.quickTest && !rule.quickTest(content)) continue;
      const hits = rule.scan(rel, content, root, readSource ? getSource : null);
      if (hits.length === 0) continue;
      const bucket = rules[rule.id];
      bucket.files[rel] = (bucket.files[rel] ?? 0) + hits.length;
      bucket.total += hits.length;
      for (const hit of hits) bucket.details.push({ file: rel, line: hit.line, detail: hit.detail });
    }
  }
  return rules;
}

async function preloadMatchingFiles(root, files, concurrency = 16) {
  const targets = files.filter((rel) => RULE_DEFS.some((r) => r.matchesFile(rel)));
  const cache = new Map();
  let idx = 0;
  async function worker() {
    while (idx < targets.length) {
      const rel = targets[idx]; idx += 1;
      try { cache.set(rel, await fsp.readFile(path.join(root, rel), "utf8")); } catch { cache.set(rel, null); }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
  return cache;
}

export function buildBaselineFromScan(scan) {
  const rules = {};
  for (const rule of RULE_DEFS) {
    const files = Object.fromEntries(Object.entries(scan[rule.id].files).filter(([, c]) => c > 0).sort(([a], [b]) => compareText(a, b)));
    const total = Object.values(files).reduce((sum, n) => sum + n, 0);
    rules[rule.id] = rule.hardZero ? { total: 0, hardZero: true, files: {} } : { total, files };
  }
  return { schemaVersion: BASELINE_SCHEMA_VERSION, description: "반복 보안 이슈 재발 방지 단방향 래칫 기준선 (감축은 --tighten, 수동 증가·재초기화 금지)", rules };
}

export function validateBaseline(raw) {
  if (!raw || typeof raw !== "object" || raw.schemaVersion !== BASELINE_SCHEMA_VERSION || !raw.rules || typeof raw.rules !== "object") {
    throw new BaselineError("보안 래칫 기준선 스키마가 올바르지 않습니다.");
  }
  for (const id of Object.keys(raw.rules)) if (!RULE_MAP.has(id)) throw new BaselineError(`알 수 없는 보안 래칫 규칙입니다: ${id}`);
  const rules = {};
  for (const rule of RULE_DEFS) {
    const entry = raw.rules[rule.id];
    if (!entry || typeof entry !== "object" || !entry.files || typeof entry.files !== "object") throw new BaselineError(`기준선 규칙 누락 또는 손상: ${rule.id}`);
    const files = {};
    let total = 0;
    for (const [file, count] of Object.entries(entry.files)) {
      if (!Number.isInteger(count) || count < 0) throw new BaselineError(`잘못된 카운트(${rule.id}:${file}=${count})`);
      if (rule.hardZero && count > 0) throw new RefusedError(`하드 상한 0 규칙(${rule.id})에는 기준선 예외(${file})를 허용하지 않습니다.`);
      if (count > 0) { files[normalizePath(file)] = count; total += count; }
    }
    if (rule.hardZero && (entry.total ?? 0) > 0) throw new RefusedError(`하드 상한 0 규칙(${rule.id})의 total은 0이어야 합니다.`);
    rules[rule.id] = rule.hardZero ? { total: 0, hardZero: true, files: {} } : { total, files };
  }
  return { schemaVersion: BASELINE_SCHEMA_VERSION, description: raw.description ?? "", rules };
}

function assertNotInflatedAgainstHistory(root, relBaseline, current) {
  const seen = new Set();
  for (const ref of ["origin/main", "main", "HEAD"]) {
    const shaRes = runGit(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { allowFailure: true });
    if ((shaRes.status ?? 1) !== 0) continue;
    const sha = shaRes.stdout.trim();
    if (seen.has(sha)) continue;
    seen.add(sha);
    const shown = runGit(root, ["show", `${sha}:${relBaseline}`], { allowFailure: true });
    if ((shown.status ?? 1) !== 0) continue;
    const prev = validateBaseline(JSON.parse(shown.stdout));
    for (const rule of RULE_DEFS) {
      for (const [file, count] of Object.entries(current.rules[rule.id].files)) {
        const limit = prev.rules[rule.id].files[file] ?? 0;
        if (count > limit) throw new RefusedError(`래칫 기준선 변조 감지(${relBaseline}): ${ref} 대비 ${rule.id} ${file} (${limit} -> ${count}) 증가는 허용되지 않습니다.`);
      }
    }
  }
}

export function evaluateScanAgainstBaseline(scan, baseline) {
  const violations = [];
  const tightenable = [];
  for (const rule of RULE_DEFS) {
    const cur = scan[rule.id];
    if (rule.hardZero) {
      for (const d of cur.details) violations.push({ rule: rule.id, hardZero: true, ...d, limit: 0, actual: cur.files[d.file] });
      continue;
    }
    const baseFiles = baseline.rules[rule.id].files;
    for (const [file, actual] of Object.entries(cur.files)) {
      const limit = baseFiles[file] ?? 0;
      if (actual > limit) violations.push({ rule: rule.id, hardZero: false, file, limit, actual, sample: cur.details.filter((d) => d.file === file).slice(0, 3) });
    }
    for (const [file, limit] of Object.entries(baseFiles)) {
      const actual = cur.files[file] ?? 0;
      if (actual < limit) tightenable.push({ rule: rule.id, file, limit, actual });
    }
  }
  return { violations, tightenable };
}

function parseArguments(argv) {
  const opts = { mode: null, json: false, dryRun: false, help: false, root: ROOT, baseline: DEFAULT_BASELINE };
  const setMode = (next) => { if (opts.mode && opts.mode !== next) throw new UsageError(`--${opts.mode} 와 --${next} 는 함께 사용할 수 없습니다.`); opts.mode = next; };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const take = () => { const v = argv[i + 1]; if (v === undefined || v.startsWith("--")) throw new UsageError(`${arg} 에는 값이 필요합니다.`); i += 1; return v; };
    if (arg === "--all") setMode("all");
    else if (arg === "--staged") setMode("staged");
    else if (arg === "--tighten") setMode("tighten");
    else if (arg === "--write-baseline") setMode("write-baseline");
    else if (arg === "--json") opts.json = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--root") opts.root = path.resolve(take());
    else if (arg === "--baseline") opts.baseline = take();
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new UsageError(`알 수 없는 인자: ${arg}`);
  }
  opts.mode ??= "all"; return opts;
}

const formatSummary = (scan) => RULE_DEFS.map((r) => `  - ${r.id}${r.hardZero ? " (하드 0)" : ""}: ${scan[r.id].total}건 / ${Object.keys(scan[r.id].files).length}파일`);
const writeJson = (p, data) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, `${JSON.stringify(data, null, 2)}\n`, "utf8"); };

export function main(argv = process.argv.slice(2), { log = console.log, error = console.error, fileCache = null, preloadedFiles = null } = {}) {
  try {
    const started = performance.now();
    const opts = parseArguments(argv);
    if (opts.help) { log(USAGE); return 0; }
    const baselinePath = path.resolve(opts.root, opts.baseline);
    const relBaseline = normalizePath(path.relative(opts.root, baselinePath) || opts.baseline);
    const staged = opts.mode === "staged" ? readStagedSnapshot(opts.root) : null;
    const baselineText = staged
      ? staged.readSource(relBaseline)
      : fs.existsSync(baselinePath) ? fs.readFileSync(baselinePath, "utf8") : null;
    const existing = baselineText !== null ? validateBaseline(JSON.parse(baselineText)) : null;

    if (opts.mode === "write-baseline") {
      const hist = runGit(opts.root, ["rev-list", "--all", "--max-count=1", "--", relBaseline], { allowFailure: true });
      if (existing || ((hist.status ?? 1) === 0 && hist.stdout.trim().length > 0)) {
        throw new RefusedError(`기존 기준선(${relBaseline})이 이미 존재합니다. 수동 증가·재초기화는 금지되며 개선 후 --tighten 만 허용됩니다.`);
      }
      const scan = scanFiles(opts.root, preloadedFiles ?? listTargetFiles(opts.root, "all"), fileCache);
      const hard = evaluateScanAgainstBaseline(scan, buildBaselineFromScan(scan)).violations.filter((v) => v.hardZero);
      if (hard.length > 0) throw new RefusedError(`하드 상한 0 위반(${hard.map((v) => `${v.file}:${v.line}`).join(", ")})이 있어 기준선을 생성할 수 없습니다.`);
      const baseline = buildBaselineFromScan(scan);
      if (!opts.dryRun) writeJson(baselinePath, baseline);
      const elapsedMs = Math.round(performance.now() - started);
      log(opts.json ? JSON.stringify({ ok: true, mode: opts.mode, elapsedMs, baseline: relBaseline, rules: baseline.rules }, null, 2)
        : [`보안 회귀 래칫 기준선 생성: ${relBaseline} (${elapsedMs}ms)`, ...formatSummary(scan)].join("\n"));
      return 0;
    }

    if (!existing) throw new BaselineError(`기준선이 없습니다: ${relBaseline}`);
    assertNotInflatedAgainstHistory(opts.root, relBaseline, existing);
    const files = staged ? staged.files : (preloadedFiles ?? listTargetFiles(opts.root, "all"));
    const scan = scanFiles(opts.root, files, staged ? null : fileCache, staged?.readSource);

    if (opts.mode === "tighten") {
      const { violations } = evaluateScanAgainstBaseline(scan, existing);
      if (violations.length > 0) { error(`위반 ${violations.length}건이 있어 --tighten 을 수행할 수 없습니다.`); return 1; }
      const next = buildBaselineFromScan(scan);
      if (!opts.dryRun) writeJson(baselinePath, next);
      const elapsedMs = Math.round(performance.now() - started);
      const beforeTotal = Object.values(existing.rules).reduce((s, r) => s + r.total, 0);
      const afterTotal = Object.values(next.rules).reduce((s, r) => s + r.total, 0);
      log(opts.json ? JSON.stringify({ ok: true, mode: opts.mode, elapsedMs, beforeTotal, afterTotal, rules: next.rules }, null, 2)
        : [`보안 회귀 래칫 기준선 하향 잠금: ${beforeTotal} -> ${afterTotal} (${elapsedMs}ms)`, ...formatSummary(scan)].join("\n"));
      return 0;
    }

    const { violations, tightenable } = evaluateScanAgainstBaseline(scan, existing);
    const elapsedMs = Math.round(performance.now() - started);
    if (opts.json) {
      log(JSON.stringify({ ok: violations.length === 0, mode: opts.mode, elapsedMs, scannedFiles: files.length, violations, tightenable: opts.mode === "all" ? tightenable : [] }, null, 2));
    } else {
      const label = opts.mode === "staged" ? "스테이징" : "전체 저장소";
      const lines = [`보안 회귀 래칫 검사 ${violations.length > 0 ? "실패" : "통과"} [${label}] (대상 ${files.length.toLocaleString("en-US")}개 · ${elapsedMs}ms)`];
      if (opts.mode === "all") lines.push(...formatSummary(scan));
      if (violations.length > 0) {
        lines.push("", `차단된 보안 회귀 ${violations.length}건:`);
        for (const v of violations) {
          lines.push(v.hardZero ? `  ✗ [${v.rule}] ${v.file}:${v.line} — ${v.detail} (하드 상한 0)` : `  ✗ [${v.rule}] ${v.file} (기준선 ${v.limit} -> 현재 ${v.actual})`);
        }
      } else if (opts.mode === "all" && tightenable.length > 0) {
        lines.push(`참고: 기준선 대비 개선된 항목 ${tightenable.length}건이 있습니다. \`node scripts/check-security-regressions.mjs --tighten\` 으로 낮추세요.`);
      }
      log(lines.join("\n"));
    }
    return violations.length > 0 ? 1 : 0;
  } catch (caught) {
    if (caught instanceof UsageError) { error(`${caught.message}\n${USAGE}`); return 2; }
    error(caught instanceof Error ? caught.message : String(caught));
    return caught instanceof RefusedError ? 1 : 2;
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) {
  const argv = process.argv.slice(2);
  let opts; try { opts = parseArguments(argv); } catch { opts = null; }
  if (opts && !opts.help && opts.mode !== "staged") {
    const preloadedFiles = listTargetFiles(opts.root, "all");
    process.exitCode = main(argv, { fileCache: await preloadMatchingFiles(opts.root, preloadedFiles), preloadedFiles });
  } else process.exitCode = main(argv);
}
