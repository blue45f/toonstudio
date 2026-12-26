import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import ts from "typescript";

// The maintained workflow uses Node; the root suite uses Vitest. Keep both real registrations.
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const leaves = ["studio-page-review.ts", "studio-frame-animation-timing.ts"];
for (const name of leaves) {
  test(name + " remains a dependency-free document chunk leaf", () => {
    const path = "apps/web/src/domains/creator/" + name;
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
    for (const node of source.statements) {
      if (ts.isImportDeclaration(node)) assert.equal(node.importClause?.isTypeOnly, true);
      if (ts.isExportDeclaration(node) && node.moduleSpecifier) assert.equal(node.isTypeOnly, true);
    }
    const config = readFileSync("apps/web/config/vite-manual-chunks.ts", "utf8");
    const start = config.indexOf('id.endsWith("/src/domains/creator/layer/layers.ts")');
    const end = config.indexOf('return "studio-document-micro-models";', start);
    assert.ok(start >= 0 && end > start);
    assert.ok(config.slice(start, end).includes('/src/domains/creator/' + name));
  });
}

// 2026-10-15 번들 기준선 복구: 아래 잎 모듈은 기존 청크 그룹에 합쳐졌다. 합쳐도 정적·지연 폐포가
// 변하지 않으려면 값 import가 없어야 한다(그룹 청크가 끌고 들어올 의존성이 없다).
// 값 import가 생기면 그 의존성이 그룹과 함께 모든 소비자의 정적 폐포로 들어오므로 이 테스트가 먼저 막는다.
const coLocatedLeaves = [
  { path: "studio-macro-recorder.ts", chunk: "studio-editing-micro-models", allowedValueImports: [] },
  { path: "studio-pathfinder-vector-engine.ts", chunk: "studio-editing-micro-models", allowedValueImports: [] },
  { path: "studio-advanced-fill-tap.ts", chunk: "studio-editing-micro-models", allowedValueImports: [] },
  // 콜드롭은 탭 판정 하나만 import하고, 그 모듈이 같은 그룹이다.
  {
    path: "studio-colordrop-gesture.ts",
    chunk: "studio-editing-micro-models",
    allowedValueImports: ["./studio-advanced-fill-tap"],
  },
  // 퀵 선택은 같은 그룹의 매직완드만 import한다.
  {
    path: "studio-quick-selection.ts",
    chunk: "studio-selection-tools",
    allowedValueImports: ["./studio-magic-wand"],
  },
];
for (const leaf of coLocatedLeaves) {
  test(leaf.path + " stays a leaf of " + leaf.chunk, () => {
    const path = "apps/web/src/domains/creator/" + leaf.path;
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
    const valueImports = [];
    for (const node of source.statements) {
      if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
        valueImports.push(node.moduleSpecifier.text);
      }
      if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
        valueImports.push(node.moduleSpecifier.text);
      }
    }
    assert.deepEqual(valueImports.sort(), [...leaf.allowedValueImports].sort());

    const config = readFileSync("apps/web/config/vite-manual-chunks.ts", "utf8");
    const end = config.indexOf('return "' + leaf.chunk + '";');
    assert.ok(end > 0, leaf.chunk + " rule must exist");
    const start = config.lastIndexOf("    if (", end);
    assert.ok(start >= 0 && config.slice(start, end).includes(leaf.path.replace(/\.ts$/u, "")));
  });
}

// 줄 수 상한 때문에 분리한 원근 기하는 개별 무의존 잎 대신 닫힌 순수 기하 폐포다.
// 정확한 내부 참조와 모든 전이 파일을 검사해 외부 런타임이 공유 청크로 들어오는 것을 계속 막는다.
const perspectiveGeometryEdges = new Map([
  ["drawing/studio-perspective-guide.ts", [
    "import:./studio-curvilinear-perspective", "import:./studio-perspective-auxiliary-guide",
    "import:./studio-perspective-geometry", "export:./studio-perspective-guide-normalization",
  ]],
  ["drawing/studio-perspective-geometry.ts", []],
  ["drawing/studio-curvilinear-perspective.ts", ["import:./studio-perspective-geometry"]],
  ["drawing/studio-perspective-auxiliary-guide.ts", ["import:./studio-perspective-geometry"]],
  ["drawing/studio-perspective-guide-normalization.ts", []],
]);
const perspectiveSources = new Map([...perspectiveGeometryEdges.keys()].map((file) => [
  file, readFileSync("apps/web/src/domains/creator/" + file, "utf8"),
]));

