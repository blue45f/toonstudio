---
name: auto-skill-router
description: Automatically searches the local skill library (~/.agents/skills, 1,700+ skills) plus 24 Gemini cloud-DB user:* skills using the SKR4+ v4.8 Zero-GC Scratch Arena + Ring-Cached Session-Continuity Delta + Loaded-Skill MMR Conditioning + Bilingual Contrastive Retention Gate + 12-Domain CLI & Tech-Docs Decoder + 19-Domain Code/Infra/Diagram/Contract ASTs + Markdown Code-Fence Decoder + Unified Git Diff (+/-) Polarity + Defect-Prevention Guard + Bitwise Phase-Lock Steering + 9-Domain Stacktrace Decoder + Pure-JS DIRC .git/index Sensor + Chained 2-Beolsik IME/Jamo/Choseong Transducer + File-Isolated Subagent WorkPacket 4-Phase Execution DAG router and loads the top 1-3 incremental orthogonal skills. Use at the start of any coding, multi-turn follow-up, CLI command, debugging, code/diff review, 2D/3D/WebGPU/WASM/Rust, architecture, UI/UX, Korean writing/grant, or QA task.
---
# Auto Skill Router (SKR4+ v4.8 · Zero-GC Scratch Arena + Contrastive Retention + 12-Domain CLI/Docs Decoder + 19-Domain AST + File-Isolated Subagent WorkPackets)

Discover, deduplicate, activate, and sequence the highest-signal incremental orthogonal skills across all `1,700+` on-disk skills (`~/.agents/skills`) and `24` Gemini cloud-DB `user:*` skills with zero per-query `TypedArray` heap allocations (`~1.6 µs` ring-cached hot loop, sub-100 µs uncached warm routing) before planning, debugging, or editing.

## When to Use

- At the start of any non-trivial engineering, multi-turn follow-up, CLI execution, debugging, code/diff review, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/wgpu/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js/NestJS/Remotion, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, meeting prep, energy task triage, or architecture planning).
- Across **Multi-Turn Sessions, Scoped Edits & Subagent Worktrees**:
  - **Submodular Loaded-Skill Deduplication (`--loaded <s1,s2>` / `alreadyLoadedSkills`)**: pass skills already active in `<user_selected_skills>` or earlier turns so Top-K slots never re-recommend loaded skills and instead condition MMR facet utility on uncovered incremental domains (`dedupedLoadedSkills`, unless explicitly re-pinned via `/skill`).
  - **Ring-Cached Anaphoric Follow-Up Continuity (`--prior "<prev>"` / `priorQuery`)**: resolves elliptical follow-ups (`"방금 짠 거 렌더링 병목 최적화"`, `"거기에 RLS 보안 정책 추가"`, `"이어서 리허설 점검"`, `"now optimize bone retargeting on it"`) via a 16-slot prior-turn parse ring cache while automatically dropping negated Turn-1 technologies on pivots (`"방금 거 Prisma 대신 Drizzle로"`) and still abstaining cleanly on off-topic chatter.
  - **Bilingual Contrastive Retention & Pass-Through Scope Gates**: excludes untouched domains cleanly on `"X는 그대로 두고 / 놔두고 / 손대지 말고 / 패스하고 / 스킵하고"`, `"X는 유지하고 ... Y만"`, `"keep/leave X untouched/as-is/alone"`, and `"pass on X"`, while preserving positive quality constraints (`"사실과 수치는 그대로 두고 윤문"`, `"메모리 누수 없이"`, `"without hydration mismatch"`).
  - **12-Domain CLI Toolchain & Official Tech-Docs URL Signatures (`cliUrlSignalsDetected`)**: decodes `npx playwright test`, `drizzle-kit generate` / `supabase db push`, `cargo build --target wasm32` / `wasm-opt` / `wasm-pack`, `wrangler deploy/d1`, `pyftsubset --flavor=woff2`, `analyzeHeadless` / `r2 -AA` / `objdump -d`, and official documentation URLs (W3C WebGPU/WGSL, Drizzle/Supabase, Playwright, Remotion, NestJS, Mermaid) while scrubbing URLs so doc links never pollute `inlineFilesDetected`.
  - **19-Domain Code/Infra/Diagram/Contract ASTs + Markdown Code-Fence Tags (` ```wgsl `, ` ```mermaid `, ` ```sql `, ` ```rust `)**: fingerprints WGSL, PostgreSQL RLS DDL, Drizzle, Rust FFI, Playwright Locators, React/Zustand, Blender `bpy`, Ghidra, Three.js/VRM, Loro/OPFS, `Cargo.toml`, `wrangler.toml`, Next.js App Router, NestJS Decorators, Remotion, Mermaid/C4, Zod/OpenAPI 3.1, GitHub Actions CI, and Unified Git Diffs (`+` vs `-` library polarity).
  - **File-Affinity Subagent Work-Packets & Worktree Isolation (`workPackets`, `--q ... --chain`)**: partitions active files (`--files`, diff files, inline paths, `--git` DIRC dirty files) across execution steps by domain affinity (`scopedFiles`) and assigns deterministic `isolationMode` (`"disjoint-files"` | `"cow-worktree"` | `"readonly-shared"` | `"sequential-main"`).

