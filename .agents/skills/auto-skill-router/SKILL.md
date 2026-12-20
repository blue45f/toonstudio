---
name: auto-skill-router
description: Automatically searches the full local skill library (~/.agents/skills, 1,700+ skills) plus 24 Gemini cloud-DB user:* skills using the SKR4+ v4.5 Zero-Object-Alloc Top-48 Min-Heap + First-Char Bucketed Trie + O(1) Hash CSR + 31-Bit Sparse Bitset Arena + 10-Domain Raw Code-Snippet AST Fingerprinter + 9-Domain Runtime/TS Stacktrace Decoder + Bilingual Temporal Deferral & Scoped Negation Gate + Pure-JS DIRC .git/index Worktree Sensor + Two-Stage Chained 2-Beolsik IME/Jamo/Choseong Transducer + Parallel-Wave 4-Phase Execution DAG router and loads the top matching 1-3 orthogonal skills before execution. Use at the start of any coding, debugging/stacktrace, raw code review, 2D/3D graphics, WebGPU/WASM/Rust, architecture, UI/UX design, Korean writing/grant, testing, QA, or planning task so no specialized skill is missed.
---
# Auto Skill Router (SKR4+ v4.5 · Top-48 Zero-Alloc Min-Heap + 10-Domain Code AST + Temporal Deferral Gate + Pure-JS DIRC Git Sensor + Parallel-Wave DAG)

Discover, activate, and sequence the highest-signal orthogonal skills across all `1,700+` on-disk skills (`~/.agents/skills`) and `24` Gemini cloud-DB `user:*` skills in `~85 µs` uncached warm routing (`~42 µs` uncached fuzzy, `~48 µs` Korean Jamo/Choseong, `~46 µs` IME, `~1.5 µs` ring-cached hot loop, `<400 µs` warm JSONL/MCP stdio IPC) before planning, debugging, or editing.

## When to Use

- At the start of any non-trivial engineering, debugging, code review, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/wgpu/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, meeting prep, energy task triage, or architecture planning).
- Whenever a user pastes raw code snippets or DSL ASTs across 10 domains (`@compute @workgroup_size` WGSL, `CREATE INDEX CONCURRENTLY` / `CREATE POLICY` PostgreSQL RLS DDL, `pgTable(` Drizzle ORM, `pub unsafe extern "C"` Rust FFI/WASM, `page.getByRole(` Playwright Locators, `useStore(` React/Zustand hooks, `bpy.ops.` Blender Python, `FUN_004012a0` Ghidra decompiles, `VRMLoaderPlugin` Three.js/TSL, `LoroDoc` / `createSyncAccessHandle` CRDT/OPFS), 9-domain runtime stacktraces (`EADDRINUSE`, `GPUValidationError`, `PostgresError: 42P01`, `TimeoutError: locator.click` + `axe-core`, `Hydration failed`, Rust `error[E0502]`, `QuotaExceededError` / `SQLITE_BUSY`, `error TS2322`, V8 `heap out of memory`), temporal deferrals (`"배포랑 테스트는 나중에 하고 일단 드리즐부터"`, `"3D 블렌더 리깅은 보류하고"`, `"skip Playwright E2E tests for now"`, `"defer Blender 3D rigging until later"`), inline paths/packages, `/skill` pins, Hangul Choseong, or 2-stage chained IME+Jamo typos.

## Workflow

1. **Route (or synthesize a Parallel-Wave 4-Phase Execution DAG & Batch Activation Bundle) with workspace directory, active file paths, or `--git` pure-JS worktree diff sensing**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<concise summary, slash pin, code snippet, or error stacktrace>" --top 3 --cwd "<active_project_dir>" --files "<edited_or_open_files_csv>" --git --gemini --capsule --plan
   ```

   - For multi-step feature, migration, or debugging work, run `skill-router plan "<query>" --top 4 --git --gemini` to topologically sequence selected orthogonal skills into 4 canonical phases (`01 설계 · 스키마 · 기획` -> `02 코어 엔진 · 기능 구현` -> `03 UI 정돈 · 타이포 · 윤문` -> `04 테스트 · 보안 · 적대적 검증`) with parallel execution waves (`wave`, `laneId` `W2-A`/`W2-B`, `executionMode`, `dependsOnSteps`), `diagnosticsDetected`, `codeSignaturesDetected`, `negatedTargets`, `pinnedSkills`, `inlineFilesDetected`, `gitFilesDetected`, `collectiveCoveragePct`, and `activationBundle.batchDirective`.
   - Passing `--git` (`gitChanged: true`) parses `.git/index` (`DIRC` v2/v3/v4, including linked git worktrees) directly in pure JS with zero `git` subprocess spawns (`<1 µs` cached, `~3 ms` cold) and feeds dirty source files into the path-contained `O_NOFOLLOW` `2 KiB` file header symbol probe.
   - Omit `--gemini` in local-only CLI agents (Claude Code, Codex, Cursor, OpenCode) that cannot invoke Gemini's `lookup_skills("user:*")` DB; even without `--gemini`, human CLI output prints `[gemini-db]` hints below on-disk matches while `route --json` (without `--plan`) stays strictly backwards-compatible as a JSON array.
   - Inside ToonStudio, `studio.skills.route` is available in `toonstudio-mcp` (49-tool JSON-RPC 2.0 server with `useGitDiff`), in NestJS REST API (`POST /studio-ecosystem/skills/route`), and interactively with 8 presets, AST/diagnostic/deferral/pin/path telemetry chips, wave lane badges, and 1-click batch bundle copy in `StudioMcpCliBridgePanel`, or via `skill-router mcp` (`v4.5.0`).

2. **Activate only high-confidence matches using `activationBundle.batchDirective` or per-skill `activate` directives**:
   - In Gemini, batch multiple `user:*` skills into a single `lookup_skills(["user:<a>", "user:<b>"])` call using `activationBundle.geminiSkills` (skipping any skill already preloaded in `<user_selected_skills>`).
   - If `activate` specifies `view_file("<path>")` (or in local CLI agents), read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Maintain, Verify & Stream**:
   - Rebuild the `SKR4` binary CSR index incrementally (64-bit nanosecond `mtimeNs+size` delta cache; pass `--full` for a clean cold rescan):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - Run the 180-case deterministic adversarial & chaos verification suite (`Adversarial-180`, 25 categories) or honest uncached/cached microsecond latency benchmark:
     ```bash
     /Users/hjunkim/.local/bin/skill-router eval
     /Users/hjunkim/.local/bin/skill-router bench
     /Users/hjunkim/.local/bin/skill-router explain "<query>" --top 5 --cwd "<dir>" --files "<csv>"
     ```
   - For persistent sub-millisecond IPC, run `skill-router mcp` (standard MCP JSON-RPC 2.0 stdio server), `skill-router stream` (JSONL stdio IPC, zero network syscalls), or `skill-router daemon start|status|query|stop`.

## Gotchas

- Load at most `1–3` orthogonal skills per turn (or execute same-wave `"parallel"` lanes concurrently across the 4-phase `executionPlan`) so context stays focused and high-signal.
- Always pass `--cwd` and `--files` (or `--git` when inspecting uncommitted workspace changes) so monorepo subdirectory detection, `.git/HEAD` branch context, path-contained `2 KiB` import/symbol headers, stack bitmasks, and strict cross-brand isolation boost stack-compatible skills while preventing cross-project leakage.
