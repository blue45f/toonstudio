#!/usr/bin/env node
/** 같은 clone의 격리 작업과 원격 보존 확인. 다른 기기의 파일 접근을 막는 ACL은 아니다. */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SHA = /^[a-f0-9]{40}$/u;
const TASK = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const REMOTE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/u;
const SHARED = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "AGENTS.md", ".github", ".husky", ".agents", ".codex", ".cursor", ".opencode", ".gitignore", "eslint.config.mjs", "tsconfig.json"];
const GIT_LOCAL_ENV = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_PREFIX"];

class WorkspaceError extends Error {}
const fail = (message) => { throw new WorkspaceError(message); };
const inside = (parent, child) => { const value = relative(parent, child); return value === "" || (!isAbsolute(value) && value !== ".." && !value.startsWith(`..${sep}`)); };
const validTask = (value) => typeof value === "string" && value.length <= 60 && TASK.test(value);
const validDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value);
const hasControlCharacter = (value) => [...value].some((character) => character.codePointAt(0) < 32 || character.codePointAt(0) === 127);
const pathKey = (path) => path.normalize("NFC").toLowerCase();
const withinScope = (path, scope) => pathKey(path) === pathKey(scope) || pathKey(path).startsWith(`${pathKey(scope)}/`);
const sharedPath = (path) => SHARED.some((shared) => withinScope(path, shared))
  || /(?:^|\/)(?:AGENTS\.md|package\.json|pnpm-lock\.yaml|AppRouter\.tsx|site-navigation\.ts)$/iu.test(path)
  || /^config\/.*-ratchet\.json$/iu.test(path);
function existsEntry(path) { try { lstatSync(path); return true; } catch (error) { if (error.code === "ENOENT") return false; throw error; } }

function git(cwd, args, { timeout = 45_000, accepted = [0], input } = {}) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "Never", GIT_OPTIONAL_LOCKS: "0" };
  for (const key of GIT_LOCAL_ENV) delete env[key];
  const result = spawnSync("git", args, { cwd, env, input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024, timeout, killSignal: "SIGKILL" });
  if (result.error || !accepted.includes(result.status)) {
    fail(result.error?.code === "ETIMEDOUT"
      ? "Git 명령의 제한 시간이 지났습니다. status와 원격 브랜치를 확인한 뒤 재시도하세요. 진행된 작업은 자동 삭제하지 않습니다."
      : "Git 명령을 완료하지 못했습니다. 저장소·인증·네트워크·기존 hook 결과를 확인하세요. 비밀값 보호를 위해 원문 출력은 생략했습니다.");
  }
  return { output: result.stdout, status: result.status };
}

export function normalizeScope(value) {
  if (typeof value !== "string" || value.length > 500 || value.includes("\\") || hasControlCharacter(value) || /^[a-z]:/iu.test(value) || isAbsolute(value)) fail("scope는 저장소 안의 상대 경로여야 합니다.");
  const scope = value.replace(/\/+$/u, ""), parts = scope.split("/");
  if (!scope || parts.some((part) => !part || part === "." || part === ".." || part.toLowerCase() === ".git")) fail("scope의 빈 경로·상위 경로·.git 접근은 허용하지 않습니다.");
  return scope;
}

export const scopesOverlap = (left, right) => withinScope(left, right) || withinScope(right, left);

export function routeRecommendation(input = "unknown") {
  const unknown = input === "unknown" || input === undefined || input === null;
  if (!unknown && (!["string", "number"].includes(typeof input) || String(input).trim() === "" || !Number.isFinite(Number(input)) || Number(input) < 0 || Number(input) > 100)) fail("--remaining-pct는 0~100 사이의 남은 비율 또는 unknown이어야 합니다.");
  const remaining = unknown ? null : Number(input);
  const mode = unknown ? "conserve" : remaining === 0 ? "exhausted" : remaining <= 5 ? "reserve" : remaining <= 20 ? "preserve" : "normal";
  return {
    recommendationOnly: true, remainingPct: remaining, mode,
    defaultExecution: ["cloud-executor", "github"], macOnly: "local-cli",
    desktopCommander: ({ normal: "batch-when-needed", preserve: "mac-only-batched", reserve: "recovery-only", exhausted: "do-not-retry", conserve: "confirm-usage-before-nonessential-calls" })[mode],
    note: "입력한 잔량에 따른 추천입니다. 실제 연결·자동 전환·상주 워커를 만들지 않으며 계정·구독을 변경하지 않습니다.",
  };
}