## Workflow

1. **Route (or synthesize a File-Isolated Subagent Work-Packet 4-Phase Execution DAG) with active session state, workspace paths, or `--git` pure-JS worktree diff sensing**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<query, follow-up, CLI command, code-fence, git diff, or stacktrace>" --top 3 --cwd "<active_project_dir>" --files "<edited_files_csv>" --loaded "<already_loaded_csv>" --prior "<prior_turn_query>" --git --gemini --capsule --plan
   ```

   - For multi-step feature, migration, or audit work, run `skill-router plan "<query>" --top 4 --files "<files_csv>" --loaded "<active_csv>" --prior "<prev>" --git --gemini` to topologically sequence incremental orthogonal skills into 4 canonical phases (`01 설계 · 스키마 · 기획` -> `02 코어 엔진 · 기능 구현` -> `03 UI 정돈 · 타이포 · 윤문` -> `04 테스트 · 보안 · 적대적 검증`) with `activationBundle.workPackets` (`scopedFiles` + `isolationMode`), `cliUrlSignalsDetected`, `fencedLangsDetected`, `dedupedLoadedSkills`, `sessionCarryoverUsed`, `phaseLock` (`readonly-audit` | `architecture-only`), `diffFilesDetected`, `gitFilesDetected`, and `collectiveCoveragePct`.
   - For multi-ticket backlogs, run `skill-router route --q "<ticket1>" --q "<ticket2>" --q "<ticket3>" --top 2 --chain --gemini --plan --json` to chain `alreadyLoadedSkills` and `priorQuery` automatically across steps.
   - Inside ToonStudio, `studio.skills.route` is available in `toonstudio-mcp` (49-tool JSON-RPC 2.0 server supporting `priorQuery`, `alreadyLoadedSkills`, `batchQueries`, `chainSession`, `useGitDiff`), in NestJS REST API (`POST /studio-ecosystem/skills/route`), and interactively with 11 presets and live telemetry/isolation chips in `StudioMcpCliBridgePanel`, or via `skill-router mcp` (`v4.8.0`, including `skill_router_route_batch`).

2. **Activate only high-confidence incremental matches using `activationBundle.batchDirective` or `workPackets`**:
   - In Gemini, batch `activationBundle.geminiSkills` into a single `lookup_skills(["user:<a>", "user:<b>"])` call.
   - When dispatching parallel subagents from `workPackets`, honor each packet's `isolationMode` (`disjoint-files` can edit its disjoint `scopedFiles` concurrently; `cow-worktree` requires isolated worktrees before concurrent writes; `readonly-shared` runs read-only verification).
   - If `activate` specifies `view_file("<path>")`, read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Maintain, Verify & Stream**:
   - Rebuild the `SKR4` binary CSR index atomically (`O_NOFOLLOW` + `fsync` + `rename` durability; pass `--full` for a cold rescan):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - Run the 248-case deterministic adversarial & chaos verification suite (`Adversarial-248`, 36 categories) or honest uncached/cached microsecond benchmark:
     ```bash
     /Users/hjunkim/.local/bin/skill-router eval
     /Users/hjunkim/.local/bin/skill-router bench
     ```

## Gotchas

- Load at most `1–3` incremental orthogonal skills per turn, and pass `--loaded` with already-active session skills on Turn 2+ so every slot delivers net-new domain guidance.
- Always pass `--cwd` and `--files` (or `--git` when inspecting uncommitted workspace changes) so monorepo subdirectory detection, `.git/HEAD` branch context, path-contained `2 KiB` import/symbol headers, stack bitmasks, file-affinity `workPackets` partitioning, and strict cross-brand isolation stay active.
