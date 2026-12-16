import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const DEFAULT_REPO_ROOT = typeof __dirname === "string"
  ? resolve(__dirname, "../..")
  : process.cwd();

function readBuiltGitSha(repoRoot: string): string | null {
  const indexPath = resolve(repoRoot, "dist/index.html");
  const metaPath = resolve(repoRoot, "dist/.vite/build-meta.json");
  if (!existsSync(indexPath) || !existsSync(metaPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(metaPath, "utf8")) as { gitSha?: unknown };
    return typeof parsed.gitSha === "string" && parsed.gitSha.length > 0 ? parsed.gitSha : null;
  } catch {
    return null;
  }
}

function readHeadSha(repoRoot: string): string | null {
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return sha.length > 0 ? sha : null;
  } catch {
    return null;
  }
}

function hasCleanWebSourceTree(repoRoot: string): boolean {
  try {
    const status = execFileSync(
      "git",
      ["status", "--porcelain=v1", "--untracked-files=normal", "--", "apps/web/src", "packages"],
      { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    return status.trim().length === 0;
  } catch {
    return false;
  }
}

/**
 * dist/index.html 존재 여부만으로는 오래된 빌드를 오사용할 수 있으므로,
 * 명시적 TOONSTUDIO_E2E_PREVIEW=1 이거나 현재 HEAD 와 웹 소스 트리가
 * dist/.vite/build-meta.json 과 일치할 때만 vite preview 를 활성화한다.
 */
export function shouldUsePreviewBundle(repoRoot: string = DEFAULT_REPO_ROOT): boolean {
  const override = process.env.TOONSTUDIO_E2E_PREVIEW;
  if (override === "1") return true;
  if (override === "0") return false;
  const builtSha = readBuiltGitSha(repoRoot);
  if (!builtSha) return false;
  const headSha = readHeadSha(repoRoot);
  if (!headSha || builtSha !== headSha) return false;
  return hasCleanWebSourceTree(repoRoot);
}
