---
name: auto-skill-router
description: Automatically searches the full local skill library (~/.agents/skills, 1,700+ skills) plus 23 Gemini cloud-DB user:* skills using the SKR4+ Zero-Heap-Alloc O(1) Hash CSR + 31-Bit Sparse Bitset Arena + Inverted Virtual Mini-CSR + Choseong & Two-Stage Chained 2-Beolsik IME/Jamo/Keydrop Transducer + Contrastive Migration-Off Negation Gate + Active-File & Leaf-Dir 2KiB Symbol Probe + Parallel-Wave 4-Phase Execution DAG Submodular MMR router and loads the top matching 1-3 orthogonal skills before execution. Use at the start of any coding, 2D/3D graphics, WebGPU/WASM/Rust, architecture, UI/UX design, Korean writing/grant, testing, QA, or planning task so no specialized skill is missed due to prompt truncation, Choseong abbreviations, chained IME+Jamo/keydrop typos, unspaced Korean compounds, contrastive stack migrations, or phonetic loanwords.
---
# Auto Skill Router (SKR4+ · Zero-Heap-Alloc Bitset CSR + Chained Choseong/2-Beolsik/Jamo-Fuzzy + Contrastive Pivot Gate + Parallel-Wave DAG)

Discover, activate, and sequence the highest-signal orthogonal skills across all `1,700+` on-disk skills (`~/.agents/skills`) and `23` Gemini cloud-DB `user:*` skills in sub-`90 µs` uncached warm routing (`~36 µs` uncached fuzzy, `~50 µs` IME, `~59 µs` Hangul Jamo/Choseong, `1.5 µs` ring-cached hot loop, `<400 µs` warm JSONL/MCP stdio IPC) before planning or editing.

## When to Use

- At the start of any non-trivial engineering, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, meeting prep, energy task triage, or architecture planning).
- Whenever a user request spans multiple lifecycle phases (`plan` / `--plan`), contains Hangul Choseong or domain shorthand (`ㅍㄹㅇㄹㅇㅌ` -> `플레이라이트`, `ㅅㅍㅂㅇㅅ` -> `수파베이스`, `ㄷㄹㅈ` -> `드리즐`, `ㅇㅊㅍ` -> `예창패`, `사계서`, `청창사`, `클튜`, `필압`), ASCII typos (`playwirght`, `posgresql`, `drizle`), Korean sub-syllable Jamo typos (`사엽계획서` -> `사업계획서`, `마춤법` -> `맞춤법`, `브러쉬` -> `브러시`, `쉐이더` -> `셰이더`, `프리탠다드` -> `프리텐다드`), 2-stage chained wrong-IME + Jamo/keydrop typos (`tkdjqrpghlrtj` -> `사업게획서` -> `사업계획서`, `ㅈ듀혀` -> `webgu` -> `webgpu`), Jamo-corrupted zero-space Korean compounds (`수파배이스드리쥴스키마마이그레이션`), or contrastive stack migrations & exclusions (`"Prisma 대신 Drizzle"`, `"파이어베이스에서 수파베이스로 마이그레이션"`, `"replace Framer Motion with CSS view transitions"`, `"migrate from Prisma to Drizzle"`).

## Workflow

1. **Route (or synthesize a Parallel-Wave 4-Phase Execution DAG & Batch Activation Bundle) with workspace directory, active file paths, and section-aware capsules**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<concise summary of user request>" --top 3 --cwd "<active_project_dir>" --files "<edited_or_open_files_csv>" --gemini --capsule --plan
   ```

   - For multi-step feature or architecture work, run `skill-router plan "<query>" --top 4 --gemini` to topologically sequence selected orthogonal skills into 4 canonical phases (`01 설계 · 스키마 · 기획` -> `02 코어 엔진 · 기능 구현` -> `03 UI 정돈 · 타이포 · 윤문` -> `04 테스트 · 보안 · 적대적 검증`) with parallel execution waves (`wave`, `laneId` such as `W2-A`/`W2-B`, `executionMode: "parallel" | "sequential"`, `dependsOnSteps`), `collectiveCoveragePct`, and `activationBundle.batchDirective`.
   - Passing `--files` (or `--cwd` pointing to a leaf source package) inspects file extensions and an `O_NOFOLLOW` mtime-cached `2 KiB` file header symbol probe (`navigator.gpu`, `drizzle-orm`, `from "three"`, `loro-crdt`, `@playwright/test`, `@radix-ui`, `opfs`/`sqlite`) so generic `.ts`/`.tsx` files disambiguate ambiguous tasks with zero content leakage.
   - Omit `--gemini` in local-only CLI agents (Claude Code, Codex, Cursor, OpenCode) that cannot invoke Gemini's `lookup_skills("user:*")` DB; even without `--gemini`, human CLI output prints `[gemini-db]` hints below on-disk matches while `route --json` (without `--plan`) stays strictly backwards-compatible as a JSON array.
   - Inside ToonStudio, `studio.skills.route` is available in `toonstudio-mcp` (49-tool JSON-RPC 2.0 server), in NestJS REST API (`POST /studio-ecosystem/skills/route`), and interactively with 1-click presets, wave lane badges, batch bundle copy, and a 4-phase Execution DAG visual card in `StudioMcpCliBridgePanel`, or via `skill-router mcp` (`skill_router_route`, `skill_router_plan`, `skill_router_explain`).

2. **Activate only high-confidence matches using `activationBundle.batchDirective` or per-skill `activate` directives**:
   - In Gemini, batch multiple `user:*` skills into a single `lookup_skills(["user:<a>", "user:<b>"])` call using `activationBundle.geminiSkills` (skipping any skill already preloaded in `<user_selected_skills>`).
   - If `activate` specifies `view_file("<path>")` (or in local CLI agents), read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Maintain, Verify & Stream**:
   - Rebuild the `SKR4` binary CSR index incrementally (64-bit nanosecond `mtimeNs+size` delta cache; pass `--full` for a clean cold rescan):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - Run the 126-case deterministic adversarial & chaos verification suite (`Adversarial-126`) or honest uncached/cached microsecond latency benchmark:
     ```bash
     /Users/hjunkim/.local/bin/skill-router eval
     /Users/hjunkim/.local/bin/skill-router bench
     /Users/hjunkim/.local/bin/skill-router explain "<query>" --top 5 --cwd "<dir>" --files "<csv>"
     ```
   - For persistent sub-millisecond IPC, run `skill-router mcp` (standard MCP JSON-RPC 2.0 stdio server), `skill-router stream` (JSONL stdio IPC, zero network syscalls), or `skill-router daemon start|status|query|stop`.

## Gotchas

- Load at most `1–3` orthogonal skills per turn (or execute same-wave `"parallel"` lanes concurrently across the 4-phase `executionPlan`) so context stays focused and high-signal.
- Always pass `--cwd` and `--files` when editing specific files (`*.wgsl`, `*.rs`, `*.ts`, `*.tsx`, `*.sql`) so monorepo subdirectory detection, `.git/HEAD` branch context, `2 KiB` import/symbol headers, stack bitmasks, and strict cross-brand isolation boost stack-compatible skills while preventing cross-project leakage.
