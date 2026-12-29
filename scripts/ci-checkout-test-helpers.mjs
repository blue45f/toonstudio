import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** 작업 env로 전달하는 정적 목록과 그 목록을 받을 수 있는 조건. */
const STAGE_CHECKOUT_LISTS = Object.freeze({
  STUDIO_STAGE_PATHS: "matrix\\.shard == 'studio-3d'|github\\.event_name == 'pull_request'",
  STUDIO_STAGE_LAYOUT_PATHS: "matrix\\.shard == 'studio-3d'",
  STUDIO_CHARACTER_PATHS: "matrix\\.shard == 'studio-character'",
  STUDIO_FOUNDATION_PATHS: "matrix\\.shard == 'studio-foundation'",
});

/** 긴 조건식 대신 작업 env로 전달하는 정적 자산 목록만 개별 조건으로 펼친다. */
export function expandStageCheckoutInputs(source) {
  return Object.entries(STAGE_CHECKOUT_LISTS).reduce((block, [name, conditions]) => {
    if (!block.includes(name)) return block;
    const lists = [...block.matchAll(new RegExp(`^ {6}${name}: \\|-\\n((?: {8}[^\\n]+\\n)+)`, "gmu"))];
    assert.equal(lists.length, 1, `${name}: 작업의 입력 목록은 한 번만 선언해야 합니다.`);
    const paths = lists[0][1].trimEnd().split("\n").map((line) => {
      assert.match(line, /^ {8}\/apps\/web\/public\/(?:assets|vrm)\/[A-Za-z0-9_./*-]+$/u, `${name}: 목록에는 정적 공개 자산 경로만 허용합니다.`);
      assert.ok(!line.includes(".."), `${name}: 자산은 상위 폴더를 참조할 수 없습니다.`);
      return line.slice(8);
    });
    assert.equal(new Set(paths).size, paths.length, `${name}: 체크아웃 입력이 중복됐습니다.`);
    const condition = new RegExp(`^ {12}\\$\\{\\{ (${conditions}) && env\\.${name} \\|\\| '' \\}\\}$`, "gmu");
    assert.equal([...block.matchAll(condition)].length, 1, `${name}: 입력은 지정한 작업의 최초 체크아웃에서 한 번만 참조해야 합니다.`);
    return block.replace(condition, (_, when) => paths.map((path) => `            \${{ ${when} && '${path}' || '' }}`).join("\n"));
  }, source);
}

/** 테스트가 사용하는 두 종류의 알려진 checkout 조건식만 해석한다. */
export function sparsePatterns(block, { shard = "studio-editing", eventName = "workflow_dispatch" } = {}) {
  const body = expandStageCheckoutInputs(block).match(/sparse-checkout: \|\n((?: {12}[^\n]*\n)+)/u)?.[1];
  assert.ok(body, "초기 sparse checkout 선언이 필요합니다.");
  return body.split("\n").filter(Boolean).flatMap((raw) => {
    const line = raw.slice(12);
    if (!line.startsWith("${{")) {
      assert.match(line, /^!?\//u, `알 수 없는 sparse 패턴: ${line}`);
      return [line];
    }
    const conditional = line.match(/^\$\{\{ (matrix\.shard|github\.event_name) == '([a-z0-9_-]+)' && '(\/?[A-Za-z0-9_./*-]*)' \|\| '(\/?[A-Za-z0-9_./*-]*)' \}\}$/u);
    assert.ok(conditional, `지원하지 않는 checkout 조건식: ${line}`);
    const actual = conditional[1] === "matrix.shard" ? shard : eventName;
    const selected = actual === conditional[2] ? conditional[3] : conditional[4];
    return selected ? [selected] : [];
  });
}

/** 실제 사용자 Git 설정·토큰을 상속하지 않는 임시 저장소 전용 환경이다. */
export function fixtureGitEnvironment(root, additions = {}) {
  return {
    PATH: process.env.PATH,
    LANG: "C",
    LC_ALL: "C",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: join(root, "fixture-global.gitconfig"),
    GIT_TERMINAL_PROMPT: "0",
    ...additions,
  };
}

/** 문서 본문을 체크아웃하지 않는 lane도 Git 추적 정본의 누락은 거부한다. */
export function assertTrackedDocumentInputs(inputs, { cwd = fileURLToPath(new URL("../", import.meta.url)), env } = {}) {
  const tracked = spawnSync("git", ["ls-files", "--error-unmatch", "--",
    ...inputs.map((path) => `:(literal)${path.slice(1)}`)], { cwd, env, encoding: "utf8" });
  assert.equal(tracked.status, 0,
    `foundation 문서 정본이 Git 추적 목록에 없습니다: ${inputs.join(", ")}\n${tracked.error?.message ?? tracked.stderr}`);
}
