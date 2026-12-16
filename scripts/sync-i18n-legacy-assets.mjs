import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  computeInputsDigest,
  listFilesSorted,
  readCacheStamp,
  verifyCachedOutputs,
  writeCacheStamp,
} from "./lib/static-gen-cache.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(path.dirname(MODULE_PATH), "..");
const root = path.resolve(repoRoot, "apps/web/public/i18n");
const GENERATOR_ID = "i18n-legacy-assets";
const I18N_BUCKETS = Object.freeze(["app", "admin", "studio"]);
const shellOnlyKeys = new Set([
  "control.language.group.englishBase",
  "control.language.group.translated",
]);

export function resolveDefaultI18nLegacyCacheFile(directory = root, env = process.env) {
  const configured = env.TOONSTUDIO_I18N_LEGACY_CACHE_FILE?.trim();
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(repoRoot, configured);
  }
  if (path.resolve(directory) === path.resolve(root)) {
    return path.join(repoRoot, "node_modules", ".cache", "toonstudio-gen", "i18n-legacy-assets.json");
  }
  return path.join(directory, ".i18n-legacy-cache.json");
}

function isolatedGitEnv(baseEnv = process.env) {
  const env = { ...baseEnv };
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_PREFIX",
  ]) {
    delete env[key];
  }
  return env;
}

