import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Core API가 사용하는 로컬 크레이트의 단위 테스트는 경로 이동 후에도 필수 CI가 실행한다. */
export function coreApiRustTestPackages(metadata) {
  const packages = metadata.packages;
  if (!Array.isArray(packages)) throw new Error("Cargo metadata packages are missing");
  const root = packages.find((pkg) => pkg.name === "toonstudio-core-api");
  if (!root) throw new Error("Core API package is missing from Cargo metadata");
  const byPath = new Map(packages.map((pkg) => [resolve(dirname(pkg.manifest_path)), pkg]));
  const visited = new Set();
  function visit(pkg) {
    if (visited.has(pkg.name)) return;
    visited.add(pkg.name);
    for (const dependency of pkg.dependencies) {
      if (!dependency.path) continue;
      const target = byPath.get(resolve(dependency.path));
      if (!target) throw new Error(`Missing local Cargo dependency: ${dependency.name}`);
      visit(target);
    }
  }
  visit(root);
  // 의존 패키지의 테스트는 core-api 단독 cargo test 명령으로 실행되지 않는다.
  return [...visited].sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const metadata = JSON.parse(readFileSync(process.argv[2], "utf8"));
  process.stdout.write(coreApiRustTestPackages(metadata).join("\n") + "\n");
}
