import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { normalizePath, type Plugin } from "vite";

/** 좁은 체크아웃에서도 인덱스 전체를 센다. Git이 없는 소스 묶음은 동봉된 파일로 확인한다. */
function countPlaywrightSpecs(root: string) {
  const directory = resolve(root, "e2e");
  const paths = existsSync(resolve(root, ".git"))
    ? execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "e2e"], {
      cwd: root, encoding: "utf8",
    }).split("\0")
    : existsSync(directory)
      ? readdirSync(directory, { recursive: true, withFileTypes: true }).filter(file => file.isFile()).map(file => file.name)
      : null;
  return paths?.filter(path => /\.spec\.(?:ts|mts)$/u.test(path)).length ?? null;
}

export function engineeringTalkCiTargetCount(repositoryRoot: string): Plugin {
  const manifest = normalizePath(resolve(repositoryRoot, "scripts/ci-required-vitest-targets.txt"));
  const countsId = manifest + "?counts";
  return {
    name: "engineering-talk-ci-target-count",
    enforce: "pre",
    load: {
      filter: { id: countsId },
      async handler(id) {
        if (id !== countsId) return;
        // 좁은 체크아웃으로 실행하는 다른 검사는 CI 목록이나 실행기를 읽을 필요가 없다.
        const parser = pathToFileURL(resolve(repositoryRoot, "scripts/ci-core-regression-shards-impl.mjs"));
        const { parseRequiredTargets } = await import(parser.href) as typeof import("../../../scripts/ci-core-regression-shards-impl.mjs");
        const count = parseRequiredTargets(readFileSync(manifest, "utf8")).length;
        const specs = countPlaywrightSpecs(repositoryRoot);
        return { code: `export default ${count}; export const playwrightSpecCount = ${specs};`, moduleType: "js" };
      },
    },
  };
}
