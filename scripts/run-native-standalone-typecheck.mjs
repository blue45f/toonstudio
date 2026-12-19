#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runGuardedTsgoCli } from "./run-tsgo-guarded.mjs";

// The native compiler lives outside the root and app .bin directories because
// both compiler generations publish a command named tsc.
const nativeCompiler = fileURLToPath(
  new URL("../tools/typescript-native/node_modules/typescript/bin/tsc", import.meta.url),
);

const [project, cache, ...extra] = process.argv.slice(2);
try {
  if (!project || project.startsWith("-") || cache?.startsWith("-") || extra.length) {
    throw new Error("Usage: run-native-standalone-typecheck.mjs <tsconfig> [native-tsbuildinfo]");
  }
  if (!existsSync(nativeCompiler)) {
    throw new Error("The pinned native TypeScript compiler is missing. Run pnpm install --frozen-lockfile.");
  }
  const args = ["-p", project, "--noEmit", "--pretty", "false"];
  if (cache) args.push("--incremental", "--tsBuildInfoFile", cache);
  process.exitCode = runGuardedTsgoCli(args, {
    executable: process.execPath,
    spawnSyncFn: (node, compilerArgs, options) => spawnSync(node, [nativeCompiler, ...compilerArgs], options),
    useLock: true,
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
