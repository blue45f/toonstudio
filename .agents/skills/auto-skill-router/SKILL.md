---
name: auto-skill-router
description: Automatically searches the full local skill library (~/.agents/skills, 1,700+ skills) plus 23 Gemini cloud-DB user:* skills using the SKR4+ Zero-Object-Alloc Top-48 Min-Heap + First-Char Bucketed Trie + O(1) Hash CSR + 31-Bit Sparse Bitset Arena + 9-Domain Runtime/TS Stacktrace Decoder + Inline File/Scoped-Package/Slash-Command Pinning + Bounded Multi-Token Scoped Negation + Two-Stage Chained 2-Beolsik IME/Jamo/Choseong Transducer + Active-File 2KiB Symbol Probe + Parallel-Wave 4-Phase Execution DAG router and loads the top matching 1-3 orthogonal skills before execution. Use at the start of any coding, debugging/stacktrace, 2D/3D graphics, WebGPU/WASM/Rust, architecture, UI/UX design, Korean writing/grant, testing, QA, or planning task so no specialized skill is missed.
---
# Auto Skill Router (SKR4+ v4.4 · Top-48 Zero-Alloc Min-Heap + Inline Path/Slash Pin + 9-Domain Stacktrace + Multi-Token Scoped Negation + Parallel-Wave DAG)

Discover, activate, and sequence the highest-signal orthogonal skills across all `1,700+` on-disk skills (`~/.agents/skills`) and `23` Gemini cloud-DB `user:*` skills in `~85 µs` uncached warm routing (`~40 µs` uncached fuzzy, `~47 µs` Korean Jamo/Choseong, `~45 µs` IME, `~1.5 µs` ring-cached hot loop, `<400 µs` warm JSONL/MCP stdio IPC) before planning, debugging, or editing.

## When to Use

- At the start of any non-trivial engineering, debugging, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/wgpu/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, meeting prep, energy task triage, or architecture planning).
- Whenever a user pastes raw runtime stacktraces or compiler diagnostics across 9 domains (`EADDRINUSE`, `GPUValidationError` / WGSL Tint, `PostgresError: 42P01` / `drizzle-kit`, Playwright `TimeoutError: locator.click: Target closed` + `axe-core`, Next.js `Hydration failed`, Rust borrow checker `error[E0502]`, SQLite/OPFS `QuotaExceededError` / `SQLITE_BUSY` / `SyncAccessHandle`, TypeScript `error TS2322` / `TS2345` / `TS2339`, V8 OOM `JavaScript heap out of memory`), inline source paths or scoped npm packages (`crates/brush-engine/src/lib.rs`, `apps/web/src/gpu/brush_kernel.wgsl`, `@pixiv/three-vrm`, `loro-crdt`, `wa-sqlite`), explicit slash-command pins (`/unslop`, `/critique`, `/humanizer-ko`), bounded multi-token Korean/English exclusions (`"3D 블렌더 모델링 말고"`, `"DB 스키마 마이그레이션은 건드리지 말고"`, `"drop Prisma and Firebase in favor of Drizzle"`), Korean dev shorthand (`타스`, `넥제`, `리쿼리`, `슈파베이스`, `포스그레스`), Hangul Choseong (`ㅍㄹㅇㄹㅇㅌ`, `ㅅㅍㅂㅇㅅ`, `ㅇㅊㅍ`), or 2-stage chained wrong-IME + Jamo/keydrop typos (`tkdjqrpghlrtj` -> `사업계획서`, `ㅈ듀혀` -> `webgpu`).

## Workflow