function tryResolveCleanGitTreeHash(directory, execFileImpl = execFileSync) {
  try {
    const dirReal = realpathSync(directory);
    const gitEnv = isolatedGitEnv();
    const topRaw = execFileImpl("git", ["rev-parse", "--show-toplevel"], {
      cwd: dirReal,
      env: gitEnv,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    if (!topRaw) return null;
    const topReal = realpathSync(topRaw);
    const rel = path.relative(topReal, dirReal).replaceAll("\\", "/");
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;

    const statusOut = execFileImpl(
      "git",
      ["status", "--porcelain=v1", "--untracked-files=all", "--ignored", "--", rel],
      { cwd: topReal, env: gitEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    if (statusOut.trim() !== "") return null;

    const treeOid = execFileImpl("git", ["rev-parse", "--verify", "--quiet", `HEAD:${rel}`], {
      cwd: topReal,
      env: gitEnv,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    if (!/^[0-9a-f]{40}$/iu.test(treeOid)) return null;
    return { rel, treeOid };
  } catch {
    return null;
  }
}

export function computeI18nLegacyInputsHash(directory = root, execFileImpl = execFileSync) {
  const scriptFiles = [
    { path: MODULE_PATH, label: "scripts/sync-i18n-legacy-assets.mjs" },
    { path: path.join(path.dirname(MODULE_PATH), "lib/static-gen-cache.mjs"), label: "scripts/lib/static-gen-cache.mjs" },
  ];
  const gitTree = tryResolveCleanGitTreeHash(directory, execFileImpl);
  if (gitTree) {
    return {
      mode: "git-tree",
      digest: computeInputsDigest({
        rootDir: repoRoot,
        files: scriptFiles,
        extraValues: {
          gitTreeRel: gitTree.rel,
          gitTreeOid: gitTree.treeOid,
          shellOnlyKeys: [...shellOnlyKeys].sort(),
        },
      }).digest,
    };
  }

  const diskFiles = [...scriptFiles];
  for (const bucket of I18N_BUCKETS) {
    const bucketDir = path.join(directory, bucket);
    for (const rel of listFilesSorted(bucketDir, (entry) => entry.endsWith(".json"))) {
      diskFiles.push({ path: path.join(bucketDir, rel), label: `${bucket}/${rel}` });
    }
  }
  return {
    mode: "disk-hash",
    digest: computeInputsDigest({
      rootDir: repoRoot,
      files: diskFiles,
      extraValues: { shellOnlyKeys: [...shellOnlyKeys].sort() },
    }).digest,
  };
}

function collectFlatBucketFiles(directory) {
  const flatFiles = [];
  for (const bucket of I18N_BUCKETS) {
    const base = path.join(directory, bucket);
    let entries;
    try { entries = readdirSync(base); }
    catch { continue; }
    for (const name of entries.filter((item) => item.endsWith(".json")).sort()) {
      flatFiles.push(`${bucket}/${name}`);
    }
  }
  return flatFiles;
}

/** Keep legacy readers compatible without replacing newer authored namespace copy. */
export function synchronizeLegacyI18nAssets(directory = root, {
  check = false,
  materializeFlat = false,
  force = false,
  cacheFile,
  execFileSyncImpl = execFileSync,
} = {}) {
  const resolvedCacheFile = cacheFile === null ? null : (cacheFile ?? resolveDefaultI18nLegacyCacheFile(directory));
  let inputsHash = null;
  if (!check && resolvedCacheFile) {
    inputsHash = computeI18nLegacyInputsHash(directory, execFileSyncImpl).digest;
    if (!force) {
      const stamp = readCacheStamp(resolvedCacheFile);
      const flatFiles = collectFlatBucketFiles(directory);
      const recordedOutputs = stamp ? Object.keys(stamp.outputs) : [];
      const verifyTargets = [...new Set([...flatFiles, ...recordedOutputs])];
      if (recordedOutputs.length > 0 && verifyTargets.length > 0) {
        const verification = verifyCachedOutputs({
          rootDir: directory,
          generator: GENERATOR_ID,
          stamp,
          expectedInputsHash: inputsHash,
          requiredFiles: verifyTargets,
          hashedFiles: verifyTargets,
        });
        if (verification.hit) return [];
      }
    }
  }

  const changed = new Map();
  const renderedOutputs = [];
  const sync = (filename, dictionary, namespace = false) => {
    const contents = JSON.stringify(dictionary, null, 2) + "\n";
    renderedOutputs.push({ filename, contents });
    let current;
    try { current = readFileSync(filename, "utf8"); }
    // 신규 네임스페이스의 로케일 자산은 아직 파일이 없다. 없는 파일은 항상 갱신 대상이다.
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (current === contents) return;
    changed.set(filename, { contents, namespace });
  };
  for (const bucket of I18N_BUCKETS) {
    const base = path.join(directory, bucket);
    const namespaces = readdirSync(base, { withFileTypes: true })
      .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
    const locales = readdirSync(base).filter((name) => name.endsWith(".json"))
      .map((name) => name.slice(0, -5)).sort();
    const dictionaries = new Map();
    const owner = new Map();
    for (const locale of locales) {
      const parts = new Map();
      for (const namespace of namespaces) {
        const filename = path.join(base, namespace, locale + ".json");
        let dictionary;
        try { dictionary = JSON.parse(readFileSync(filename, "utf8")); }
        catch (error) { if (error.code === "ENOENT") continue; throw error; }
        parts.set(namespace, dictionary);
        for (const key of Object.keys(dictionary)) owner.set(key, namespace);
      }
      dictionaries.set(locale, parts);
    }
    // Recover keys stranded by a namespace migration; existing namespace values always win.
    for (const locale of locales) {
      const parts = dictionaries.get(locale);
      const merged = Object.assign({}, ...parts.values());
      const flat = JSON.parse(readFileSync(path.join(base, locale + ".json"), "utf8"));
      for (const [key, value] of Object.entries(flat)) {
        if (key in merged) continue;
        const namespace = owner.get(key) ?? key.split(".")[0];
        const part = parts.get(namespace);
        if (!part) throw new Error(`No existing namespace owns ${bucket}/${locale}/${key}`);
        part[key] = value;
        owner.set(key, namespace);
      }
    }
    // app·studio 묶음은 모든 로케일 팩이 같은 키 집합을 가진다(미번역 키는 영어 원문 폴백).
    // studio-i18n-loader.test.ts 가 75개 팩의 키 수를 한 값으로 고정한다. admin 은 ko/en 이 정본이고
    // 나머지 로케일은 부분 팩이라 채우지 않는다.
    if (bucket === "app" || bucket === "studio") {
      const reference = Object.assign({}, ...dictionaries.get("en").values());
      for (const locale of locales) {
        if (locale === "en" || locale === "ko") continue;
        const parts = dictionaries.get(locale);
        const merged = Object.assign({}, ...parts.values());
        for (const [key, value] of Object.entries(reference)) {
          if (key in merged || shellOnlyKeys.has(key)) continue;
          // Missing authored translations use the honest English fallback. The generated
          // coverage catalogue counts identical English strings as untranslated.
          const namespace = owner.get(key);
          if (!namespace) throw new Error(`Missing fallback namespace for ${locale}/${key}`);
          // ko/en만 먼저 작성한 신규 네임스페이스는 이 로케일 파일이 아직 없다.
          // I18N_GUIDE §3 절차대로 이 스크립트가 나머지 로케일 파일을 만든다.
          let part = parts.get(namespace);
          if (!part) {
            part = {};
            parts.set(namespace, part);
          }
          part[key] = value;
        }
        // 새로 만든 파일이 있어도 병합 순서는 네임스페이스 이름순으로 유지한다
        // (다시 실행해도 평면 자산이 달라지지 않게 하는 멱등성 조건).
        dictionaries.set(
          locale,
          new Map([...parts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
        );
      }
    }
    for (const locale of locales) {
      const parts = dictionaries.get(locale);
      for (const [namespace, dictionary] of parts) {
        sync(path.join(base, namespace, locale + ".json"), dictionary, true);
      }
      sync(path.join(base, locale + ".json"), Object.assign({}, ...parts.values()));
    }
  }
  if (materializeFlat) {
    const staleNamespaces = [...changed].filter(([, entry]) => entry.namespace)
      .map(([filename]) => path.relative(directory, filename));
    if (staleNamespaces.length > 0) {
      throw new Error(
        `번역 네임스페이스를 먼저 동기화하세요 (node scripts/sync-i18n-legacy-assets.mjs): ${staleNamespaces.join(", ")}`,
      );
    }
  }
  if (!check) {
    const writes = force ? renderedOutputs : [...changed].map(([filename, { contents }]) => ({ filename, contents }));
    for (const { filename, contents } of writes) {
      mkdirSync(path.dirname(filename), { recursive: true });
      writeFileSync(filename, contents);
    }
    if (resolvedCacheFile) {
      const flatFiles = collectFlatBucketFiles(directory);
      if (flatFiles.length > 0) {
        writeCacheStamp(resolvedCacheFile, {
          generator: GENERATOR_ID,
          inputsHash: inputsHash ?? computeI18nLegacyInputsHash(directory, execFileSyncImpl).digest,
          rootDir: directory,
          hashedFiles: flatFiles,
        });
      }
    }
  }
  return [...changed.keys()];
}

if (process.argv[1] && realpathSync(process.argv[1]) === MODULE_PATH) {
  const check = process.argv.includes("--check");
  const materializeFlat = process.argv.includes("--materialize-flat");
  const force = process.argv.includes("--force") || process.env.TOONSTUDIO_FORCE_I18N_LEGACY_GEN === "1";
  const changed = synchronizeLegacyI18nAssets(root, { check, materializeFlat, force });
  console.log(`[i18n-legacy] ${changed.length} ${check ? "out-of-sync" : "updated"} files`);
  if (check && changed.length) process.exitCode = 1;
}