function parse(argv) {
  const command = argv[0] ?? "status";
  const allowed = {
    status: [], create: ["task", "scope", "base", "root", "role", "dry-run"],
    checkpoint: ["task", "remote", "publish"], release: ["task", "remote"], route: ["remaining-pct"],
  }[command];
  if (!allowed) fail("명령은 status/create/checkpoint/release/route 중 하나여야 합니다.");
  const options = { command, scope: [] };
  for (let index = 1; index < argv.length; index += 1) {
    const key = argv[index]?.slice(2);
    if (!argv[index]?.startsWith("--") || !allowed.includes(key) || (key !== "scope" && Object.hasOwn(options, key))) fail("알 수 없거나 중복된 옵션입니다. 명령별 옵션을 확인하세요.");
    if (["publish", "dry-run"].includes(key)) { options[key] = true; continue; }
    const value = argv[++index];
    if (!value || value.startsWith("--")) fail("옵션에 값이 필요합니다.");
    if (key === "scope") options.scope.push(normalizeScope(value));
    else options[key] = value;
  }
  if (["create", "checkpoint", "release"].includes(command) && !validTask(options.task)) fail("--task에는 60자 이하의 소문자·숫자·하이픈 이름을 지정하세요.");
  if (command === "create" && (!options.base || !options.root || !options.scope.length)) fail("create에는 --task, --scope, --base, --root가 필요합니다.");
  if (command === "create" && options.role && !["worker", "integrator"].includes(options.role)) fail("--role은 worker 또는 integrator여야 합니다.");
  if (options.remote && !REMOTE.test(options.remote)) fail("--remote에는 URL이나 토큰 대신 설정된 remote 이름을 지정하세요.");
  return options;
}

function context(repository) {
  const root = realpathSync(git(repository, ["rev-parse", "--show-toplevel"]).output.trim());
  const common = realpathSync(resolve(root, git(root, ["rev-parse", "--git-common-dir"]).output.trim()));
  return { root, common, directory: join(common, "agent-workspaces"), stateFile: join(common, "agent-workspaces", "state.json") };
}

function inspectPrivate(path, directory = false) {
  const info = lstatSync(path);
  if (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile()) || (process.platform !== "win32" && (info.mode & 0o077) !== 0)) fail("작업 원장의 경로 또는 권한이 안전하지 않습니다. 디렉터리 0700·파일 0600과 symlink 여부를 확인하세요.");
  return info;
}

function validateRecord(record) {
  if (!record || !validTask(record.task) || !["worker", "integrator"].includes(record.role)
    || !SHA.test(record.baseSha) || !isAbsolute(record.worktree ?? "")
    || record.branch !== `agent/${record.task}-${record.id}` || !/^[a-f0-9]{12}$/u.test(record.id ?? "")
    || !["initializing", "active", "needs-attention", "released"].includes(record.status)
    || !validDate(record.createdAt) || !Array.isArray(record.scopes) || !record.scopes.length) fail("작업 원장 형식이 손상되었습니다. 원장을 보존하고 status 복구를 확인하세요.");
  const result = { task: record.task, id: record.id, role: record.role, branch: record.branch, baseSha: record.baseSha,
    worktree: record.worktree, scopes: record.scopes.map(normalizeScope), status: record.status, createdAt: record.createdAt };
  if (record.checkpoint) {
    const cp = record.checkpoint;
    if (!SHA.test(cp.sha) || !REMOTE.test(cp.remote) || cp.ref !== `refs/heads/${record.branch}` || !validDate(cp.verifiedAt)) fail("체크포인트 형식이 손상되었습니다. 원격 SHA를 다시 확인하세요.");
    result.checkpoint = { sha: cp.sha, remote: cp.remote, ref: cp.ref, verifiedAt: cp.verifiedAt };
  }
  return result;
}

