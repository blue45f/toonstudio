#!/usr/bin/env python3
import argparse
import json
from pathlib import Path
import re
import sys

# 각 항목은 `.github/ci/*.suites.json`의 스위트 이름(`<suite>.yml`)이다. 통합 후에도 스위트별 PR/push 필터를 개별 검증한다.
TARGETS = ['marketplace-integrity.yml', 'marketplace-authoring.yml', 'studio-mesh-sync-repair.yml', 'character-merge-validation.yml', 'studio-cc0-library.yml', 'feedback-community-validation.yml', 'studio-manual.yml', 'studio-2d-asset-quality.yml', 'character-sculpt-discovery-quality.yml', 'studio-production-integrity.yml', 'studio-manuscript-delivery-acceptance.yml', 'studio-ai-comic-director-complete.yml', 'studio-finishing-quality.yml', 'learning-quality.yml', 'studio-collaboration-sync.yml', 'studio-promo-video.yml', 'character-contact-naturalness.yml', 'studio-brush-filter-stability.yml', 'studio-discovery-ux.yml', 'creator-resources.yml', 'studio-vrm-asset-quality.yml', 'kmas-reference-library.yml']
FOCUSED_ONLY = {'studio-cc0-library.yml', 'studio-manuscript-delivery-acceptance.yml', 'studio-vrm-asset-quality.yml'}
DECOUPLED_PUSH_WORKFLOWS = {'studio-brush-filter-stability.yml', 'studio-discovery-ux.yml'}
ROOT_GATE_PATTERNS = (
    (re.compile(r"^\s*(?:(?:-\s*)?run:\s*)?pnpm exec tsc -p tsconfig\.json(?:\s+[^#\n]+)?\s*$", re.MULTILINE), 'repository-wide TypeScript'),
    (re.compile(r"^\s*(?:(?:-\s*)?run:\s*)?pnpm (?:run )?typecheck(?:\s+[^#\n]+)?\s*$", re.MULTILINE), 'repository-wide typecheck'),
    (re.compile(r"^\s*(?:(?:-\s*)?run:\s*)?pnpm (?:run )?build\s*$", re.MULTILINE), 'repository-wide production build'),
)


def top_level_end(lines, start):
    for i in range(start + 1, len(lines)):
        if re.match(r"^[A-Za-z_][A-Za-z0-9_-]*:", lines[i]):
            return i
    return len(lines)


def section(text, event):
    lines = text.splitlines()
    on = next(i for i, line in enumerate(lines) if line == "on:")
    end = top_level_end(lines, on)
    starts = []
    for i in range(on + 1, end):
        match = re.match(r"^  ([A-Za-z_][A-Za-z0-9_-]*):", lines[i])
        if match:
            starts.append((match.group(1), i))
    for pos, (name, start) in enumerate(starts):
        if name == event:
            stop = starts[pos + 1][1] if pos + 1 < len(starts) else end
            return "\n".join(lines[start:stop])
    raise AssertionError(f"{event} missing")


def list_field(block, key):
    """Read only the flow/block string lists used in our reviewed event filters."""
    lines = block.splitlines()
    for index, line in enumerate(lines):
        match = re.fullmatch(r"    " + re.escape(key) + r":\s*(.*)", line)
        if not match:
            continue
        value = match.group(1).strip()
        if value:
            assert value.startswith("[") and value.endswith("]"), f"unsupported {key} list"
            return [item.strip().strip("\"'") for item in value[1:-1].split(",") if item.strip()]
        values = []
        for item in lines[index + 1:]:
            if not item.strip() or item.lstrip().startswith("#"):
                continue
            if not item.startswith("      - "):
                break
            values.append(item[8:].strip().strip("\"'"))
        return values
    return None


def load_suites(root):
    """스위트 이름 -> (도메인 워크플로 이름, 스위트 정의). 중복 이름은 거부한다."""
    index = {}
    for path in sorted((root / ".github/ci").glob("*.suites.json")):
        domain = path.name[: -len(".suites.json")]
        for name, suite in json.loads(path.read_text(encoding="utf-8")).items():
            assert name not in index, f"duplicate CI suite: {name}"
            index[name] = (domain, suite)
    return index


def suite_text(root, name, domain, suite):
    """검사할 실제 잡 본문: 도메인 워크플로의 `# suite:` 블록 또는 matrix 스위트의 composite action."""
    if suite.get("matrix"):
        return (root / ".github/actions" / name / "action.yml").read_text(encoding="utf-8")
    text = (root / ".github/workflows" / f"{domain}.yml").read_text(encoding="utf-8")
    marker = f"  # suite: {name}\n"
    assert marker in text, f"suite block missing in {domain}.yml"
    return text.split(marker, 1)[1].split("\n  # suite: ", 1)[0]


def validate_focused_ownership(filename, text):
    if filename not in FOCUSED_ONLY:
        return
    for pattern, gate in ROOT_GATE_PATTERNS:
        assert not pattern.search(text), f"focused workflow repeats {gate}; CI/core owns global gates"


