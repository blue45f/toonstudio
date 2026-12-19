---
name: auto-skill-router
description: Automatically searches the full local skill library (~/.agents/skills, 1,700+ skills) plus 23 Gemini cloud-DB user:* skills using the SKR4+ Zero-Alloc SoA Arena + Nanosecond Digest O(1) Mount + Bidirectional 2-Beolsik Hangul/QWERTY IME Transducer + Character-Trigram Fuzzy Recovery + Unspaced Korean Compound Segmenter + Query Negation Gate + Submodular Facet-MMR router and loads the top matching 1-3 orthogonal skills before execution. Use at the start of any coding, 2D/3D graphics, WebGPU/WASM/Rust, architecture, UI/UX design, Korean writing/grant, testing, QA, or planning task so no specialized skill is missed due to prompt truncation, typos, Hangul/English IME toggle mistypes, unspaced Korean compounds, or phonetic loanwords.
---

# Auto Skill Router (SKR4+ · Zero-Alloc SoA Arena + 2-Beolsik IME Transducer + Trigram Fuzzy + Negation Gate + Facet-MMR)

Discover and activate the highest-signal orthogonal skills across all `1,700+` on-disk skills (`~/.agents/skills`) and `23` Gemini cloud-DB `user:*` skills in sub-`200 µs` warm in-process routing (`<3 ms` cold mount via 64-bit nanosecond directory digest + 48-byte cache header peek, `<1 ms` warm JSONL/MCP stdio IPC) before planning or editing.

## When to Use

- At the start of any non-trivial engineering, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, meeting prep, energy task triage, or architecture planning).
- Whenever a user request spans multiple distinct facets, contains typos (`playwirght`, `posgresql`, `drizle`), 2-Beolsik Hangul/English IME toggle mistypes (`ㅈ듀헤ㅕ` -> `webgpu`, `ㅔㅣ묮갸홋` -> `playwright`, `tkdjqrPghlrtj` -> `사업계획서`, `qmfjtl` -> `브러시`), zero-space Korean compounds (`수파베이스포스트그레스드리즐스키마`), phonetic loanwords (`플레이라이트`, `주스탄드`, `기드라`), or explicit exclusions (`"윤문이나 번역은 하지 말고 린트만"`, `"dbsans 말고 akwcnaqjq"`, `"Prisma 말고 Drizzle"`, `"without animations"`).

## Workflow

1. **Route the request with workspace directory, active file paths, and section-aware capsules**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<concise summary of user request>" --top 3 --cwd "<active_project_dir>" --files "<edited_or_open_files_csv>" --gemini --capsule
   ```

   - Omit `--gemini` in local-only CLI agents (Claude Code, Codex, Cursor, OpenCode) that cannot invoke Gemini's `lookup_skills("user:*")` DB; even without `--gemini`, human CLI output prints `[gemini-db]` hints below on-disk matches while `--json` stays strictly on-disk backwards-compatible.
   - Inside ToonStudio, `studio.skills.route` is available in `toonstudio-mcp` (49-tool JSON-RPC 2.0 server), in NestJS REST API (`POST /studio-ecosystem/skills/route`), and interactively in `StudioMcpCliBridgePanel`, or via `skill-router mcp` as a standalone MCP stdio server.

2. **Activate only high-confidence matches using the returned `activate` directive**:
   - If `activate` specifies `lookup_skills("user:<name>")` (and `lookup_skills` is available in your runtime), load it via `lookup_skills` (skipping any skill already preloaded in `<user_selected_skills>`).
   - If `activate` specifies `view_file("<path>")` (or in local CLI agents), read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Maintain, Verify & Stream**:
   - Rebuild the `SKR4` binary CSR index incrementally (64-bit nanosecond `mtimeNs+size` delta cache; pass `--full` for a clean cold rescan):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - Run the 72-case deterministic adversarial & chaos verification suite or microsecond latency benchmark:
     ```bash
     /Users/hjunkim/.local/bin/skill-router eval
     /Users/hjunkim/.local/bin/skill-router bench
     /Users/hjunkim/.local/bin/skill-router explain "<query>" --top 5 --cwd "<dir>" --files "<csv>"
     ```
   - For persistent sub-millisecond IPC, run `skill-router mcp` (standard MCP JSON-RPC 2.0 stdio server), `skill-router stream` (JSONL stdio IPC, zero network syscalls), or `skill-router daemon start|status|query|stop`.

## Gotchas

- Load at most `1–3` orthogonal skills per turn so context stays focused and high-signal.
- Always pass `--cwd` (and `--files` when editing specific files like `*.wgsl`, `*.rs`, `*.spec.ts`, `*.tsx`, `*.sql`) so monorepo subdirectory detection, `.git/HEAD` branch context, stack bitmasks, and strict cross-brand isolation boost stack-compatible skills while preventing cross-project leakage.
