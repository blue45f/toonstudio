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

function compareCodeUnit(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function parseStringDictionary(source: string): Record<string, string> | null {
  const parsed: unknown = JSON.parse(source);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  for (const value of Object.values(parsed)) {
    if (typeof value !== "string") return null;
  }
  return parsed as Record<string, string>;
}

function sameStringDictionary(
  existing: Record<string, string>,
  merged: ReadonlyMap<string, string>,
): boolean {
  if (Object.keys(existing).length !== merged.size) return false;
  for (const [key, value] of merged) {
    if (!Object.hasOwn(existing, key) || existing[key] !== value) return false;
  }
  return true;
}

/** 정본 public 파일은 읽거나 쓰지 않고 세 번역 영역의 빌드 복사본만 압축·병합합니다. */
export async function compactI18nAssets(outDir: string): Promise<{
  files: number;
  beforeBytes: number;
  afterBytes: number;
}> {
  const summary = { files: 0, beforeBytes: 0, afterBytes: 0 };
  const localeRoot = path.join(outDir, "i18n");
  if (!await isExistingDirectory(outDir) || !await isExistingDirectory(localeRoot)) return summary;

  async function collect(directory: string, output: string[]): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error("번역 빌드 복사본에서 심볼릭 링크를 처리할 수 없습니다: " + filename);
      }
      if (entry.isDirectory()) {
        await collect(filename, output);
      } else if (entry.isFile() && entry.name.endsWith(".json")) {
        output.push(filename);
      }
    }
  }

  for (const scope of I18N_SCOPES) {
    const scopeDir = path.join(localeRoot, scope);
    if (!await isExistingDirectory(scopeDir)) continue;
    const jsonFiles: string[] = [];
    await collect(scopeDir, jsonFiles);

    const rootFiles = new Map<string, { filename: string; source: string; afterBytes: number }>();
    const namespaceFiles = new Map<string, Array<{ namespace: string; filename: string; source: string }>>();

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
        const afterBytes = compact === source ? bytes.byteLength : Buffer.byteLength(compact, "utf8");
        summary.files += 1;
        summary.beforeBytes += bytes.byteLength;
        summary.afterBytes += afterBytes;
        if (compact !== source) await writeFile(filename, compact);

        const parts = path.relative(scopeDir, filename).split(path.sep);
        if (parts.length === 1) {
          rootFiles.set(parts[0], { filename, source: compact, afterBytes });
        } else if (parts.length === 2) {
          const [namespace, localeFile] = parts;
          const bucket = namespaceFiles.get(localeFile) ?? [];
          bucket.push({ namespace, filename, source: compact });
          namespaceFiles.set(localeFile, bucket);
        }
      }
    }));

    // <ns>/<locale>.json이 있을 때만 정렬 병합해 <scope>/<locale>.json을 최신화한다.
    const sortedLocales = [...namespaceFiles.keys()].sort(compareCodeUnit);
    for (const localeFile of sortedLocales) {
      const entries = (namespaceFiles.get(localeFile) ?? [])
        .sort((left, right) => compareCodeUnit(left.namespace, right.namespace));
      const merged = new Map<string, string>();
      for (const entry of entries) {
        const dictionary = parseStringDictionary(entry.source);
        if (!dictionary) {
          throw new Error("번역 빌드 네임스페이스 JSON은 문자열 사전 객체여야 합니다: " + entry.filename);
        }
        for (const [key, value] of Object.entries(dictionary)) {
          merged.set(key, value);
        }
      }
      if (merged.size === 0) continue;

      const existingRoot = rootFiles.get(localeFile);
      if (existingRoot) {
        const existingDictionary = parseStringDictionary(existingRoot.source);
        if (existingDictionary && sameStringDictionary(existingDictionary, merged)) {
          continue;
        }
      }

      const sortedEntries = [...merged.entries()].sort(([left], [right]) => compareCodeUnit(left, right));
      const bundleJson = JSON.stringify(Object.fromEntries(sortedEntries));
      const bundleBytes = Buffer.byteLength(bundleJson, "utf8");
      const bundlePath = existingRoot?.filename ?? path.join(scopeDir, localeFile);
      await writeFile(bundlePath, bundleJson);
      if (existingRoot) {
        summary.afterBytes += bundleBytes - existingRoot.afterBytes;
      } else {
        summary.files += 1;
        summary.afterBytes += bundleBytes;
      }
    }
  }
  return summary;
}
