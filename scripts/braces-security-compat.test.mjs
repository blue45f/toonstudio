import { createRequire } from "node:module";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { parse } from "yaml";
import { describe, expect, it } from "vitest";

// GHSA-vfj7-8cjw-p6xm(CVE-2026-93687) 완화 회귀 테스트.
// braces <=3.0.3은 업스트림 수정 릴리스가 없어, 레지스트리 3.0.3(GHSA-grv7-fg5c-xmjg의
// 수정판) 위에 중첩 깊이 가드와 업스트림 master 수정을 patches/braces@3.0.3.patch로 얹는다.
// 2026-12-01 이전에는 file: 포크(patches/braces)를 썼는데, 의존성 그래프·OSV 스캐너가
// file: 버전은 읽지 못해 수정판인데도 GHSA-grv7을 취약하다고 판정했다(Scorecard #805).
// 레지스트리 버전은 스캐너가 읽으므로, 깊이 가드의 실제 적용은 이 테스트가 지킨다.
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PATCH_FILE = join(ROOT, "patches", "braces@3.0.3.patch");
const PATCH_KEY = "braces@3.0.3";
const REGISTRY_VERSION = "3.0.3";
// 패치가 얹는 깊이 가드의 흔적: 설치본에 패치가 적용됐는지 확인한다.
const PATCH_MARKERS = [
  ["lib/constants.js", "MAX_DEPTH: 100,"],
  ["lib/utils.js", "exports.assertDepth"],
  ["lib/parse.js", "utils.assertDepth(stack.length)"],
  ["lib/compile.js", "utils.assertDepth(depth)"],
  ["lib/expand.js", "utils.assertDepth(depth)"],
  ["lib/stringify.js", "utils.assertDepth(depth)"],
];
const DEPTH_ERROR = /^Nesting depth \(101\), exceeds max depth \(100\)$/u;