1. **Route (or synthesize a Parallel-Wave 4-Phase Execution DAG & Batch Activation Bundle) with workspace directory, active file paths, and section-aware capsules**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<concise summary, slash pin, inline path, or raw error stacktrace>" --top 3 --cwd "<active_project_dir>" --files "<edited_or_open_files_csv>" --gemini --capsule --plan
   ```

   - For multi-step feature, migration, or debugging work, run `skill-router plan "<query>" --top 4 --gemini` to topologically sequence selected orthogonal skills into 4 canonical phases (`01 설계 · 스키마 · 기획` -> `02 코어 엔진 · 기능 구현` -> `03 UI 정돈 · 타이포 · 윤문` -> `04 테스트 · 보안 · 적대적 검증`) with parallel execution waves (`wave`, `laneId` `W2-A`/`W2-B`, `executionMode`, `dependsOnSteps`), `diagnosticsDetected`, `negatedTargets`, `pinnedSkills`, `inlineFilesDetected`, `collectiveCoveragePct`, and `activationBundle.batchDirective`.
   - Even when `--files` is omitted, `extractInlinePromptSignals` auto-extracts inline file paths, scoped packages, and `/skill-name` slash pins directly from the prompt and runs the `O_NOFOLLOW` mtime-cached `2 KiB` file header symbol probe (`navigator.gpu`, `drizzle-orm`, `from "three"`, `loro-crdt`, `@playwright/test`, `@radix-ui`, `opfs`/`sqlite`) while ignoring Unix system directories (`/tmp`, `/var`, `/usr`, `/etc`).
   - Omit `--gemini` in local-only CLI agents (Claude Code, Codex, Cursor, OpenCode) that cannot invoke Gemini's `lookup_skills("user:*")` DB; even without `--gemini`, human CLI output prints `[gemini-db]` hints below on-disk matches while `route --json` (without `--plan`) stays strictly backwards-compatible as a JSON array.
   - Inside ToonStudio, `studio.skills.route` is available in `toonstudio-mcp` (49-tool JSON-RPC 2.0 server), in NestJS REST API (`POST /studio-ecosystem/skills/route`), and interactively with 7 presets, diagnostic/exclusion/pin/path telemetry chips, wave lane badges, and 1-click batch bundle copy in `StudioMcpCliBridgePanel`, or via `skill-router mcp` (`v4.4.0`).

2. **Activate only high-confidence matches using `activationBundle.batchDirective` or per-skill `activate` directives**:
   - In Gemini, batch multiple `user:*` skills into a single `lookup_skills(["user:<a>", "user:<b>"])` call using `activationBundle.geminiSkills` (skipping any skill already preloaded in `<user_selected_skills>`).
   - If `activate` specifies `view_file("<path>")` (or in local CLI agents), read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Maintain, Verify & Stream**:
   - Rebuild the `SKR4` binary CSR index incrementally (64-bit nanosecond `mtimeNs+size` delta cache; pass `--full` for a clean cold rescan):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - Run the 162-case deterministic adversarial & chaos verification suite (`Adversarial-162`, 22 categories) or honest uncached/cached microsecond latency benchmark:
     ```bash
     /Users/hjunkim/.local/bin/skill-router eval
     /Users/hjunkim/.local/bin/skill-router bench
     /Users/hjunkim/.local/bin/skill-router explain "<query>" --top 5 --cwd "<dir>" --files "<csv>"
     ```
   - For persistent sub-millisecond IPC, run `skill-router mcp` (standard MCP JSON-RPC 2.0 stdio server), `skill-router stream` (JSONL stdio IPC, zero network syscalls), or `skill-router daemon start|status|query|stop`.

## Gotchas

- Load at most `1–3` orthogonal skills per turn (or execute same-wave `"parallel"` lanes concurrently across the 4-phase `executionPlan`) so context stays focused and high-signal.
- Always pass `--cwd` and `--files` when editing specific files (`*.wgsl`, `*.rs`, `*.ts`, `*.tsx`, `*.sql`) so monorepo subdirectory detection, `.git/HEAD` branch context, `2 KiB` import/symbol headers, stack bitmasks, and strict cross-brand isolation boost stack-compatible skills while preventing cross-project leakage.