function readState(ctx) {
  if (!existsEntry(ctx.directory)) return { version: 1, tasks: [] };
  inspectPrivate(ctx.directory, true);
  if (!existsEntry(ctx.stateFile)) return { version: 1, tasks: [] };
  if (inspectPrivate(ctx.stateFile).size > 1024 * 1024) fail("작업 원장이 너무 큽니다. 기존 기록을 검토하세요.");
  let state;
  try { state = JSON.parse(readFileSync(ctx.stateFile, "utf8")); } catch { fail("작업 원장을 읽을 수 없습니다. 손상된 파일을 자동 덮어쓰지 않습니다."); }
  if (state?.version !== 1 || !Array.isArray(state.tasks)) fail("지원하지 않는 작업 원장입니다. 현재 파일을 보존하세요.");
  const tasks = state.tasks.map(validateRecord);
  if (new Set(tasks.map((task) => task.task)).size !== tasks.length) fail("작업 원장에 중복 task가 있습니다. 소유권을 먼저 확인하세요.");
  return { version: 1, tasks };
}

function writeState(ctx, state) {
  const temporary = join(ctx.directory, `state-${randomBytes(8).toString("hex")}.tmp`);
  const fd = openSync(temporary, "wx", 0o600);
  try { writeFileSync(fd, `${JSON.stringify(state, null, 2)}\n`); fsyncSync(fd); } finally { closeSync(fd); }
  try { renameSync(temporary, ctx.stateFile); } catch { unlinkSync(temporary); fail("작업 원장을 저장하지 못했습니다. 기존 작업과 브랜치를 확인하세요."); }
}

function lockStatus(ctx) {
  const lock = join(ctx.directory, "active.lock");
  if (!existsEntry(lock)) return { active: false };
  try {
    inspectPrivate(lock, true);
    const file = join(lock, "owner.json");
    if (inspectPrivate(file).size > 4096) return { active: true, owner: null };
    const owner = JSON.parse(readFileSync(file, "utf8"));
    if (!Number.isSafeInteger(owner.pid) || owner.pid <= 0 || typeof owner.host !== "string"
      || !/^[a-zA-Z0-9._-]{1,253}$/u.test(owner.host) || !validDate(owner.startedAt)) return { active: true, owner: null };
    return { active: true, owner: { pid: owner.pid, host: owner.host, startedAt: owner.startedAt } };
  } catch { return { active: true, owner: null }; }
}

function withLock(ctx, action) {
  try { mkdirSync(ctx.directory, { mode: 0o700 }); } catch (error) { if (error.code !== "EEXIST") throw error; }
  inspectPrivate(ctx.directory, true);
  const lock = join(ctx.directory, "active.lock");
  try { mkdirSync(lock, { mode: 0o700 }); } catch (error) {
    if (error.code === "EEXIST") fail("다른 작업 관리 명령이 실행 중이거나 잠금이 남아 있습니다. 실행 상태를 확인한 뒤 다시 시도하세요. 잠금은 자동 삭제하지 않습니다.");
    throw error;
  }
  const owned = lstatSync(lock), ownerPath = join(lock, "owner.json");
  let ownerFile;
  try {
    writeFileSync(ownerPath, `${JSON.stringify({ pid: process.pid, host: hostname(), startedAt: new Date().toISOString() })}\n`, { flag: "wx", mode: 0o600 });
    ownerFile = lstatSync(ownerPath);
    return action();
  } finally {
    if (existsSync(lock)) {
      const current = lstatSync(lock);
      if (!current.isSymbolicLink() && current.dev === owned.dev && current.ino === owned.ino && ownerFile && existsEntry(ownerPath)) {
        const currentOwner = lstatSync(ownerPath);
        if (!currentOwner.isSymbolicLink() && currentOwner.dev === ownerFile.dev && currentOwner.ino === ownerFile.ino) {
          unlinkSync(ownerPath); rmdirSync(lock);
        }
      }
    }
  }
}

