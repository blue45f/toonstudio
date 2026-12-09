import { access, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Script } from "node:vm";
import ts from "typescript";
import { runtimeSpecifiers } from "./verify-api-runtime-imports.mjs";

const WORKSPACE_RUNTIME_PACKAGES = Object.freeze([
  {
    name: "@toonstudio/core",
    sourceManifest: new URL("../packages/core/package.json", import.meta.url),
    compiledDirectory: "packages/core",
    exports: {
      "./creator-role": "./creator-role.js",
      "./creator-resources": "./creator-resources.js",
      "./infrastructure-fabric": "./infrastructure-fabric.js",
      "./production": "./production/index.js",
    },
    subpathEntries: [
      {
        target: "creator-role.js",
        compiledEntry: "packages/core/src/creator-role.js",
      },
      {
        target: "infrastructure-fabric.js",
        compiledEntry: "packages/core/src/infrastructure-fabric.js",
      },
      {
        target: "production/index.js",
        compiledEntry: "packages/core/src/production/index.js",
      },
      {
        target: "creator-resources.js",
        compiledEntry: "packages/core/src/creator-resources.js",
      },
    ],
  },
  {
    name: "@toonstudio/studio-project-model",
    sourceManifest: new URL("../packages/studio-project-model/package.json", import.meta.url),
    compiledDirectory: "packages/studio-project-model",
    compiledEntry: "packages/studio-project-model/src/index.js",
    exports: { ".": "./index.js", ...Object.fromEntries(
      ["work-session", "work-session-evidence", "pinned-review-share", "review-delivery", "review-voice-note", "world-publication", "world-acoustic", "world-conversation", "recording-booth-asset"].map((name) => [`./${name}`, `./${name}.js`]),
    ) },
    subpathEntries: ["work-session", "work-session-evidence", "pinned-review-share", "review-delivery", "review-voice-note", "world-publication", "world-acoustic", "world-conversation", "recording-booth-asset"].map((name) => ({
      target: `${name}.js`, compiledEntry: `packages/studio-project-model/src/graph/${name}.js`,
    })),
  },
  {
    name: "@toonstudio/studio-format-gateway",
    compiledEntry: "packages/studio-format-gateway/src/index.js",
  },
]);

async function contractsRuntimeDefinition(root) {
  const name = "@toonstudio/contracts";
  const sourceManifest = new URL("../packages/contracts/package.json", import.meta.url);
  const manifest = JSON.parse(await readFile(sourceManifest, "utf8"));
  // 기존 필수 계약을 보존하고, 실제 출력의 require만 정식 package exports에 연결한다.
  const subpaths = new Set(["./security/csrf", "./production-workspace", "./operation-policy", "./creator-publication-integrity"]);
  const files = (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
    .map((entry) => resolve(entry.parentPath, entry.name))
    .filter((filename) => !relative(root, filename).split(sep).includes("node_modules"))
    .sort();
  for (const filename of files) {
    for (const specifier of runtimeSpecifiers(await readFile(filename, "utf8"), filename)) {
      if (specifier === name) subpaths.add(".");
      else if (specifier.startsWith(`${name}/`)) subpaths.add(`.${specifier.slice(name.length)}`);
    }
  }
  const entries = [...subpaths].map((subpath) => {
    const source = manifest.exports[subpath]?.default;
    if (typeof source !== "string" || !source.startsWith("./src/") || !/\.(?:ts|mjs)$/u.test(source)
      || source.includes("\\") || subpath.includes("\\")
      || source.split("/").includes("..") || subpath.split("/").includes("..")) {
      throw new Error(`API 계약 내보내기를 확인할 수 없습니다: ${name}${subpath.slice(1)}. packages/contracts/package.json의 정식 exports를 확인하세요.`);
    }
    const runtimeSource = source.endsWith(".mjs")
      ? resolve(dirname(fileURLToPath(sourceManifest)), source) : undefined;
    return {
      subpath,
      target: subpath === "." ? "index.js" : `${subpath.slice(2)}.js`,
      compiledEntry: `packages/contracts/${source.slice(2, runtimeSource ? -4 : -3)}.js`,
      ...(runtimeSource ? { runtimeSource } : {}),
    };
  });
  return {
    name,
    sourceManifest,
    compiledDirectory: "packages/contracts",
    compiledEntry: entries.find((entry) => entry.subpath === ".")?.compiledEntry,
    exports: Object.fromEntries(entries.map((entry) => [entry.subpath, `./${entry.target}`])),
    subpathEntries: entries.filter((entry) => entry.subpath !== "."),
    runtimeSources: entries.filter((entry) => entry.runtimeSource),
  };
}

/** .mjs 정본도 기존 CommonJS 출력과 같은 검사 경계에 둔다. 실행 코드를 따로 구현하지 않는다. */
async function emitRuntimeContractSource(root, entry) {
  const source = await readFile(entry.runtimeSource, "utf8");
  const emitted = ts.transpileModule(source, {
    // .mjs 이름은 module 옵션과 무관하게 ESM을 유지하므로 배포할 .js 형식으로 emit한다.
    fileName: entry.compiledEntry,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, newLine: ts.NewLineKind.LineFeed },
  });
  if (emitted.diagnostics?.some(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error)) {
    throw new Error(`API 계약을 CommonJS로 변환하지 못했습니다: ${entry.subpath}. 정식 계약 원본을 확인한 뒤 API 빌드를 다시 실행하세요.`);
  }
  try {
    // top-level await/import.meta처럼 동기 require로 읽을 수 없는 코드를 배포 전에 거절한다.
    new Script(emitted.outputText, { filename: entry.compiledEntry });
  } catch (cause) {
    throw new Error(`API 계약을 동기 CommonJS로 읽을 수 없습니다: ${entry.subpath}. 계약의 실행 형식을 확인한 뒤 API 빌드를 다시 실행하세요.`, { cause });
  }
  const target = resolve(root, entry.compiledEntry);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, emitted.outputText, "utf8");
}

