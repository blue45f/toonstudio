/**
 * 기능 중심 네이밍 래칫 게이트 — Git unified diff 파서 보조 모듈.
 */
import path from "node:path";

const normalizePath = (value) => value.split(path.sep).join("/").replace(/^\.\//u, "");

/** Git diff 에서 C-style 따옴표로 감싸진 UTF-8 경로를 디코딩한다. */
export function unquoteGitPath(raw) {
  const trimmed = raw.replace(/\t$/u, "");
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"')) return trimmed;
  const inner = trimmed.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] !== "\\") {
      for (const b of Buffer.from(inner[i], "utf8")) bytes.push(b);
      continue;
    }
    i += 1;
    const next = inner[i];
    if (next === undefined) break;
    if (next >= "0" && next <= "7" && /^[0-7]{3}$/u.test(inner.slice(i, i + 3))) {
      bytes.push(Number.parseInt(inner.slice(i, i + 3), 8));
      i += 2;
    } else {
      const esc = { "\\": 92, '"': 34, a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11 }[next];
      bytes.push(esc ?? next.charCodeAt(0));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function parseDiffGitDstPath(line) {
  const rest = line.slice("diff --git ".length);
  if (rest.endsWith('"')) {
    const quoted = [];
    for (let i = 0; i < rest.length; i += 1) {
      if (rest[i] !== '"') continue;
      let j = i + 1;
      while (j < rest.length && (rest[j] !== '"' || rest[j - 1] === "\\")) j += 1;
      quoted.push(rest.slice(i, j + 1));
      i = j;
    }
    const last = quoted.at(-1);
    if (last) {
      const decoded = unquoteGitPath(last);
      return decoded.startsWith("b/") ? normalizePath(decoded.slice(2)) : normalizePath(decoded);
    }
  }
  const mid = (rest.length - 5) / 2;
  if (Number.isInteger(mid) && mid > 0 && rest.startsWith("a/") && rest.slice(2 + mid, 5 + mid) === " b/" && rest.slice(2, 2 + mid) === rest.slice(5 + mid)) {
    return normalizePath(rest.slice(5 + mid));
  }
  const idx = rest.lastIndexOf(" b/");
  return idx >= 0 ? normalizePath(rest.slice(idx + 3)) : null;
}

/** Git unified diff 본문에서 추가된 줄과 변경 파일 목록을 추출한다. */
export function parseUnifiedDiff(diffText) {
  const additions = [];
  const seenFiles = new Set();
  let currentFile = null;
  let currentLine = 0;
  let remOld = 0;
  let remNew = 0;

  for (const rawLine of diffText.split(/\r?\n/u)) {
    if (remOld > 0 || remNew > 0) {
      if (rawLine.startsWith("\\")) continue;
      if (rawLine.startsWith("+")) {
        if (currentFile) additions.push({ file: currentFile, line: currentLine, text: rawLine.slice(1) });
        currentLine += 1;
        remNew -= 1;
      } else if (rawLine.startsWith("-")) {
        remOld -= 1;
      } else if (rawLine.startsWith(" ")) {
        currentLine += 1;
        remOld -= 1;
        remNew -= 1;
      } else {
        return { additions, seenFiles, malformed: true };
      }
      continue;
    }
    if (rawLine.startsWith("diff --git ")) {
      currentFile = null;
      const dst = parseDiffGitDstPath(rawLine);
      if (dst) seenFiles.add(dst);
      continue;
    }
    if (rawLine.startsWith("+++ ")) {
      const target = unquoteGitPath(rawLine.slice(4));
      if (target === "/dev/null") { currentFile = null; continue; }
      currentFile = target.startsWith("b/") ? normalizePath(target.slice(2)) : normalizePath(target);
      seenFiles.add(currentFile);
      continue;
    }
    if (rawLine.startsWith("@@ ")) {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(rawLine);
      if (!hunk) return { additions, seenFiles, malformed: true };
      remOld = hunk[1] === undefined ? 1 : Number.parseInt(hunk[1], 10);
      currentLine = Number.parseInt(hunk[2], 10);
      remNew = hunk[3] === undefined ? 1 : Number.parseInt(hunk[3], 10);
    }
  }
  return { additions, seenFiles, malformed: remOld > 0 || remNew > 0 };
}

/** Git staged diff 텍스트에서 추가된 줄 배열을 반환한다. */
export const parseStagedDiffAdditions = (diffText) => parseUnifiedDiff(diffText).additions;
