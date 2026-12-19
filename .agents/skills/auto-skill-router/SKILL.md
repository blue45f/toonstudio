---
name: auto-skill-router
description: Automatically searches the full local skill library (~/.agents/skills, 1,700+ skills) plus 23 Gemini cloud-DB user:* skills using the SKR4+ O(1) Open-Addressed Hash CSR + Zero-Syscall Arena + Nanosecond Digest Mount + Bidirectional 2-Beolsik Hangul/QWERTY IME Transducer + Sub-Syllable Korean Atomic Jamo-Fuzzy Matcher + Character-Trigram Fuzzy Recovery + Unspaced Korean Compound Segmenter + Query Negation Gate + 4-Phase Execution DAG Submodular MMR router and loads the top matching 1-3 orthogonal skills before execution. Use at the start of any coding, 2D/3D graphics, WebGPU/WASM/Rust, architecture, UI/UX design, Korean writing/grant, testing, QA, or planning task so no specialized skill is missed due to prompt truncation, ASCII/Hangul Jamo typos, Hangul/English IME toggle mistypes, unspaced Korean compounds, or phonetic loanwords.
---
# Auto Skill Router (SKR4+ · O(1) Hash CSR + 2-Beolsik IME + Hangul Jamo-Fuzzy + Negation Gate + 4-Phase DAG MMR)

Discover, activate, and sequence the highest-signal orthogonal skills across all `1,700+` on-disk skills (`~/.agents/skills`) and `23` Gemini cloud-DB `user:*` skills in sub-`110 µs` uncached warm routing (`~43 µs` uncached fuzzy, `1.3 µs` ring-cached hot loop, `<1 ms` warm JSONL/MCP stdio IPC) before planning or editing.

## When to Use

- At the start of any non-trivial engineering, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, meeting prep, energy task triage, or architecture planning).
- Whenever a user request spans multiple lifecycle phases (`plan` / `--plan`), contains ASCII typos (`playwirght`, `posgresql`, `drizle`), Korean sub-syllable Jamo typos or orthographic variants (`사엽계획서` -> `사업계획서`, `마춤법` -> `맞춤법`, `브러쉬` -> `브러시`, `쉐이더` -> `셰이더`, `프리탠다드` -> `프리텐다드`, `타이포그레피` -> `타이포그래피`, `플래이라이트` -> `플레이라이트`, `수파배이스` -> `수파베이스`), 2-Beolsik Hangul/English IME toggle mistypes (`ㅈ듀헤ㅕ` -> `webgpu`, `ㅔㅣ묮갸홋` -> `playwright`, `tkdjqrPghlrtj` -> `사업계획서`, `qmfjtl` -> `브러시`), zero-space Korean compounds (`수파베이스포스트그레스드리즐스키마`), phonetic loanwords (`주스탄드`, `기드라`), or explicit exclusions (`"사엽계획서 마춤법 말고 자연스럽게 윤문해줘"`, `"dbsans 말고 akwcnaqjq"`, `"Prisma 말고 Drizzle"`, `"without animations"`).

## Workflow

1. **Route (or synthesize a 4-phase Execution DAG) with workspace directory, active file paths, and section-aware capsules**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<concise summary of user request>" --top 3 --cwd "<active_project_dir>" --files "<edited_or_open_files_csv>" --gemini --capsule --plan
   ```

   - For multi-step feature or architecture work, run `skill-router plan "<query>" --top 4 --gemini` to topologically sequence selected orthogonal skills into 4 canonical phases (`01 설계 · 스키마 · 기획` -> `02 코어 엔진 · 기능 구현` -> `03 UI 정돈 · 타이포 · 윤문` -> `04 테스트 · 보안 · 적대적 검증`) alongside `collectiveCoveragePct`.
   - Omit `--gemini` in local-only CLI agents (Claude Code, Codex, Cursor, OpenCode) that cannot invoke Gemini's `lookup_skills("user:*")` DB; even without `--gemini`, human CLI output prints `[gemini-db]` hints below on-disk matches while `route --json` (without `--plan`) stays strictly backwards-compatible as a JSON array.
   - Inside ToonStudio, `studio.skills.route` is available in `toonstudio-mcp` (49-tool JSON-RPC 2.0 server), in NestJS REST API (`POST /studio-ecosystem/skills/route`), and interactively with a 4-phase Execution DAG visual card in `StudioMcpCliBridgePanel`, or via `skill-router mcp` (`skill_router_route`, `skill_router_plan`, `skill_router_explain`).

2. **Activate only high-confidence matches using the returned `activate` directive**:
   - If `activate` specifies `lookup_skills("user:<name>")` (and `lookup_skills` is available in your runtime), load it via `lookup_skills` (skipping any skill already preloaded in `<user_selected_skills>`).
   - If `activate` specifies `view_file("<path>")` (or in local CLI agents), read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Maintain, Verify & Stream**:
   - Rebuild the `SKR4` binary CSR index incrementally (64-bit nanosecond `mtimeNs+size` delta cache; pass `--full` for a clean cold rescan):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - Run the 90-case deterministic adversarial & chaos verification suite (`Adversarial-90`) or honest uncached/cached microsecond latency benchmark:
     ```bash
     /Users/hjunkim/.local/bin/skill-router eval
     /Users/hjunkim/.local/bin/skill-router bench
     /Users/hjunkim/.local/bin/skill-router explain "<query>" --top 5 --cwd "<dir>" --files "<csv>"
     ```
   - For persistent sub-millisecond IPC, run `skill-router mcp` (standard MCP JSON-RPC 2.0 stdio server), `skill-router stream` (JSONL stdio IPC, zero network syscalls), or `skill-router daemon start|status|query|stop`.

## Gotchas

- Load at most `1–3` orthogonal skills per turn (or follow the 4-phase `executionPlan` step-by-step across implementation and verification phases) so context stays focused and high-signal.
- Always pass `--cwd` (and `--files` when editing specific files like `*.wgsl`, `*.rs`, `*.spec.ts`, `*.tsx`, `*.sql`) so monorepo subdirectory detection, `.git/HEAD` branch context, stack bitmasks, and strict cross-brand isolation boost stack-compatible skills while preventing cross-project leakage.
