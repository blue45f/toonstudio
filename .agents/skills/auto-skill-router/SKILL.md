---
name: auto-skill-router
description: Automatically searches the full local skill library (~/.agents/skills, 1,700+ skills) plus 24 Gemini cloud-DB user:* skills using the SKR4+ v4.6 Pre-Hashed Concept Lattice + Zero-Object-Alloc Top-48 Min-Heap + Unified Git Diff (+/-) Polarity Analyzer + 14-Domain Code/Manifest/App-Router AST Fingerprinter + Bilingual Defect-Prevention Polarity Guard + O(1) Bitwise Phase-Lock Intent Steering + 9-Domain Runtime/TS Stacktrace Decoder + Bilingual Temporal Deferral Gate + Pure-JS DIRC .git/index Worktree Sensor + Two-Stage Chained 2-Beolsik IME/Jamo/Choseong Transducer + Parallel-Wave 4-Phase Execution DAG router and loads the top matching 1-3 orthogonal skills before execution. Use at the start of any coding, debugging/stacktrace, raw code or git diff review, 2D/3D graphics, WebGPU/WASM/Rust, architecture, UI/UX design, Korean writing/grant, testing, QA, or planning task so no specialized skill is missed.
---
# Auto Skill Router (SKR4+ v4.6 · Pre-Hashed Concept Lattice + Unified Diff Polarity + 14-Domain AST + Defect-Prevention Guard + Pure-JS DIRC Git Sensor + Parallel-Wave DAG)

Discover, activate, and sequence the highest-signal orthogonal skills across all `1,700+` on-disk skills (`~/.agents/skills`) and `24` Gemini cloud-DB `user:*` skills in `~78–115 µs` uncached warm routing (`~78 µs` uncached fuzzy, `~85 µs` unified diff & defect-guard, `~89 µs` IME, `~1.7–3.8 µs` ring-cached hot loop, `<400 µs` warm JSONL/MCP stdio IPC) before planning, debugging, or editing.

## When to Use

- At the start of any non-trivial engineering, debugging, code/diff review, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/wgpu/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, meeting prep, energy task triage, or architecture planning).
- Whenever a user pastes:
  - **Unified Git Diffs / PR Patches** (`diff --git a/... b/...`, `--- a/...`, `+++ b/...`, `@@ -... +... @@`): automatically separates `+` added lines from `-` deleted lines, extracts canonical `b/<path>` into `diffFilesDetected`, and converts deleted legacy imports (`-import { PrismaClient }`, `-import { motion } from 'framer-motion'`, `-import * as Y from 'yjs'`) into implicit `negatedTargets` without false-positive pollution.
  - **14-Domain Raw Code, Manifest & App-Router ASTs**: WGSL (`@compute @workgroup_size`), PostgreSQL RLS DDL (`CREATE INDEX CONCURRENTLY`, `CREATE POLICY`), Drizzle (`pgTable(`), Rust FFI (`pub unsafe extern "C"`), Playwright Locators (`page.getByRole(`), React/Zustand (`useStore(`), Blender (`bpy.ops.`), Ghidra (`FUN_004012a0`), Three.js/VRM (`VRMLoaderPlugin`), Loro/OPFS (`LoroDoc`, `createSyncAccessHandle`), `Cargo.toml` (`[dependencies]` + `crate-type = ["cdylib"]`), `wrangler.toml` (`[[d1_databases]]`, `[[r2_buckets]]`), Next.js App Router (`'use server'`, `NextResponse.json`, `revalidatePath`), and Unified Git Diffs.
  - **Defect-Prevention Quality Goals (`<증상> 없이` / `without <symptom>`)**: preserves positive domain tokens on `"메모리 누수 없이"`, `"레지스터 스필 없이"`, `"레이아웃 시프트 없이"`, `"동시성 경합 없이"`, `"without memory leaks"`, `"without register spills"`, and `"without hydration mismatch"` instead of inverting them into negative skill penalties.
  - **Phase-Lock Read-Only Audit / Spec-Only Constraints**: `"코드는 수정하지 말고 레드팀 적대적 검증만"`, `"직접 코드 구현은 하지 말고 C4 아키텍처 스펙만 설계"`.
  - **9-Domain Runtime Stacktraces, Temporal Deferrals (`"나중에 하고"`, `"skip X for now"`), `/skill` Pins, Hangul Choseong, and 2-Stage Chained IME+Jamo Typos**.