def flow_or_block_list(block, key):
    """도메인 워크플로의 `paths: ["a","b"]` 흐름 목록은 JSON과 호환되므로 그대로 읽는다."""
    for line in block.splitlines():
        match = re.fullmatch(r"    " + re.escape(key) + r":\s*(\[.*\])\s*", line)
        if match:
            return json.loads(match.group(1))
    return list_field(block, key)


REVIEWED_BRANCHES = ["main", "release/salvage-integration-20260908"]
FULL_PR_TYPES = ["opened", "reopened", "synchronize", "ready_for_review"]


def validate_domain_workflow(root, domain):
    """도메인 워크플로 수준 계약: 모든 새 head 검증, 검토된 대상 브랜치, PR 단위 취소 동시성."""
    text = (root / ".github/workflows" / f"{domain}.yml").read_text(encoding="utf-8")
    pr = section(text, "pull_request")
    assert list_field(pr, "types") == FULL_PR_TYPES, "PR must validate every new head (synchronize)"
    assert all(name in REVIEWED_BRANCHES for name in list_field(pr, "branches") or ["main"]), "unreviewed target branch"
    domain_pr_paths = set(flow_or_block_list(pr, "paths") or [])
    assert domain_pr_paths, "workflow-level PR changed-area filters required"
    assert f".github/workflows/{domain}.yml" in domain_pr_paths, "workflow must validate its own changes"
    push = None
    try:
        push = section(text, "push")
    except AssertionError:
        pass
    if push is not None:
        assert not re.search(r"^    branches-ignore:", push, re.MULTILINE), "negative push filters are forbidden"
        assert all(name in REVIEWED_BRANCHES for name in (list_field(push, "branches") or [])), "push must target only reviewed base branches"
        assert list_field(push, "branches"), "push must not run on every feature branch"
    section(text, "workflow_dispatch")
    concurrency = re.search(r"^concurrency:\n((?:[ \t].*\n|\n|#.*\n)*)", text, re.MULTILINE)
    assert concurrency, "missing workflow concurrency"
    lines = concurrency.group(1).splitlines()
    assert "  group: ${{ github.workflow }}-${{ github.event_name }}-${{ github.event.pull_request.number || github.run_id }}" in lines, "concurrency must be scoped to workflow, event and PR/run, not SHA"
    assert "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}" in lines, "obsolete PR runs must be cancelled; main runs must not be"


def validate_repository(root):
    failures = []
    try:
        index = load_suites(root)
    except (AssertionError, OSError, ValueError) as error:
        return [f".github/ci: {error}"]
    checked_domains = {}
    for filename in TARGETS:
        try:
            name = filename[: -len(".yml")]
            assert name in index, "suite missing from .github/ci/*.suites.json"
            domain, suite = index[name]
            if domain not in checked_domains:
                try:
                    validate_domain_workflow(root, domain)
                    checked_domains[domain] = None
                except (AssertionError, StopIteration, OSError, ValueError) as error:
                    checked_domains[domain] = f"{domain}.yml: {error}"
            assert checked_domains[domain] is None, checked_domains[domain]
            pr = suite.get("pull_request")
            assert pr, "pull_request missing"
            assert pr.get("types") == FULL_PR_TYPES, "PR must validate every new head (synchronize)"
            expected = pr.get("branches") or ["main"]
            assert all(branch in REVIEWED_BRANCHES for branch in expected), "unreviewed target branch"
            paths = pr.get("paths")
            assert paths, "PR changed-area filters required"
            assert f".github/workflows/{domain}.yml" in paths, "workflow must validate its own changes"
            assert ".github/ci/select.mjs" in paths and f".github/ci/{domain}.suites.json" in paths, "selector and suite definitions must validate their own changes"
            if filename in DECOUPLED_PUSH_WORKFLOWS:
                assert "push" not in suite, "decoupled workflow must not trigger on every push"
                assert suite.get("cron"), "decoupled workflow needs a schedule"
            else:
                push = suite.get("push")
                assert push, "push missing"
                assert push.get("branches") == expected, "push must target only PR base branches, never every feature branch"
                assert "branches-ignore" not in push, "negative push filters are forbidden"
                assert paths == push.get("paths"), "PR/push changed-area filters must match"
            assert suite.get("manual") is True, "workflow_dispatch missing"
            validate_focused_ownership(filename, suite_text(root, name, domain, suite))
        except (AssertionError, StopIteration, OSError, ValueError) as error:
            failures.append(f"{filename}: {error}")
    return failures


def main():
    parser = argparse.ArgumentParser(description="Validate deduplicated, current-head PR CI without installing dependencies.")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    args = parser.parse_args()
    failures = validate_repository(args.root)
    if failures:
        print("\n".join(failures), file=sys.stderr)
        return 1
    print(f"Verified PR updates, target-branch pushes, cancellation, and focused ownership for {len(TARGETS)} product workflows.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
