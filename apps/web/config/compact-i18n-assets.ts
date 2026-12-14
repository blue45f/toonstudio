import { lstat, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Stats } from "node:fs";

const I18N_SCOPES = ["app", "admin", "studio"] as const;
const I18N_COMPACTION_CONCURRENCY = 16;
const STRICT_UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

async function isExistingDirectory(directory: string): Promise<boolean> {
  let status: Stats;
  try {
    status = await lstat(directory);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
  if (!status.isDirectory()) {
    throw new Error("번역 빌드 영역은 심볼릭 링크가 아닌 디렉터리여야 합니다: " + directory);
  }
  return true;
}

/** 문자열·이스케이프·키 순서·숫자 표기를 그대로 두고 JSON 구문 밖 공백만 제거합니다. */
export function compactI18nJsonWhitespace(source: string): string {
  JSON.parse(source);
  const parts: string[] = [];
  const length = source.length;
  let inString = false;
  let escaped = false;
  let runStart = -1;
  for (let i = 0; i < length; i += 1) {
    const code = source.charCodeAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (code === 92 /* \\ */) escaped = true;
      else if (code === 34 /* " */) inString = false;
      continue;
    }
    if (code === 34 /* " */) {
      inString = true;
      if (runStart === -1) runStart = i;
      continue;
    }
    if (code === 32 /* space */ || code === 9 /* \t */ || code === 13 /* \r */ || code === 10 /* \n */) {
      if (runStart !== -1) {
        parts.push(source.slice(runStart, i));
        runStart = -1;
      }
      continue;
    }
    if (runStart === -1) runStart = i;
  }
  if (runStart !== -1) parts.push(source.slice(runStart, length));
  if (parts.length === 1 && parts[0].length === length) return source;
  return parts.join("");
}

/** 정본 public 파일은 읽거나 쓰지 않고 세 번역 영역의 빌드 복사본만 처리합니다. */
export async function compactI18nAssets(outDir: string): Promise<{
  files: number;
  beforeBytes: number;
  afterBytes: number;
}> {
  const summary = { files: 0, beforeBytes: 0, afterBytes: 0 };
  const localeRoot = path.join(outDir, "i18n");
  if (!await isExistingDirectory(outDir) || !await isExistingDirectory(localeRoot)) return summary;
  const jsonFiles: string[] = [];

  async function collect(directory: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error("번역 빌드 복사본에서 심볼릭 링크를 처리할 수 없습니다: " + filename);
      }
      if (entry.isDirectory()) {
        await collect(filename);
      } else if (entry.isFile() && entry.name.endsWith(".json")) {
        jsonFiles.push(filename);
      }
    }
  }

  for (const scope of I18N_SCOPES) {
    const directory = path.join(localeRoot, scope);
    if (await isExistingDirectory(directory)) await collect(directory);
  }

  let cursor = 0;
  const workerCount = Math.min(I18N_COMPACTION_CONCURRENCY, jsonFiles.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (cursor < jsonFiles.length) {
      const filename = jsonFiles[cursor];
      cursor += 1;
      const bytes = await readFile(filename);
      let source: string;
      try {
        source = STRICT_UTF8_DECODER.decode(bytes);
      } catch (error) {
        throw new Error("번역 빌드 JSON은 유효한 UTF-8이어야 합니다: " + filename, { cause: error });
      }
      let compact: string;
      try {
        compact = compactI18nJsonWhitespace(source);
      } catch (error) {
        throw new Error("번역 빌드 JSON 구문이 잘못되었습니다: " + filename, { cause: error });
      }
      summary.files += 1;
      summary.beforeBytes += bytes.byteLength;
      summary.afterBytes += compact === source ? bytes.byteLength : Buffer.byteLength(compact, "utf8");
      if (compact !== source) await writeFile(filename, compact);
    }
  }));
  return summary;
}
