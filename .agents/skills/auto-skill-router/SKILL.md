---
name: auto-skill-router
description: Automatically searches the full local skill library (~/.agents/skills, 1,700+ skills) plus 23 Gemini cloud-DB user:* skills using the SKR4 Binary CSR + Character-Trigram Fuzzy Recovery + Query Negation Gate + Submodular Facet-MMR router and loads the top matching 1-3 orthogonal skills before execution. Use at the start of any coding, 2D/3D graphics, WebGPU/WASM/Rust, architecture, UI/UX design, Korean writing/grant, testing, QA, or planning task so no specialized skill is missed due to prompt truncation, typos, or Korean phonetic loanwords.
---

# Auto Skill Router (SKR4 · Binary CSR + Trigram Fuzzy + Negation Gate + Hybrid Facet-MMR)

Discover and activate the highest-signal orthogonal skills across all `1,700+` on-disk skills (`~/.agents/skills`) and `23` Gemini cloud-DB `user:*` skills in `~340 µs` in-process (`<1 ms` warm JSONL stdio IPC, `<50 ms` cold CLI) before planning or editing.

## When to Use

- At the start of any non-trivial engineering, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, meeting prep, energy task triage, or architecture planning).
- Whenever a user request spans multiple distinct facets, contains typos or Korean phonetic tech loanwords (`플레이라이트`, `수파베이스`, `포스트그레스`, `드리즐`, `주스탄드`, `기드라`), or specifies explicit exclusions (`"윤문하지 말고 린트만"`, `"Prisma 말고 Drizzle"`, `"without animations"`).

## Workflow

1. **Route the request with workspace directory, active file paths, and section-aware capsules**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<concise summary of user request>" --top 3 --cwd "<active_project_dir>" --files "<edited_or_open_files_csv>" --gemini --capsule
   ```

   - Omit `--gemini` in local-only CLI agents (Claude Code, Codex, Cursor, OpenCode) that cannot invoke Gemini's `lookup_skills("user:*")` DB; even without `--gemini`, human CLI output prints `[gemini-db]` hints below on-disk matches while `--json` stays strictly on-disk backwards-compatible.
   - For multi-part tasks, batch independent sub-queries in a single call:
     ```bash
     /Users/hjunkim/.local/bin/skill-router route --q "<subtask 1>" --q "<subtask 2>" --top 2 --cwd "<active_project_dir>" --capsule
     ```

2. **Activate only high-confidence matches using the returned `activate` directive**:
   - If `activate` specifies `lookup_skills("user:<name>")` (and `lookup_skills` is available in your runtime), load it via `lookup_skills` (skipping any skill already preloaded in `<user_selected_skills>`).
   - If `activate` specifies `view_file("<path>")` (or in local CLI agents), read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Maintain, Verify & Stream**:
   - Rebuild the `SKR4` binary CSR index incrementally (`mtime+size` pre-tokenized delta cache, `~260 ms`; pass `--full` for a clean cold rescan):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - Run the 40-case deterministic adversarial verification suite (Golden-24 + severe typos + Korean phonetic loanwords + explicit negations + virtual/file guards) or microsecond latency benchmark:
     ```bash
     /Users/hjunkim/.local/bin/skill-router eval
     /Users/hjunkim/.local/bin/skill-router bench
     /Users/hjunkim/.local/bin/skill-router explain "<query>" --top 5 --cwd "<dir>" --files "<csv>"
     ```
   - For persistent sub-millisecond (`~0.9 ms`) IPC inside long-lived hosts or Seatbelt sandboxes (zero network syscalls), run `skill-router stream` (newline-delimited JSON over `stdin`/`stdout`), or `skill-router daemon start|status|query|stop` on unsandboxed host terminals (`/tmp/skill-router.sock`).

## Gotchas

- Load at most `1–3` orthogonal skills per turn so context stays focused and high-signal.
- Always pass `--cwd` (and `--files` when editing specific files like `*.wgsl`, `*.rs`, `*.spec.ts`, `*.tsx`, `*.sql`) so monorepo subdirectory detection, stack bitmasks, and strict cross-brand isolation boost stack-compatible skills while preventing cross-project leakage.
