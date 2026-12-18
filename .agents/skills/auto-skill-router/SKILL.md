---
name: auto-skill-router
description: Automatically searches the full local skill library (~/.agents/skills, 1,700+ skills) using the SKR3 Binary CSR + BM25F+ + Cross-Lingual Bigram + Submodular MMR router and loads the top matching 1-3 orthogonal skills before execution. Use at the start of any coding, 2D/3D graphics, WebGPU/WASM/Rust, architecture, UI/UX design, Korean writing/grant, testing, QA, or planning task so no specialized skill is missed due to prompt truncation.
---

# Auto Skill Router (v3.0 · SKR3 Binary CSR + Submodular Facet-MMR)

Discover and activate the highest-signal orthogonal skills across all `1,700+` installed local skills (`~/.agents/skills`) in sub-millisecond in-process time (`<40ms` CLI cold start) before planning or editing.

## When to Use

- At the start of any non-trivial engineering, creative, or analytical task (2D/3D/Blender/VRM, WebGPU/WGSL/WASM/Rust, ToonStudio, Pilates Flow, React/Next.js, UI/UX anti-slop & editor chrome, PostgreSQL/Drizzle/OPFS/CRDT, Playwright E2E/a11y QA, reverse engineering, Korean humanizing/linting/PSST business plans, or architecture planning).
- Whenever a user request spans multiple distinct facets (e.g., frontend refactor + UI de-slopping + Playwright E2E) and requires orthogonal skill coverage rather than single-topic duplicates.

## Workflow

1. **Route the request with workspace context and inline capsules**:

   ```bash
   /Users/hjunkim/.local/bin/skill-router route "<concise summary of user request>" --top 3 --cwd "<active_project_dir>" --capsule
   ```

   - For multi-part tasks, batch independent sub-queries in one call:
     ```bash
     /Users/hjunkim/.local/bin/skill-router route --q "<subtask 1>" --q "<subtask 2>" --top 2 --cwd "<active_project_dir>" --capsule
     ```

2. **Activate only high-confidence matches using the returned `activate` directive**:
   - If `activate` specifies `lookup_skills("user:<name>")` (and `lookup_skills` is available in your runtime), load it via `lookup_skills` (skipping any skill already preloaded in `<user_selected_skills>`).
   - If `activate` specifies `view_file("<path>")` (or in local CLI agents such as Claude Code, Codex, Cursor, or OpenCode), read the returned `SKILL.md` path directly.
   - If the router outputs `No matching specialized skills above confidence threshold.`, proceed directly without loading unrelated skills.

3. **Execute & Maintain**:
   - Follow the loaded skill's workflow, constraints, and verification gates.
   - After installing, removing, or editing skills in `~/.agents/skills`, rebuild the binary `SKR3` index (and v4 JSON compatibility mirror):
     ```bash
     /Users/hjunkim/.local/bin/skill-router build
     ```
   - To audit per-facet BM25F+ scores, negative-trigger penalties, or microsecond latency:
     ```bash
     /Users/hjunkim/.local/bin/skill-router explain "<query>" --top 5 --cwd "<dir>"
     /Users/hjunkim/.local/bin/skill-router bench
     ```

## Gotchas

- Load at most `1–3` orthogonal skills per turn so context stays focused and high-signal.
- Always pass `--cwd` when working inside a project repository so brand-namespace isolation and stack detection (`Cargo.toml`, `package.json`, `playwright.config.*`, `drizzle.config.*`) boost stack-compatible skills and suppress unrelated project namespaces.
