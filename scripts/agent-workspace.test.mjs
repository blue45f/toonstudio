import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeScope, routeRecommendation, runWorkspace, scopesOverlap } from "./agent-workspace.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const MODULE_URL = new URL("./agent-workspace.mjs", import.meta.url).href;
const TEST_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" };
for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_PREFIX"]) delete TEST_ENV[key];
function git(cwd, args) {
  const result = spawnSync("git", args, { cwd, env: TEST_ENV, encoding: "utf8", timeout: 20_000 });
  assert.equal(result.status, 0, `fixture git ${args[0]}: ${result.stderr}`);
  return result.stdout.trim();
}
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "agent-workspace-test-")), repo = join(home, "repo"), worktrees = join(home, "worktrees"), remote = join(home, "remote.git");
  mkdirSync(repo); mkdirSync(worktrees);
  git(repo, ["init", "--initial-branch=main"]);
  git(repo, ["config", "user.name", "작업 테스트"]);
  git(repo, ["config", "user.email", "workspace-test@example.test"]);
  git(repo, ["config", "commit.gpgsign", "false"]);
  for (const [file, value] of [["AGENTS.md", "# 기준\n"], ["package.json", "{}\n"], ["src/a.txt", "초기\n"], ["src/b.txt", "초기\n"], ["docs/readme.md", "문서\n"]]) {
    mkdirSync(join(repo, file, ".."), { recursive: true }); writeFileSync(join(repo, file), value);
  }
  git(repo, ["add", "."]); git(repo, ["commit", "-m", "test(workspace): 초기 fixture"]);
  git(home, ["init", "--bare", remote]); git(repo, ["remote", "add", "origin", remote]);
  const base = git(repo, ["rev-parse", "HEAD"]), stateDir = join(repo, ".git", "agent-workspaces");
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(home, { recursive: true, force: true }));
  const run = (args) => runWorkspace(args, { repository: repo });
  const create = (name, scopes = ["src/a.txt"], extra = []) => run(["create", "--task", name, ...scopes.flatMap((scope) => ["--scope", scope]), "--base", base, "--root", worktrees, ...extra]);
  return { home, repo, worktrees, remote, base, stateDir, run, create };
}
function commit(task, path = "src/a.txt", value = "수정\n") {
  mkdirSync(join(task.worktree, path, ".."), { recursive: true }); writeFileSync(join(task.worktree, path), value);
  git(task.worktree, ["add", "--", path]); git(task.worktree, ["commit", "-m", "test(workspace): 독립 변경"]);
  return git(task.worktree, ["rev-parse", "HEAD"]);
}
function childRun(repository, args) {
  const loader = `import { runWorkspace } from ${JSON.stringify(MODULE_URL)}; try { console.log(JSON.stringify(runWorkspace(JSON.parse(process.argv[2]), { repository: process.argv[1] }))); } catch (error) { console.error(error.message); process.exitCode = 1; }`;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", loader, repository, JSON.stringify(args)], { env: TEST_ENV });
    let stdout = "", stderr = "";
    child.stdout.on("data", (data) => { stdout += data; }); child.stderr.on("data", (data) => { stderr += data; });
    child.on("error", reject); child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

test("status와 route는 저장소 원장을 만들거나 네트워크를 호출하지 않는다", (t) => {
  const f = fixture(t);
  assert.deepEqual(f.run(["status"]), { coordination: "same-clone-only", distributedLock: false, lock: { active: false }, tasks: [] });
  assert.equal(existsSync(f.stateDir), false);
  assert.equal(runWorkspace(["route", "--remaining-pct", "20"], { repository: "/missing/repo" }).mode, "preserve");
  assert.equal(existsSync(f.stateDir), false);
});

test("잔량 경계·unknown·잘못된 수치를 구분하고 자동 전환을 주장하지 않는다", () => {
  for (const [input, mode] of [[undefined, "conserve"], ["unknown", "conserve"], [null, "conserve"], [0, "exhausted"], [0.01, "reserve"], [5, "reserve"], [5.01, "preserve"], [20, "preserve"], [20.01, "normal"], [100, "normal"]]) {
    const result = routeRecommendation(input); assert.equal(result.mode, mode); assert.equal(result.recommendationOnly, true);
    assert.deepEqual(result.defaultExecution, ["cloud-executor", "github"]);
  }
  for (const input of [-1, 101, NaN, Infinity, "", "not-a-number", true, {}]) assert.throws(() => routeRecommendation(input), /remaining-pct/u);
});

test("경로 범위는 segment 기준으로 겹치며 traversal·절대경로·Git 내부를 거부한다", () => {
  assert.equal(normalizeScope("src/"), "src");
  assert.equal(scopesOverlap("src/a", "src/a/file.ts"), true); assert.equal(scopesOverlap("src/a", "src/ab"), false);
  for (const value of ["", ".", "..", "../a", "/tmp/a", "C:/temp/source", "src/../a", "src//a", "src\\a", ".git/config", "src/.git/config", "src/\nkey"]) assert.throws(() => normalizeScope(value));
});

test("dry-run은 base를 고정하고 원장·worktree·브랜치를 만들지 않는다", (t) => {
  const f = fixture(t), before = git(f.repo, ["for-each-ref", "--format=%(refname)"]);
  const plan = f.create("dry-work", ["src"], ["--dry-run"]);
  assert.equal(plan.baseSha, f.base); assert.equal(plan.created, false); assert.equal(plan.dryRun, true);
  assert.equal(existsSync(plan.worktree), false); assert.equal(existsSync(f.stateDir), false);
  assert.equal(git(f.repo, ["for-each-ref", "--format=%(refname)"]), before);
});

test("create는 새 브랜치·worktree를 격리하고 공용 원장을 private 권한으로 보존한다", (t) => {
  const f = fixture(t), task = f.create("editor-work");
  assert.equal(task.status, "active"); assert.match(task.branch, /^agent\/editor-work-[a-f0-9]{12}$/u);
  assert.equal(git(task.worktree, ["rev-parse", "HEAD"]), f.base);
  writeFileSync(join(task.worktree, "src/a.txt"), "개별 작업\n");
  assert.equal(readFileSync(join(f.repo, "src/a.txt"), "utf8"), "초기\n");
  const linked = runWorkspace(["status"], { repository: task.worktree });
  assert.equal(linked.tasks.length, 1); assert.equal(linked.tasks[0].local.clean, false);
  assert.equal(lstatSync(f.stateDir).mode & 0o777, 0o700);
  assert.equal(lstatSync(join(f.stateDir, "state.json")).mode & 0o777, 0o600);
  assert.equal(existsSync(join(f.stateDir, "active.lock")), false);
});

test("같은 clone의 linked worktree에서도 조상 scope와 중복 task를 차단한다", (t) => {
  const f = fixture(t), first = f.create("core-work", ["src"]);
  assert.throws(() => f.create("detail-work", ["src/a.txt"]), /scope.*겹/u);
  assert.throws(() => f.create("core-work", ["docs"]), /이미 기록/u);
  assert.throws(() => runWorkspace(["create", "--task", "another-work", "--scope", "src/b.txt", "--base", f.base, "--root", f.worktrees], { repository: first.worktree }), /scope.*겹/u);
  assert.equal(f.run(["status"]).tasks.length, 1);
});

test("대소문자·Unicode 정규화 차이로 scope와 공용 파일 규칙을 우회하지 못한다", (t) => {
  const f = fixture(t); f.create("case-work", ["src/a.txt"]);
  assert.throws(() => f.create("case-other", ["SRC/A.TXT"]), /scope.*겹/u);
  assert.throws(() => f.create("shared-case", ["PACKAGE.JSON"]), /integrator/u);
  assert.throws(() => f.create("shared-folder", [".GITHUB/workflows/test.yml"]), /integrator/u);
  assert.equal(scopesOverlap("src/\u00e9", "SRC/e\u0301/file.ts"), true);
});

test("worker 3개와 integrator 1개만 허용하며 공용 파일은 integrator가 소유한다", (t) => {
  const f = fixture(t);
  for (const scope of ["package.json", ".github/workflows/check.yml", "AGENTS.md"]) assert.throws(() => f.create("shared-work", [scope]), /integrator/u);
  const first = f.create("first-work", ["src/a.txt"]); f.create("second-work", ["src/b.txt"]); f.create("third-work", ["docs"]);
  assert.throws(() => f.create("fourth-work", ["images"]), /worker 3/u);
  f.create("merge-work", ["package.json"], ["--role", "integrator"]);
  assert.throws(() => f.create("another-merge", ["AGENTS.md"], ["--role", "integrator"]), /integrator 1/u);
  f.run(["checkpoint", "--task", first.task, "--publish"]); f.run(["release", "--task", first.task]);
  assert.equal(f.create("replacement-work", ["images"]).role, "worker");
});

test("root는 기존 worktree·Git 내부·symlink로 들어가는 경로를 거부한다", (t) => {
  const f = fixture(t), alias = join(f.home, "inside-link"); symlinkSync(f.repo, alias, "dir");
  for (const root of [f.repo, join(f.repo, ".git"), alias, "relative-root"]) {
    assert.throws(() => f.run(["create", "--task", "unsafe-root", "--scope", "src/a.txt", "--base", f.base, "--root", root]), /root|밖/u);
  }
  assert.equal(f.run(["status"]).tasks.length, 0);
});

test("등록만 남은 prunable worktree는 삭제하지 않고 새 작업 생성에 영향을 주지 않는다", (t) => {
  const f = fixture(t), abandoned = join(f.home, "abandoned");
  git(f.repo, ["worktree", "add", "-b", "abandoned", abandoned, f.base]); rmSync(abandoned, { recursive: true });
  assert.match(git(f.repo, ["worktree", "list", "--porcelain"]), /prunable/u);
  assert.equal(f.create("clean-work").created, true);
  assert.match(git(f.repo, ["worktree", "list", "--porcelain"]), /prunable/u);
});

test("base의 symlink를 통과하는 scope는 거부한다", (t) => {
  const f = fixture(t); symlinkSync(f.home, join(f.repo, "linked-source"), "dir");
  git(f.repo, ["add", "linked-source"]); git(f.repo, ["commit", "-m", "test(workspace): 링크 fixture"]);
  assert.throws(() => f.run(["create", "--task", "linked-work", "--scope", "linked-source/private", "--base", "HEAD", "--root", f.worktrees]), /symlink/u);
});

test("동시에 겹친 claim 요청은 한 개만 성공하고 원장은 유효한 JSON으로 남는다", async (t) => {
  const f = fixture(t), args = (task) => ["create", "--task", task, "--scope", "src", "--base", f.base, "--root", f.worktrees];
  const results = await Promise.all([childRun(f.repo, args("race-one")), childRun(f.repo, args("race-two"))]);
  assert.equal(results.filter((result) => result.code === 0).length, 1);
  assert.match(results.find((result) => result.code !== 0).stderr, /잠금|겹/u);
  assert.equal(f.run(["status"]).tasks.length, 1);
});

test("미커밋 변경은 checkpoint와 release가 보존하며 자동 stage·commit·push하지 않는다", (t) => {
  const f = fixture(t), task = f.create("dirty-work"); writeFileSync(join(task.worktree, "src/a.txt"), "보존할 내용\n");
  for (const args of [["checkpoint", "--task", task.task, "--publish"], ["release", "--task", task.task]]) assert.throws(() => f.run(args), /미커밋/u);
  assert.equal(git(task.worktree, ["rev-parse", "HEAD"]), f.base);
  assert.equal(git(task.worktree, ["diff", "--cached", "--name-only"]), "");
  assert.equal(readFileSync(join(task.worktree, "src/a.txt"), "utf8"), "보존할 내용\n");
  assert.equal(git(f.remote, ["for-each-ref", "--format=%(refname)"]), "");
});

test("기본 checkpoint는 없는 원격을 쓰지 않으며 publish 후 exact SHA만 기록한다", (t) => {
  const f = fixture(t), task = f.create("publish-work"), sha = commit(task);
  assert.throws(() => f.run(["checkpoint", "--task", task.task]), /정확히 일치/u);
  assert.equal(git(f.remote, ["for-each-ref", "--format=%(refname)"]), "");
  const receipt = f.run(["checkpoint", "--task", task.task, "--publish"]);
  assert.equal(receipt.remoteVerified, true); assert.equal(receipt.checkpoint.sha, sha);
  assert.equal(git(f.remote, ["rev-parse", `refs/heads/${task.branch}`]), sha);
  assert.equal(f.run(["checkpoint", "--task", task.task]).checkpoint.sha, sha);
  assert.equal(f.run(["status"]).tasks[0].checkpointIsHistorical, true);
});

test("원격이 앞서거나 달라지면 checkpoint와 release를 거부하고 강제 push하지 않는다", (t) => {
  const f = fixture(t), task = f.create("remote-work"), firstSha = commit(task);
  f.run(["checkpoint", "--task", task.task, "--publish"]);
  const currentSha = commit(task, "src/a.txt", "두 번째\n");
  assert.throws(() => f.run(["checkpoint", "--task", task.task]), /정확히 일치/u);
  assert.throws(() => f.run(["release", "--task", task.task]), /정확히 일치/u);
  assert.equal(git(f.remote, ["rev-parse", `refs/heads/${task.branch}`]), firstSha);
  const other = join(f.home, "other"); git(f.home, ["clone", f.remote, other]);
  git(other, ["config", "user.name", "독립 테스트"]); git(other, ["config", "user.email", "other-test@example.test"]); git(other, ["config", "commit.gpgsign", "false"]);
  git(other, ["checkout", task.branch]); commit({ worktree: other }, "src/a.txt", "다른 기기\n");
  git(other, ["push", "origin", task.branch]);
  const remoteSha = git(other, ["rev-parse", "HEAD"]);
  assert.throws(() => f.run(["checkpoint", "--task", task.task, "--publish"]), /Git 명령/u);
  assert.equal(git(f.remote, ["rev-parse", `refs/heads/${task.branch}`]), remoteSha);
  assert.equal(git(task.worktree, ["rev-parse", "HEAD"]), currentSha);
});

test("scope 밖 변경과 worker의 새 공용 파일은 publish 전에 차단한다", (t) => {
  const f = fixture(t), task = f.create("scoped-work"); commit(task, "src/b.txt");
  assert.throws(() => f.run(["checkpoint", "--task", task.task, "--publish"]), /scope 밖/u);
  assert.equal(git(f.remote, ["for-each-ref", "--format=%(refname)"]), "");
  const shared = f.create("new-module", ["modules/new"]); commit(shared, "modules/new/package.json", "{}\n");
  assert.throws(() => f.run(["checkpoint", "--task", shared.task, "--publish"]), /공용 파일/u);
});

test("scope 안으로 rename해도 scope 밖 출발지 삭제를 놓치지 않는다", (t) => {
  const f = fixture(t), task = f.create("rename-work", ["owned"]);
  mkdirSync(join(task.worktree, "owned")); git(task.worktree, ["mv", "src/a.txt", "owned/a.txt"]);
  git(task.worktree, ["commit", "-m", "test(workspace): rename 범위 fixture"]);
  assert.throws(() => f.run(["checkpoint", "--task", task.task, "--publish"]), /scope 밖/u);
  assert.equal(git(f.remote, ["for-each-ref", "--format=%(refname)"]), "");
});

test("최종 diff가 비어도 과거 scope 이탈 커밋을 원격에 올리지 않는다", (t) => {
  const f = fixture(t), task = f.create("history-work");
  commit(task, "docs/readme.md", "이력에 남는 범위 밖 내용\n");
  commit(task, "docs/readme.md", "문서\n");
  assert.equal(git(task.worktree, ["diff", "--name-only", `${f.base}..HEAD`]), "");
  assert.throws(() => f.run(["checkpoint", "--task", task.task, "--publish"]), /scope 밖/u);
  assert.equal(git(f.remote, ["for-each-ref", "--format=%(refname)"]), "");
});

test("merge commit에만 추가한 scope 밖 변경도 모든 부모 비교로 차단한다", (t) => {
  const f = fixture(t), task = f.create("merge-history", ["src"]);
  commit(task, "src/a.txt", "메인 작업\n");
  git(task.worktree, ["branch", "fixture-side", f.base]); git(task.worktree, ["checkout", "fixture-side"]);
  commit(task, "src/b.txt", "별도 작업\n"); git(task.worktree, ["checkout", task.branch]);
  git(task.worktree, ["merge", "--no-commit", "--no-ff", "fixture-side"]);
  writeFileSync(join(task.worktree, "docs/readme.md"), "merge에서만 바뀐 범위 밖 내용\n");
  git(task.worktree, ["add", "docs/readme.md"]); git(task.worktree, ["commit", "-m", "test(workspace): merge 범위 fixture"]);
  assert.throws(() => f.run(["checkpoint", "--task", task.task, "--publish"]), /scope 밖/u);
  assert.equal(git(f.remote, ["for-each-ref", "--format=%(refname)"]), "");
});

test("release는 원격과 clean 상태를 다시 확인한 뒤 claim만 해제한다", (t) => {
  const f = fixture(t), task = f.create("release-work"); commit(task); f.run(["checkpoint", "--task", task.task, "--publish"]);
  const released = f.run(["release", "--task", task.task]);
  assert.equal(released.status, "released"); assert.equal(released.filesRemoved, false); assert.equal(released.branchRemoved, false);
  assert.equal(existsSync(task.worktree), true); assert.equal(git(f.repo, ["rev-parse", `refs/heads/${task.branch}`]), released.checkpoint.sha);
  assert.equal(f.create("same-scope-work").created, true);
});

test("남은 lock과 손상·symlink 원장은 자동 복구나 덮어쓰기하지 않는다", (t) => {
  const f = fixture(t); mkdirSync(f.stateDir, { mode: 0o700 }); const lock = join(f.stateDir, "active.lock"); mkdirSync(lock, { mode: 0o700 });
  assert.deepEqual(f.run(["status"]).lock, { active: true, owner: null });
  const owner = { pid: 123, host: "fixture-host", startedAt: "2026-12-09T01:00:00.000Z" };
  writeFileSync(join(lock, "owner.json"), JSON.stringify(owner), { mode: 0o600 });
  assert.deepEqual(f.run(["status"]).lock, { active: true, owner });
  assert.throws(() => f.create("locked-work"), /잠금/u); assert.equal(existsSync(lock), true); rmSync(lock, { recursive: true });
  const file = join(f.stateDir, "state.json"); writeFileSync(file, "broken", { mode: 0o600 });
  assert.throws(() => f.run(["status"]), /원장/u); assert.throws(() => f.create("broken-work"), /원장/u); assert.equal(readFileSync(file, "utf8"), "broken");
  rmSync(file); const target = join(f.home, "absent-state"); symlinkSync(target, file);
  assert.throws(() => f.run(["status"]), /안전하지/u); assert.throws(() => f.create("linked-state"), /안전하지/u);
  assert.equal(lstatSync(file).isSymbolicLink(), true); assert.equal(existsSync(target), false);
});

test("유효하지 않은 옵션·remote URL은 원장을 바꾸기 전에 거절한다", (t) => {
  const f = fixture(t);
  for (const args of [["unknown"], ["status", "--publish"], ["create", "--task", "../escape"], ["route", "--remaining-pct", "20", "--remaining-pct", "10"], ["checkpoint", "--task", "safe", "--remote", "https://token@example.test/repo"], ["release", "--task", "safe", "--publish"]]) assert.throws(() => f.run(args));
  assert.equal(existsSync(f.stateDir), false);
});