function packageDirectory(root, packageName) {
  return resolve(root, "node_modules", ...packageName.split("/"));
}

function requirePath(fromDirectory, target) {
  const path = relative(fromDirectory, target).replaceAll("\\", "/");
  return path.startsWith(".") ? path : `./${path}`;
}

// API가 emit한 공개 계약만 배포한다. 타입 전용·Web 전용 계약까지 강제로 emit하지 않는다.
async function emittedWorkspaceSubpaths(root, definition) {
  const manifest = JSON.parse(await readFile(definition.sourceManifest, "utf8"));
  const entries = [];
  for (const [subpath, entry] of Object.entries(manifest.exports)) {
    if (subpath === "." && definition.compiledEntry) continue;
    const source = typeof entry === "string" ? entry : entry.import;
    if (!source?.startsWith("./src/") || !source.endsWith(".ts")) continue;
    const compiledEntry = `${definition.compiledDirectory}/${source.slice(2, -3)}.js`;
    try {
      await access(resolve(root, compiledEntry));
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    const target = definition.exports?.[subpath]?.slice(2)
      ?? (subpath === "." ? "index.js" : `${subpath.slice(2)}.js`);
    entries.push({ subpath, target, compiledEntry });
  }
  return entries;
}

export async function stageApiWorkspaceRuntime(
  directory = fileURLToPath(new URL("../apps/api/dist/", import.meta.url)),
) {
  const root = resolve(directory);
  const staged = [];

  for (const definition of [await contractsRuntimeDefinition(root), ...WORKSPACE_RUNTIME_PACKAGES]) {
    for (const entry of definition.runtimeSources ?? []) await emitRuntimeContractSource(root, entry);
    const emittedSubpaths = definition.sourceManifest
      ? await emittedWorkspaceSubpaths(root, definition)
      : [];
    const subpathEntries = new Map((definition.subpathEntries ?? []).map((entry) => [entry.target, entry]));
    for (const entry of emittedSubpaths) subpathEntries.set(entry.target, entry);
    const exports = definition.exports ? { ...definition.exports } : undefined;
    for (const entry of emittedSubpaths) exports[entry.subpath] = `./${entry.target}`;
    const compiledEntry = definition.compiledEntry
      ? resolve(root, definition.compiledEntry)
      : null;
    if (compiledEntry) await access(compiledEntry);

    const targetDirectory = packageDirectory(root, definition.name);
    await mkdir(targetDirectory, { recursive: true });
    if (compiledEntry) {
      const shimTarget = requirePath(targetDirectory, compiledEntry);
      await writeFile(
        resolve(targetDirectory, "index.js"),
        `"use strict";\nmodule.exports = require(${JSON.stringify(shimTarget)});\n`,
        "utf8",
      );
    }
    for (const subpath of subpathEntries.values()) {
      const compiledSubpathEntry = resolve(root, subpath.compiledEntry);
      await access(compiledSubpathEntry);
      const target = resolve(targetDirectory, subpath.target);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(
        target,
        `"use strict";\nmodule.exports = require(${JSON.stringify(
          requirePath(dirname(target), compiledSubpathEntry),
        )});\n`,
        "utf8",
      );
    }

    await writeFile(
      resolve(targetDirectory, "package.json"),
      `${JSON.stringify({
        name: definition.name,
        private: true,
        ...((compiledEntry || exports?.["."]) ? { main: "./index.js" } : {}),
        ...(exports ? { exports } : {}),
      }, null, 2)}\n`,
      "utf8",
    );
    staged.push({ name: definition.name, compiledEntry, targetDirectory });
  }

  return Object.freeze(staged);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const directoryArgument = process.argv[2];
  const staged = await stageApiWorkspaceRuntime(directoryArgument);
  console.log(
    `Staged ${staged.length} API workspace runtime package(s): ${staged.map((entry) => entry.name).join(", ")}`,
  );
}