function assertPerspectiveGeometryClosed(sources) {
  assert.deepEqual([...sources.keys()].sort(), [...perspectiveGeometryEdges.keys()].sort(), "원근 기하 검사 파일이 빠지거나 늘었어요.");
  const graph = new Map();
  for (const [file, expected] of perspectiveGeometryEdges) {
    const source = ts.createSourceFile(file, sources.get(file), ts.ScriptTarget.Latest, true);
    assert.deepEqual(source.parseDiagnostics, [], `${file}: 구문 오류가 있는 기하 파일은 검사할 수 없어요.`);
    const edges = [];
    function visit(node) {
      assert.ok(!(ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword), `${file}: 동적 import는 순수 기하 폐포에 둘 수 없어요.`);
      assert.ok(!(ts.isIdentifier(node) && (node.text === "require" || node.text === "createRequire")), `${file}: require 런타임은 순수 기하 폐포에 둘 수 없어요.`);
      assert.ok(!(ts.isImportEqualsDeclaration(node) && !node.isTypeOnly), `${file}: import = 런타임은 순수 기하 폐포에 둘 수 없어요.`);
      // 선언 전체가 type 전용일 때만 제외한다. import {} 같은 모듈 평가도 값 경계다.
      if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) edges.push(`import:${node.moduleSpecifier.text}`);
      if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
        edges.push(`export:${node.moduleSpecifier.text}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    assert.deepEqual(edges.sort(), [...expected].sort(), `${file}: 정확한 내부 값 참조만 허용해요.`);
    graph.set(file, edges.map((edge) => posix.normalize(posix.join(posix.dirname(file), edge.slice(edge.indexOf(":") + 1) + ".ts"))));
  }
  const reached = new Set();
  const pending = ["drawing/studio-perspective-guide.ts"];
  while (pending.length > 0) {
    const file = pending.pop();
    if (reached.has(file)) continue;
    assert.ok(graph.has(file), `${file}: 검사하지 않은 외부 기하 의존성이 있어요.`);
    reached.add(file);
    pending.push(...graph.get(file));
  }
  assert.deepEqual([...reached].sort(), [...sources.keys()].sort(), "원근 가이드에서 이어지는 전체 기하 폐포를 검사해야 해요.");
}

test("원근 가이드의 다섯 파일은 외부 런타임을 불러오지 않고 같은 청크에 속한다", () => {
  assertPerspectiveGeometryClosed(perspectiveSources);
  const config = readFileSync("apps/web/config/vite-manual-chunks.ts", "utf8");
  const end = config.indexOf('return "studio-placement-guide-contracts";');
  const start = config.lastIndexOf("    if (", end);
  assert.ok(start >= 0 && end > start);
  for (const file of perspectiveGeometryEdges.keys()) assert.ok(config.slice(start, end).includes(file.replace(/\.ts$/u, "")), file);
});

for (const [kind, addition] of [
  ["외부 값 import", '\nimport { acquire } from "../storage/runtime";'],
  ["부수 효과 import", '\nimport "../storage/runtime";'],
  ["빈 바인딩 import", '\nimport {} from "../storage/runtime";'],
  ["외부 값 re-export", '\nexport * from "../storage/runtime";'],
  ["빈 바인딩 re-export", '\nexport {} from "../storage/runtime";'],
  ["미승인 내부 값 import", '\nimport { appendPerspectiveAuxiliarySegments as extra } from "./studio-perspective-auxiliary-guide";'],
  ["동적 import", '\nexport function loadRuntime() { return import("../storage/runtime"); }'],
  ["require", '\nexport function loadRuntime() { return require("../storage/runtime"); }'],
]) {
  test(`기하 폐포의 어느 파일에도 ${kind}를 추가할 수 없다`, () => {
    for (const [file, source] of perspectiveSources) {
      const changed = new Map(perspectiveSources);
      changed.set(file, source + addition);
      assert.throws(() => assertPerspectiveGeometryClosed(changed), /내부 값 참조|순수 기하 폐포/u, file);
    }
  });
}

test("내부 참조를 누락하거나 검사 대상 파일을 빼도 실패한다", () => {
  const changed = new Map(perspectiveSources);
  const guide = "drawing/studio-perspective-guide.ts";
  changed.set(guide, changed.get(guide).replace('export { normalizePerspectiveGuide } from "./studio-perspective-guide-normalization";', ""));
  assert.throws(() => assertPerspectiveGeometryClosed(changed), /내부 값 참조/u);
  changed.delete("drawing/studio-perspective-guide-normalization.ts");
  assert.throws(() => assertPerspectiveGeometryClosed(changed), /검사 파일/u);
});

test("소거되는 타입 전용 참조는 런타임 의존성으로 세지 않는다", () => {
  const changed = new Map([...perspectiveSources].map(([file, source]) => [file,
    source + '\nimport type { Runtime } from "../storage/runtime";\nexport type { Runtime } from "../storage/runtime";',
  ]));
  assertPerspectiveGeometryClosed(changed);
});