function createPlan(ctx, options, state) {
  if (options.base.startsWith("-") || hasControlCharacter(options.base)) fail("--base에는 올바른 commit/ref를 지정하세요.");
  const baseSha = git(ctx.root, ["rev-parse", "--verify", `${options.base}^{commit}`]).output.trim();
  if (!SHA.test(baseSha)) fail("base를 40자리 커밋 SHA로 고정하지 못했습니다.");
  if (!isAbsolute(options.root) || !existsSync(options.root) || !lstatSync(realpathSync(options.root)).isDirectory()) fail("--root에는 미리 생성한 저장소 밖의 절대 디렉터리를 지정하세요.");
  const root = realpathSync(options.root);
  const worktrees = git(ctx.root, ["worktree", "list", "--porcelain", "-z"]).output.split("\0").filter((part) => part.startsWith("worktree ")).map((part) => part.slice(9));
  if ([ctx.common, ...worktrees].some((path) => inside(existsSync(path) ? realpathSync(path) : resolve(path), root))) fail("작업 root는 모든 기존 worktree와 Git 공용 디렉터리 밖에 있어야 합니다.");
  const scopes = [...new Set(options.scope)].sort(), role = options.role ?? "worker";
  const entries = git(ctx.root, ["ls-tree", "-r", "-z", baseSha]).output.split("\0").filter(Boolean).map((entry) => {
    const tab = entry.indexOf("\t"); return { mode: entry.slice(0, 6), path: entry.slice(tab + 1) };
  });
  const shared = [...SHARED, ...entries.filter(({ path }) => sharedPath(path)).map(({ path }) => path)];
  if (role !== "integrator" && scopes.some((scope) => shared.some((path) => scopesOverlap(scope, path)))) fail("공용 파일 범위는 --role integrator 한 명만 소유할 수 있습니다. worker scope를 더 좁히세요.");
  if (scopes.some((scope) => entries.some(({ mode, path }) => mode === "120000" && withinScope(scope, path)))) fail("symlink를 통과하는 scope는 허용하지 않습니다.");
  if (state.tasks.some((task) => task.task === options.task)) fail("이미 기록된 task입니다. status를 확인하거나 새 작업 이름을 사용하세요.");
  const active = state.tasks.filter((task) => task.status !== "released");
  if (active.filter((task) => task.role === role).length >= (role === "worker" ? 3 : 1)) fail("동시 작업 한도는 worker 3개와 integrator 1개입니다. 기존 작업의 원격 보존 후 release하세요.");
  if (active.some((task) => task.scopes.some((other) => scopes.some((scope) => scopesOverlap(scope, other))))) fail("다른 작업과 scope가 겹칩니다. 상위·하위 경로를 포함해 소유 범위를 분리하세요.");
  const id = randomBytes(6).toString("hex"), branch = `agent/${options.task}-${id}`, worktree = join(root, `${options.task}-${id}`);
  if (existsSync(worktree)) fail("작업 경로가 이미 있습니다. 기존 파일을 보존하고 다시 계획하세요.");
  return { task: options.task, id, role, branch, baseSha, worktree, scopes, status: "initializing", createdAt: new Date().toISOString() };
}