const workspace = parse(readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8"));
const lock = parse(readFileSync(join(ROOT, "pnpm-lock.yaml"), "utf8"));

// 실제 소비 경로(@heejun/eslint-config -> eslint-plugin-boundaries[-> @boundaries/elements]
// -> micromatch -> braces)를 따라 해석해 설치된 산출물을 검사한다.
function resolveConsumerChain() {
  const eslintConfigRequire = createRequire(
    realpathSync(join(ROOT, "node_modules", "@heejun", "eslint-config", "package.json")),
  );
  const boundariesPluginPath = eslintConfigRequire.resolve("eslint-plugin-boundaries");
  const boundariesPluginRequire = createRequire(boundariesPluginPath);
  const elementsRequire = createRequire(boundariesPluginRequire.resolve("@boundaries/elements"));
  const micromatchPaths = [
    boundariesPluginRequire.resolve("micromatch"),
    elementsRequire.resolve("micromatch"),
  ];
  const bracesPaths = micromatchPaths.map((micromatchPath) =>
    realpathSync(createRequire(micromatchPath).resolve("braces")),
  );
  const micromatchRequire = createRequire(micromatchPaths[0]);
  return {
    bracesPaths,
    micromatch: micromatchRequire(micromatchPaths[0]),
    braces: micromatchRequire(bracesPaths[0]),
  };
}

const nest = (open, close, depth, inner) => open.repeat(depth) + inner + close.repeat(depth);

// 파서를 거치지 않고 호출자가 직접 넘기는 AST(compile/expand/stringify가 그대로 받는다).
function nestedBraceAst(depth) {
  const root = { type: "root", nodes: [] };
  let block = root;
  for (let level = 0; level < depth; level += 1) {
    const child = { type: "brace", open: true, close: true, commas: 1, ranges: 0, nodes: [] };
    block.nodes.push(child);
    block = child;
  }
  block.nodes.push({ type: "text", value: "x" });
  return root;
}

describe("registry braces with the depth-guard patch", () => {
  it("resolves braces from the registry at the GHSA-grv7 fixed version", () => {
    expect(workspace.overrides?.["braces@>=3.0.0 <3.0.4"]).toBeUndefined();
    expect(lock.overrides?.["braces@>=3.0.0 <3.0.4"]).toBeUndefined();
    expect(workspace.patchedDependencies?.[PATCH_KEY]).toBe("patches/braces@3.0.3.patch");
    // lockfile의 patchedDependencies 값은 패치 내용의 sha256 해시(64자리 hex)다.
    expect(lock.patchedDependencies?.[PATCH_KEY]).toMatch(/^[0-9a-f]{64}$/u);
    // 레지스트리 패키지라 integrity가 기록되고, 스캐너가 읽는 버전이 3.0.3이다.
    expect(lock.packages?.["braces@3.0.3"]?.resolution?.integrity).toMatch(/^sha512-/u);
    // 스냅샷의 braces는 패치가 적용된 3.0.3으로 기록된다(patch_hash 접미사).
    expect(lock.snapshots?.["micromatch@4.0.8"]?.dependencies?.braces).toMatch(/^3\.0\.3\(patch_hash=[0-9a-f]{64}\)$/u);
    const registryBraces = (key) => /^braces@\d/u.test(key);
    expect(Object.keys(lock.packages ?? {}).filter(registryBraces)).toEqual(["braces@3.0.3"]);
    expect(Object.keys(lock.packages ?? {}).filter((key) => key.includes("file:patches/braces"))).toEqual([]);
  });

  it("keeps the depth guard in the patch file", () => {
    const patch = readFileSync(PATCH_FILE, "utf8");
    for (const [, marker] of PATCH_MARKERS) {
      expect(patch).toContain(marker);
    }
    expect(patch).toContain("MAX_DEPTH: 100,");
  });
});

describe("vendored braces depth guard (GHSA-vfj7-8cjw-p6xm)", () => {
  const { bracesPaths, braces, micromatch } = resolveConsumerChain();

  it("routes every eslint-plugin-boundaries micromatch path to the patched registry copy", () => {
    expect(new Set(bracesPaths).size).toBe(1);
    const installedDirectory = dirname(bracesPaths[0]);
    const installedPackage = JSON.parse(readFileSync(join(installedDirectory, "package.json"), "utf8"));
    expect(installedPackage.version).toBe(REGISTRY_VERSION);
    for (const [file, marker] of PATCH_MARKERS) {
      expect(
        readFileSync(join(installedDirectory, file), "utf8"),
        `설치된 braces/${file}에 패치가 적용되지 않았습니다. pnpm install로 node_modules를 다시 연결하세요.`,
      ).toContain(marker);
    }
  });

  it("rejects the advisory proof of concept before recursion exhausts the stack", () => {
    // 문자 수 상한(10,000) 아래의 깊은 중첩: 원본 3.0.3은 RangeError(스택 소진)로 죽는다.
    const deepBraces = nest("{", "}", 4990, "a,b");
    const deepParens = nest("(", ")", 4999, "");
    expect(deepBraces.length).toBeLessThan(10_000);
    for (const run of [
      () => braces(deepBraces),
      () => braces(deepBraces, { expand: true }),
      () => braces.expand(deepBraces),
      () => braces(deepParens),
      () => braces.expand(deepParens),
      () => micromatch.braces(deepBraces),
      () => micromatch.braceExpand(deepBraces),
    ]) {
      expect(run).toThrow(SyntaxError);
      expect(run).toThrow(DEPTH_ERROR);
    }
  });

  it("accepts exactly 100 nested containers and rejects the 101st", () => {
    expect(braces.expand(nest("{", "}", 100, "a,b"))).toEqual([
      nest("{", "}", 99, "a"),
      nest("{", "}", 99, "b"),
    ]);
    expect(braces(nest("{", "}", 100, "a,b"))).toEqual([nest("{", "}", 99, "(a|b)")]);
    expect(() => braces(nest("{", "}", 101, "a,b"))).toThrow(DEPTH_ERROR);
    expect(() => braces(nest("{(", ")}", 50, "{a,b}"))).toThrow(DEPTH_ERROR);
  });

  it("guards caller-supplied ASTs that bypass the parser", () => {
    expect(() => braces.compile(nestedBraceAst(100))).not.toThrow();
    for (const depth of [101, 5_000]) {
      expect(() => braces.compile(nestedBraceAst(depth))).toThrow(DEPTH_ERROR);
      expect(() => braces.expand(nestedBraceAst(depth))).toThrow(DEPTH_ERROR);
      expect(() => braces.stringify(nestedBraceAst(depth))).toThrow(DEPTH_ERROR);
    }
  });

  it.each([
    // 업스트림 master(e53730e6f9)의 unpaired quote 수정 — 원본 3.0.3에서는 모두 실패한다.
    ["'{x,y}", {}, ["'x", "'y"]],
    ['"{x,y}', {}, ['"x', '"y']],
    ["`{x,y}", {}, ["`x", "`y"]],
    ["a'bc{x,y}", { keepQuotes: true }, ["a'bcx", "a'bcy"]],
    ["a'b\"c`{x,y}", {}, ["a'b\"c`x", "a'b\"c`y"]],
    ["a'b{x,y}\\'", {}, ["a'bx'", "a'by'"]],
    // 업스트림 master의 범위 연산자를 담은 집합 수정(issue #56) — 원본 3.0.3에서는 모두 실패한다.
    ["{..a,b}", {}, ["..a", "b"]],
    ["{{..,..},a,b}", {}, ["..", "..", "a", "b"]],
    ["..{1..3}{..,..}", {}, ["..1..", "..1..", "..2..", "..2..", "..3..", "..3.."]],
  ])("keeps the previously patched upstream fix for %j", (input, options, expected) => {
    expect(braces.expand(input, options)).toEqual(expected);
  });

  it("keeps ordinary brace compilation and expansion unchanged", () => {
    expect(braces("a/{b,c}/d")).toEqual(["a/(b|c)/d"]);
    expect(braces.expand("a/{b,c}/d")).toEqual(["a/b/d", "a/c/d"]);
    expect(braces("{1..3}")).toEqual(["([1-3])"]);
    expect(braces("x{01..10}")).toEqual(["x(0[1-9]|10)"]);
    expect(braces.expand("{a,b}{1..2}")).toEqual(["a1", "a2", "b1", "b2"]);
    expect(braces.expand("a{b,{c,d}}e")).toEqual(["abe", "ace", "ade"]);
    expect(braces.expand("{1\\.2}")).toEqual(["{1.2}"]);
  });

  it("keeps the eslint.config.mjs boundaries element patterns matching", () => {
    const sharedPattern = "apps/web/src/shared/{navigation,seo,hooks}/**/*";
    expect(micromatch.isMatch("apps/web/src/shared/hooks/use-media.ts", sharedPattern)).toBe(true);
    expect(micromatch.isMatch("apps/web/src/shared/components/button.tsx", sharedPattern)).toBe(false);
    expect(micromatch.braceExpand(sharedPattern)).toEqual([
      "apps/web/src/shared/navigation/**/*",
      "apps/web/src/shared/seo/**/*",
      "apps/web/src/shared/hooks/**/*",
    ]);
  });
});
