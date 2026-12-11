#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";

if (process.env.CI === "1" || process.env.CI === "true" || process.env.HUSKY === "0") {
  console.log("Skipping Git hook setup in CI or when HUSKY=0.");
  process.exit(0);
}

function isGitWorktree() {
  try {
    return execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim() === "true";
  } catch {
    return false;
  }
}

if (!isGitWorktree()) {
  console.log("Skipping Git hook setup: deployment archive has no Git worktree.");
  process.exit(0);
}

// Git runs the tracked hooks directly; do not install a second generated wrapper set.
const configured = spawnSync("git", ["config", "--get", "core.hooksPath"], { encoding: "utf8" });
if (configured.error) throw configured.error;
if (configured.status !== 0 && configured.status !== 1) {
  throw new Error("Unable to read core.hooksPath: " + configured.stderr.trim());
}
const activePath = configured.stdout.trim();
if (activePath === ".husky") process.exit(0);
if (activePath && activePath !== ".husky/_") {
  console.log("Keeping the existing custom Git hooks path.");
  process.exit(0);
}
execFileSync("git", ["config", "--local", "core.hooksPath", ".husky"], { stdio: "inherit" });
