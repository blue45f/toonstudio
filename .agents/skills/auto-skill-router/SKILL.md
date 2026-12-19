---
name: auto-skill-router
description: Automatically searches the full local skill library (~/.agents/skills, 1,700+ skills) plus 23 Gemini cloud-DB user:* skills using the SKR4+ O(1) Open-Addressed Hash CSR + 31-Bit Sparse Bitset Zero-Syscall Arena + Inverted Virtual Mini-CSR + Hangul Choseong & Bidirectional 2-Beolsik IME Transducer + Sub-Syllable Atomic Jamo-Fuzzy & Residual Compound Segmenter + Active-File 2KiB Symbol Probe + Query Negation Gate + 4-Phase Execution DAG Submodular MMR router and loads the top matching 1-3 orthogonal skills before execution. Use at the start of any coding, 2D/3D graphics, WebGPU/WASM/Rust, architecture, UI/UX design, Korean writing/grant, testing, QA, or planning task so no specialized skill is missed due to prompt truncation, Choseong abbreviations, ASCII/Hangul Jamo typos, Hangul/English IME toggle mistypes, unspaced Korean compounds, or phonetic loanwords.
---
# Auto Skill Router (SKR4+ · O(1) Hash CSR + 31-Bit Sparse Bitset Arena + Choseong/2-Beolsik/Jamo-Fuzzy + File-Symbol Probe + 4-Phase DAG MMR)

Discover, activate, and sequence the highest-signal orthogonal skills across all `1,700+` on-disk skills (`~/.agents/skills`) and `23` Gemini cloud-DB `user:*` skills in sub-`100 µs` uncached warm routing (`~41 µs` uncached fuzzy, `~60 µs` IME, `~67 µs` Hangul Jamo/Choseong, `1.4 µs` ring-cached hot loop, `<400 µs` warm JSONL/MCP stdio IPC) before planning or editing.

## When to Use

- At the start of any non-trivial engineering, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, meeting prep, energy task triage, or architecture planning).
- Whenever a user request spans multiple lifecycle phases (`plan` / `--plan`), contains Hangul Choseong or domain shorthand (`ㅍㄹㅇㄹㅇㅌ` -> `플레이라이트`, `ㅅㅍㅂㅇㅅ` -> `수파베이스`, `ㄷㄹㅈ` -> `드리즐`, `ㅇㅊㅍ` -> `예창패`, `사계서`, `청창사`, `클튜`, `필압`), ASCII typos (`playwirght`, `posgresql`, `drizle`), Korean sub-syllable Jamo typos (`사엽계획서` -> `사업계획서`, `마춤법` -> `맞춤법`, `브러쉬` -> `브러시`, `쉐이더` -> `셰이더`, `프리탠다드` -> `프리텐다드`, `타이포그레피` -> `타이포그래피`), 2-Beolsik Hangul/English IME toggle mistypes (`ㅈ듀헤ㅕ` -> `webgpu`, `tkdjqrPghlrtj` -> `사업계획서`), Jamo-corrupted zero-space Korean compounds (`수파배이스드리쥴스키마마이그레이션`), or glued exclusions (`"Prisma말고Drizzle스키마"`, `"윤문말고맞춤법점검"`, `"사엽계획서 마춤법 말고 자연스럽게 윤문해줘"`).

## Workflow

1. **Route (or synthesize a 4-phase Execution DAG) with workspace directory, active file paths, and section-aware capsules**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<concise summary of user request>" --top 3 --cwd "<active_project_dir>" --files "<edited_or_open_files_csv>" --gemini --capsule --plan
   ```

   - For multi-step feature or architecture work, run `skill-router plan "<query>" --top 4 --gemini` to topologically sequence selected orthogonal skills into 4 canonical phases (`01 설계 · 스키마 · 기획` -> `02 코어 엔진 · 기능 구현` -> `03 UI 정돈 · 타이포 · 윤문` -> `04 테스트 · 보안 · 적대적 검증`) alongside `collectiveCoveragePct`.
   - Passing `--files` inspects both file extensions and an `O_NOFOLLOW` mtime-cached `2 KiB` file header symbol probe (`navigator.gpu`, `drizzle-orm`, `from "three"`, `loro-crdt`, `@playwright/test`, `@radix-ui`, `opfs`/`sqlite`) so generic `.ts`/`.tsx` files disambiguate ambiguous tasks with zero content leakage.
   - Omit `--gemini` in local-only CLI agents (Claude Code, Codex, Cursor, OpenCode) that cannot invoke Gemini's `lookup_skills("user:*")` DB; even without `--gemini`, human CLI output prints `[gemini-db]` hints below on-disk matches while `route --json` (without `--plan`) stays strictly backwards-compatible as a JSON array.
   - Inside ToonStudio, `studio.skills.route` is available in `toonstudio-mcp` (49-tool JSON-RPC 2.0 server), in NestJS REST API (`POST /studio-ecosystem/skills/route`), and interactively with 1-click presets, per-step activation copy, and a 4-phase Execution DAG visual card in `StudioMcpCliBridgePanel`, or via `skill-router mcp` (`skill_router_route`, `skill_router_plan`, `skill_router_explain`).

2. **Activate only high-confidence matches using the returned `activate` directive**:
   - If `activate` specifies `lookup_skills("user:<name>")` (and `lookup_skills` is available in your runtime), load it via `lookup_skills` (skipping any skill already preloaded in `<user_selected_skills>`).
   - If `activate` specifies `view_file("<path>")` (or in local CLI agents), read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Maintain, Verify & Stream**:
   - Rebuild the `SKR4` binary CSR index incrementally (64-bit nanosecond `mtimeNs+size` delta cache; pass `--full` for a clean cold rescan):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - Run the 108-case deterministic adversarial & chaos verification suite (`Adversarial-108`) or honest uncached/cached microsecond latency benchmark:
     ```bash
     /Users/hjunkim/.local/bin/skill-router eval
     /Users/hjunkim/.local/bin/skill-router bench
     /Users/hjunkim/.local/bin/skill-router explain "<query>" --top 5 --cwd "<dir>" --files "<csv>"
     ```
   - For persistent sub-millisecond IPC, run `skill-router mcp` (standard MCP JSON-RPC 2.0 stdio server), `skill-router stream` (JSONL stdio IPC, zero network syscalls), or `skill-router daemon start|status|query|stop`.

## Gotchas

- Load at most `1–3` orthogonal skills per turn (or follow the 4-phase `executionPlan` step-by-step across implementation and verification phases) so context stays focused and high-signal.
- Always pass `--cwd` and `--files` when editing specific files (`*.wgsl`, `*.rs`, `*.ts`, `*.tsx`, `*.sql`) so monorepo subdirectory detection, `.git/HEAD` branch context, `2 KiB` import/symbol headers, stack bitmasks, and strict cross-brand isolation boost stack-compatible skills while preventing cross-project leakage.
