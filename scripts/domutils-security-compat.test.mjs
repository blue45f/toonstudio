import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import nodeTest from "node:test";
import { fileURLToPath } from "node:url";
import { test as vitestTest } from "vitest";
import { parse } from "yaml";

// GHSA-42h4-gpjh-8xhf, GHSA-5pwf-qwq7-cwxj, GHSA-f3vc-4w2g-4762, GHSA-pvqx-4ghw-x6gp(domutils < 4.0.3)를 막는
// override의 회귀 시험. domutils는 모바일 아이콘 생성 도구의 HTML 선택기에서만 들어온다:
// @capacitor/assets -> node-html-parser 5 -> css-select 4 -> domutils.
const test = process.env.VITEST ? vitestTest : nodeTest;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DOMUTILS_VERSION = "4.1.2";

const assetsRequire = createRequire(createRequire(join(ROOT, "apps/mobile/package.json")).resolve("@capacitor/assets/package.json"));
const htmlParserRequire = createRequire(assetsRequire.resolve("node-html-parser/package.json"));
const cssSelectRequire = createRequire(htmlParserRequire.resolve("css-select/package.json"));
const { findOne, removeSubsets, textContent } = cssSelectRequire("domutils");
const { Element, Text } = createRequire(cssSelectRequire.resolve("domutils"))("domhandler");

/** 안쪽부터 바깥으로 `depth`겹 쌓은 요소. 맨 안쪽 요소가 `children`을 담는다. */
function nest(depth, children) {
  const chain = [new Element("section", {}, children)];
  for (const child of children) child.parent = chain[0];
  while (chain.length < depth) {
    const inner = chain.at(-1);
    const outer = new Element("section", {}, [inner]);
    inner.parent = outer;
    chain.push(outer);
  }
  return chain;
}

test("domutils의 취약 범위를 공식 수정 릴리스로 고정하고 낮은 버전을 남기지 않는다", () => {
  const lock = parse(readFileSync(join(ROOT, "pnpm-lock.yaml"), "utf8"));
  const workspace = parse(readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8"));
  assert.equal(workspace.overrides["domutils@<4.0.3"], DOMUTILS_VERSION);
  assert.equal(lock.overrides["domutils@<4.0.3"], DOMUTILS_VERSION);
  assert.deepEqual(Object.keys(lock.packages).filter((key) => key.startsWith("domutils@")), [`domutils@${DOMUTILS_VERSION}`]);
});

test("node-html-parser가 자식과 조상 방향 모두에서 요소를 고른다", () => {
  // domutils 4는 isTag를 내보내지 않아 css-select 4의 기본 어댑터로는 쓸 수 없다. 유일한 소비자인 node-html-parser는
  // 자기 어댑터를 넘기므로 괜찮다. css-select를 짝이 맞는 7로 올리면 closest()가 넘긴 findOne을 부르지 않아 깨진다.
  const { parse: parseHtml } = assetsRequire("node-html-parser");
  const doc = parseHtml(
    '<main><table><tr><td>아이콘</td><td>48x48</td></tr></table><p>글<b class="cut">굵게</b></p></main>',
  );
  assert.deepEqual(doc.querySelectorAll("main tr > td:nth-child(2)").map((node) => node.text), ["48x48"]);
  assert.equal(doc.querySelector("p b.cut").closest("main > p").text, "글굵게");
  assert.equal(doc.querySelector("p b.cut").closest("table"), null);
});

test("아주 깊은 문서에서 요소와 글을 찾아도 호출 스택을 다 쓰지 않는다", () => {
  // GHSA-5pwf-qwq7-cwxj(findOne)와 GHSA-f3vc-4w2g-4762(글 추출).
  const text = new Text("끝");
  const leaf = new Element("a", {}, [text]);
  text.parent = leaf;
  const root = nest(20_000, [leaf]).at(-1);
  assert.equal(findOne((element) => element.name === "a", [root]) === leaf, true);
  assert.equal(textContent(root), "끝");
});

test("깊은 곳에 나란한 요소를 한꺼번에 넘겨도 조상을 거듭 거슬러 가지 않는다", () => {
  // GHSA-42h4-gpjh-8xhf(removeSubsets): 요소마다 뿌리까지 다시 올라가면 읽는 횟수가 요소 수와 깊이의 곱이 된다.
  const siblings = Array.from({ length: 200 }, () => new Element("b", {}, []));
  const chain = nest(200, siblings);
  let reads = 0;
  for (const node of chain) {
    const { parent } = node;
    Object.defineProperty(node, "parent", { get: () => { reads += 1; return parent; } });
  }
  const kept = removeSubsets([...siblings]);
  assert.equal(kept.length === siblings.length && kept.every((node, index) => node === siblings[index]), true);
  assert.ok(reads <= chain.length * 4, `조상을 ${reads}번 읽었습니다.`);
});