## Workflow

1. **Route (or synthesize a Parallel-Wave 4-Phase Execution DAG & Batch Activation Bundle) with workspace directory, active file paths, or `--git` pure-JS worktree diff sensing**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<concise summary, slash pin, code/manifest snippet, git diff, or stacktrace>" --top 3 --cwd "<active_project_dir>" --files "<edited_or_open_files_csv>" --git --gemini --capsule --plan
   ```

   - For multi-step feature, migration, or debugging work, run `skill-router plan "<query>" --top 4 --git --gemini` to topologically sequence selected orthogonal skills into 4 canonical phases (`01 설계 · 스키마 · 기획` -> `02 코어 엔진 · 기능 구현` -> `03 UI 정돈 · 타이포 · 윤문` -> `04 테스트 · 보안 · 적대적 검증`) with parallel execution waves (`wave`, `laneId` `W2-A`/`W2-B`, `executionMode`, `dependsOnSteps`, `gateCheckKo`), `diagnosticsDetected`, `codeSignaturesDetected`, `negatedTargets`, `pinnedSkills`, `inlineFilesDetected`, `diffFilesDetected`, `gitFilesDetected`, `collectiveCoveragePct`, and `activationBundle` (`parallelSpeedup`, `criticalPathSteps`, `batchDirective`).
   - Passing `--git` (`gitChanged: true`) parses `.git/index` (`DIRC` v2/v3/v4, including linked git worktrees) directly in pure JS with zero `git` subprocess spawns (`<1 µs` cached, `~3 ms` cold) and feeds dirty source files into the path-contained `O_NOFOLLOW` `2 KiB` file header symbol probe.
   - Omit `--gemini` in local-only CLI agents (Claude Code, Codex, Cursor, OpenCode) that cannot invoke Gemini's `lookup_skills("user:*")` DB; even without `--gemini`, human CLI output prints `[gemini-db]` hints below on-disk matches while `route --json` (without `--plan`) stays strictly backwards-compatible as a JSON array.
   - Inside ToonStudio, `studio.skills.route` is available in `toonstudio-mcp` (49-tool JSON-RPC 2.0 server with `useGitDiff`), in NestJS REST API (`POST /studio-ecosystem/skills/route`), and interactively with 9 presets, Diff/AST/diagnostic/deferral/pin/path telemetry chips, wave lane & gate badges, and 1-click batch bundle copy in `StudioMcpCliBridgePanel`, or via `skill-router mcp` (`v4.6.0`).

2. **Activate only high-confidence matches using `activationBundle.batchDirective` or per-skill `activate` directives**:
   - In Gemini, batch multiple `user:*` skills into a single `lookup_skills(["user:<a>", "user:<b>"])` call using `activationBundle.geminiSkills` (skipping any skill already preloaded in `<user_selected_skills>`).
   - If `activate` specifies `view_file("<path>")` (or in local CLI agents), read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Maintain, Verify & Stream**:
   - Rebuild the `SKR4` binary CSR index incrementally (64-bit nanosecond `mtimeNs+size` delta cache; pass `--full` for a clean cold rescan):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - Run the 200-case deterministic adversarial & chaos verification suite (`Adversarial-200`, 28 categories) or honest uncached/cached microsecond latency benchmark:
     ```bash
     /Users/hjunkim/.local/bin/skill-router eval
     /Users/hjunkim/.local/bin/skill-router bench
     /Users/hjunkim/.local/bin/skill-router explain "<query>" --top 5 --cwd "<dir>" --files "<csv>"
     ```
   - For persistent sub-millisecond IPC, run `skill-router mcp` (standard MCP JSON-RPC 2.0 stdio server), `skill-router stream` (JSONL stdio IPC, zero network syscalls), or `skill-router daemon start|status|query|stop`.

## Gotchas

- Load at most `1–3` orthogonal skills per turn (or execute same-wave `"parallel"` lanes concurrently across the 4-phase `executionPlan`) so context stays focused and high-signal.
- Always pass `--cwd` and `--files` (or `--git` when inspecting uncommitted workspace changes) so monorepo subdirectory detection, `.git/HEAD` branch context, path-contained `2 KiB` import/symbol headers, stack bitmasks, and strict cross-brand isolation boost stack-compatible skills while preventing cross-project leakage.
