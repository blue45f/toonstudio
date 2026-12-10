import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const setup = fileURLToPath(new URL("./prepare-git-hooks.mjs", import.meta.url));

for (const [name, options, expected] of [
  ["신규 체크아웃", {}, ".husky"],
  ["기존 생성형 래퍼 경로", { path: ".husky/_" }, ".husky"],
  ["현재 정상 설정", { path: ".husky" }, ".husky"],
  ["사용자 지정 훅", { path: "/custom/git-hooks" }, "/custom/git-hooks"],
  ["CI", { ci: "true" }, null],
  ["명시적으로 초기화를 끈 환경", { husky: "0" }, null],
  ["Git 없는 배포 파일", { archive: true }, null],
  ["bare 저장소", { bare: true }, null],
]) {
  test(`훅 설치의 단일 실제 경로 · ${name}`, () => {
    const cwd = mkdtempSync(join(tmpdir(), "toonstudio-prepare-hooks-"));
    const env = { ...process.env, CI: options.ci ?? "", HUSKY: options.husky ?? "",
      GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(cwd, "no-global-git-config") };
    for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_CONFIG", "GIT_CONFIG_COUNT"]) delete env[key];
    const git = (args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    try {
      if (!options.archive) git(options.bare ? ["init", "--bare", "-q"] : ["init", "-q"]);
      if (options.path) git(["config", "--local", "core.hooksPath", options.path]);
      const result = spawnSync(process.execPath, [setup], { cwd, env, encoding: "utf8" });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const config = spawnSync("git", ["config", "--local", "--get", "core.hooksPath"], { cwd, env, encoding: "utf8" });
      assert.equal(config.status === 0 ? config.stdout.trim() : null, expected);
      assert.equal(existsSync(join(cwd, ".husky", "_")), false);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
}