function inspectTask(ctx, task) {
  if (!existsSync(task.worktree) || realpathSync(task.worktree) !== task.worktree) fail("등록한 worktree가 없거나 경로가 바뀌었습니다. git worktree list로 확인하세요.");
  if (context(task.worktree).common !== ctx.common) fail("등록한 작업이 다른 clone을 가리킵니다. 소유권을 확인하세요.");
  const branch = git(task.worktree, ["symbolic-ref", "--quiet", "--short", "HEAD"]).output.trim();
  if (branch !== task.branch) fail("작업 브랜치가 등록과 다릅니다. 기존 변경을 보존하고 브랜치를 확인하세요.");
  const sha = git(task.worktree, ["rev-parse", "HEAD"]).output.trim();
  if (!SHA.test(sha)) fail("작업 커밋을 확인할 수 없습니다.");
  const clean = git(task.worktree, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=none"]).output === "";
  return { sha, clean };
}

function checkTask(ctx, task) {
  const current = inspectTask(ctx, task);
  if (!current.clean) fail("작업 트리에 미커밋 변경이 있습니다. 필요한 파일만 검토·검증·커밋한 뒤 재시도하세요. 자동 add/commit은 하지 않습니다.");
  if (git(task.worktree, ["merge-base", "--is-ancestor", task.baseSha, current.sha], { accepted: [0, 1] }).status !== 0) fail("작업의 base 이력이 바뀌었습니다. 기존 브랜치를 보존하고 통합자가 확인하세요.");
  // 최종 diff에서 사라진 변경·rename 출발지·merge의 모든 부모를 포함한다.
  const commits = git(task.worktree, ["rev-list", `${task.baseSha}..${current.sha}`]).output;
  const changed = git(task.worktree, ["diff-tree", "--stdin", "--no-commit-id", "-r", "--name-only", "-z", "--no-renames", "-m"], { input: commits }).output.split("\0").filter(Boolean);
  if (changed.some((path) => !task.scopes.some((scope) => withinScope(path, scope)))) fail("등록한 scope 밖의 커밋 변경이 있습니다. publish 전에 작업 소유권을 조정하세요.");
  if (task.role !== "integrator" && changed.some(sharedPath)) fail("worker 커밋에 새 공용 파일이 있습니다. integrator에게 통합을 맡기세요.");
  return current;
}

function remoteSha(task, remote) {
  if (!git(task.worktree, ["remote"]).output.split(/\r?\n/u).includes(remote)) fail("설정된 remote 이름을 찾지 못했습니다. git remote로 확인하세요.");
  const ref = `refs/heads/${task.branch}`;
  const result = git(task.worktree, ["ls-remote", "--exit-code", "--heads", remote, ref], { accepted: [0, 2] });
  const rows = result.output.trim().split(/\r?\n/u).filter(Boolean).map((row) => row.split(/\s+/u));
  return rows.length === 1 && rows[0][1] === ref && SHA.test(rows[0][0]) ? rows[0][0] : null;
}

function checkpoint(ctx, options, state) {
  const task = state.tasks.find((item) => item.task === options.task);
  if (!task || task.status === "released") fail("활성 task가 없습니다. status로 작업 목록을 확인하세요.");
  const remote = options.remote ?? "origin", current = checkTask(ctx, task);
  if (options.publish) {
    if (!git(task.worktree, ["remote"]).output.split(/\r?\n/u).includes(remote)) fail("설정된 remote 이름을 찾지 못했습니다. git remote로 확인하세요.");
    git(task.worktree, ["push", remote, `${current.sha}:refs/heads/${task.branch}`], { timeout: 900_000 });
  }
  if (remoteSha(task, remote) !== current.sha) fail("원격 브랜치가 현재 커밋과 정확히 일치하지 않습니다. 원격 상태를 검토하거나 checkpoint --task <이름> --publish로 정상 push하세요.");
  const after = checkTask(ctx, task);
  if (after.sha !== current.sha) fail("원격 확인 중 작업 커밋이 바뀌었습니다. 현재 SHA로 checkpoint를 다시 실행하세요.");
  task.checkpoint = { sha: current.sha, remote, ref: `refs/heads/${task.branch}`, verifiedAt: new Date().toISOString() };
  task.status = options.command === "release" ? "released" : "active";
  writeState(ctx, state);
  return { ...task, remoteVerified: true, filesRemoved: false, branchRemoved: false,
    resume: { branch: task.branch, commit: current.sha, base: task.baseSha },
    note: "검증 실행·CI·병합·운영 배포 여부는 이 체크포인트가 보증하지 않습니다." };
}

export function runWorkspace(argv = [], { repository = ROOT } = {}) {
  const options = parse(argv);
  if (options.command === "route") return routeRecommendation(options["remaining-pct"]);
  const ctx = context(repository);
  if (options.command === "status") {
    return { coordination: "same-clone-only", distributedLock: false, lock: lockStatus(ctx), tasks: readState(ctx).tasks.map((task) => {
      try { return { ...task, local: inspectTask(ctx, task), checkpointIsHistorical: Boolean(task.checkpoint) }; }
      catch { return { ...task, local: { unavailable: true }, checkpointIsHistorical: Boolean(task.checkpoint) }; }
    }) };
  }
  if (options.command === "create" && options["dry-run"]) return { ...createPlan(ctx, options, readState(ctx)), dryRun: true, created: false };
  return withLock(ctx, () => {
    const state = readState(ctx);
    if (options.command !== "create") return checkpoint(ctx, options, state);
    const task = createPlan(ctx, options, state);
    state.tasks.push(task); writeState(ctx, state);
    try {
      git(ctx.root, ["worktree", "add", "-b", task.branch, task.worktree, task.baseSha], { timeout: 120_000 });
      task.status = "active"; writeState(ctx, state);
    } catch (error) {
      task.status = "needs-attention"; writeState(ctx, state);
      throw error;
    }
    return { ...task, created: true, note: "node_modules를 다른 worktree와 연결하지 말고 이 작업본에서 의존성을 준비하세요." };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(runWorkspace(process.argv.slice(2)), null, 2)); }
  catch (error) {
    console.error(error instanceof WorkspaceError ? error.message : "작업 관리 파일을 읽거나 저장하지 못했습니다. status와 디렉터리 권한을 확인하세요. 오류 원문은 출력하지 않습니다.");
    process.exitCode = 1;
  }
}
