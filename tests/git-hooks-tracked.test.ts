import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const HOOKS = ["pre-commit", "pre-push", "prepare-commit-msg", "commit-msg"] as const;

/**
 * The git hooks are run straight from the tracked .husky/ directory (core.hooksPath=.husky, set
 * by `pnpm run prepare`), not from the husky-generated .husky/_ shim. That shim is gitignored and
 * only appears after `pnpm install`, so a worktree created with `git worktree add` had no hooks at
 * all and pushed unverified code to main four times in one day. Running the tracked scripts
 * directly means every worktree gets the same gate. These checks pin the two things that make
 * that work: the scripts must be executable and must carry a shebang, because git execs them
 * itself now instead of handing them to husky's `sh -e` runner.
 */
describe("tracked git hooks", () => {
  it("are executable in the index, so a fresh worktree can run them", () => {
    const index = execFileSync("git", ["ls-files", "-s", ".husky"], { cwd: root, encoding: "utf8" });
    for (const hook of HOOKS) {
      const line = index.split("\n").find((l) => l.endsWith(`.husky/${hook}`));
      expect(line, `${hook} is tracked`).toBeDefined();
      expect(line!.startsWith("100755"), `${hook} is mode 100755`).toBe(true);
    }
  });

  it("start with a POSIX shebang, because git execs them directly", () => {
    for (const hook of HOOKS) {
      const first = readFileSync(path.join(root, ".husky", hook), "utf8").split("\n")[0];
      expect(first, hook).toBe("#!/usr/bin/env sh");
    }
  });

  it("prepare는 훅 설정이 성공한 뒤 원고 그림을 생성하며 두 스크립트를 모두 Git에서 추적한다", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    // core.hooksPath 설정과 사용자 지정 훅 보존은 scripts/prepare-git-hooks.test.mjs에서 실제 Git 저장소로 검증한다.
    const scripts = ["scripts/prepare-git-hooks.mjs", "scripts/generate-manuscript-cards.mjs"];
    expect(pkg.scripts.prepare.split(/\s*&&\s*/u)).toEqual(scripts.map((script) => `node ${script}`));
    execFileSync("git", ["ls-files", "--error-unmatch", "--", ...scripts], { cwd: root });
  });
});
