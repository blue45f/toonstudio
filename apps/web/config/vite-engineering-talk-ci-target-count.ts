import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { normalizePath, type Plugin } from "vite";

export function engineeringTalkCiTargetCount(repositoryRoot: string): Plugin {
  const manifest = normalizePath(resolve(repositoryRoot, "scripts/ci-required-vitest-targets.txt"));
  return {
    name: "engineering-talk-ci-target-count",
    enforce: "pre",
    load: {
      filter: { id: manifest },
      async handler(id) {
        if (id !== manifest) return;
        // 좁은 체크아웃으로 실행하는 다른 검사는 CI 목록이나 실행기를 읽을 필요가 없다.
        const parser = pathToFileURL(resolve(repositoryRoot, "scripts/ci-core-regression-shards-impl.mjs"));
        const { parseRequiredTargets } = await import(parser.href) as typeof import("../../../scripts/ci-core-regression-shards-impl.mjs");
        const count = parseRequiredTargets(readFileSync(manifest, "utf8")).length;
        return { code: `export default ${count};`, moduleType: "js" };
      },
    },
  };
}
