import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { REPOSITORY_ROOT } from "./typecheck-shards-checkpoint.mjs";
import { resolveTsgoExecutable } from "./typecheck-tsgo-engine.mjs";

/** 기본 웹 프로젝트 전체 검사에서만 로컬과 명시적으로 선택한 CI가 고정 안정판을 쓴다. */
export function resolveFullWebNativeCommand({
  scope,
  env = process.env,
  repositoryRoot = REPOSITORY_ROOT,
  project = resolve(repositoryRoot, "tsconfig.json"),
  resolvePreview = resolveTsgoExecutable,
} = {}) {
  const fullWeb = scope === "full" && project === resolve(repositoryRoot, "tsconfig.json");
  const ci = Boolean(env.CI || env.GITHUB_ACTIONS);
  const pinnedCi = ci && env.TOONSTUDIO_TSGO_PINNED_STABLE === "1";
  if (fullWeb && pinnedCi && env.TOONSTUDIO_TSGO_BIN !== undefined) {
    throw new Error("고정 안정판과 실행 경로를 동시에 지정할 수 없습니다. TOONSTUDIO_TSGO_BIN 설정을 제거하세요.");
  }
  if (!fullWeb || (ci && !pinnedCi) || env.TOONSTUDIO_TSGO_BIN !== undefined) {
    const executable = resolvePreview({ env });
    if (!executable) throw new Error("tsgo 실행 파일을 찾을 수 없습니다. PATH 또는 node_modules/.bin/tsgo를 확인하세요.");
    return { executable };
  }
  const workspace = resolve(repositoryRoot, "tools/typescript-native");
  const packageRoot = resolve(workspace, "node_modules/typescript");
  const entrypoint = resolve(packageRoot, "bin/tsc");
  const installedManifest = resolve(packageRoot, "package.json");
  if (!existsSync(entrypoint) || !existsSync(installedManifest)) {
    throw new Error("고정된 네이티브 TypeScript를 찾을 수 없습니다. pnpm install --frozen-lockfile을 실행하세요.");
  }
  const installed = JSON.parse(readFileSync(installedManifest, "utf8"));
  const expected = JSON.parse(readFileSync(resolve(workspace, "package.json"), "utf8")).devDependencies?.typescript;
  if (installed.name !== "typescript" || installed.version !== expected || !/^7\.\d+\.\d+$/u.test(installed.version)) {
    throw new Error("설치된 네이티브 TypeScript 버전이 저장소의 안정판 고정 버전과 다릅니다.");
  }
  return {
    executable: process.execPath,
    executableArgs: [entrypoint],
    compiler: { kind: "native-stable", version: installed.version },
  };
}
