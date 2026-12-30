import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

interface ModuleEdges {
  readonly allImports: readonly string[];
  readonly dynamicImports: readonly string[];
  readonly source: string;
  readonly typeImports: readonly string[];
  readonly valueImports: readonly string[];
}

function moduleEdges(relativePath: string): ModuleEdges {
  const fileUrl = new URL(relativePath, import.meta.url);
  const source = readFileSync(fileUrl, "utf8");
  const file = ts.createSourceFile(
    fileUrl.pathname,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const allImports: string[] = [];
  const dynamicImports: string[] = [];
  const typeImports: string[] = [];
  const valueImports: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      allImports.push(specifier);
      const clause = node.importClause;
      if (clause?.isTypeOnly) typeImports.push(specifier);
      const namedBindings = clause?.namedBindings;
      const hasRuntimeValue = !clause || (
        !clause.isTypeOnly
        && (
          Boolean(clause.name)
          || Boolean(namedBindings && ts.isNamespaceImport(namedBindings))
          || Boolean(
            namedBindings
            && ts.isNamedImports(namedBindings)
            && namedBindings.elements.some((item) => !item.isTypeOnly)
          )
        )
      );
      if (hasRuntimeValue) valueImports.push(specifier);
    }
    if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length === 1
      && ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(file);
  return { allImports, dynamicImports, source, typeImports, valueImports };
}

function expectInOrder(source: string, tokens: readonly string[]): void {
  let cursor = 0;
  for (const token of tokens) {
    const index = source.indexOf(token, cursor);
    expect(index, `Expected ${JSON.stringify(token)} after offset ${cursor}`).toBeGreaterThanOrEqual(cursor);
    cursor = index + token.length;
  }
}

describe("Studio VRM asset runtime ownership boundary", () => {
  it("표면 보정은 포즈 편집기와 렌더러를 별도로 불러오지 않는다", () => {
    const fixtures = [
      ["portrait-surface", ["../studio-sha256", "./studio-vrm-authoring-positions", "./studio-vrm-portrait-source", "./studio-vrm-wrist-surface", "./studio-vrm-fringe-contact", "./studio-vrm-inner-lids", "./studio-vrm-lip-contour", "./studio-vrm-tiara-contact", "./studio-vrm-blazer-surface", "./studio-vrm-shoulder-surface", "./studio-vrm-coat-hem", "./studio-vrm-dress-trim", "./studio-vrm-pleated-waist", "./studio-vrm-under-skirt", "./studio-vrm-garment-sides", "./studio-vrm-boot-contact", "./studio-vrm-sneaker-contact", "./studio-vrm-hand-contour"]],
      ["boot-contact", ["../studio-sha256", "./studio-vrm-authoring-positions", "./studio-vrm-portrait-source"]],
      ["sneaker-contact", ["./studio-vrm-authoring-positions", "./studio-vrm-boot-contact", "./studio-vrm-portrait-source"]],
      ["hand-contour", ["../studio-sha256", "./studio-vrm-authoring-positions", "./studio-vrm-portrait-source"]],
      ["portrait-source", ["../studio-sha256", "./studio-vrm-wrist-points.json"]],
      ["lip-contour", ["../studio-sha256", "./studio-vrm-mtoon-brand", "./studio-vrm-portrait-source", "./studio-vrm-vertex-color"]],
      ["blazer-surface", ["../studio-sha256", "./studio-vrm-portrait-source"]],
      ["shoulder-surface", ["../studio-sha256", "./studio-vrm-authoring-positions", "./studio-vrm-portrait-source"]],
      ["coat-hem", ["../studio-sha256", "./studio-vrm-portrait-source"]],
      ["pleat-fold", ["three", "../studio-sha256", "./studio-vrm-portrait-source"]],
      ["dress-trim", ["../studio-sha256", "./studio-vrm-portrait-source"]],
      ["pleated-waist", ["../studio-sha256", "./studio-vrm-dress-trim", "./studio-vrm-portrait-source"]],
      ["under-skirt", ["./studio-vrm-portrait-source"]],
      ["garment-sides", ["./studio-vrm-portrait-source"]],
      ["fringe-contact", ["../studio-sha256", "./studio-vrm-authoring-positions", "./studio-vrm-portrait-source"]],
      ["tiara-contact", ["../studio-sha256", "./studio-vrm-portrait-source"]],
      ["inner-lids", ["../studio-sha256", "./studio-vrm-authoring-positions", "./studio-vrm-portrait-source"]],
      ["wrist-surface", ["../studio-sha256", "./studio-vrm-authoring-positions", "./studio-vrm-fist-rig", "./studio-vrm-portrait-source", "./studio-vrm-wrist-points.json"]],
      ["expression-contours", ["three", "./studio-vrm-authoring-positions", "./studio-vrm-portrait-shading"]],
    ] as const;
    for (const [name, allowed] of fixtures) {
      const surface = moduleEdges(`./studio-vrm-${name}.ts`);
      expect(surface.valueImports, name).toEqual(allowed);
      expect(surface.dynamicImports, name).toEqual([]);
    }
    // 보정은 이미 읽은 Object3D의 피부 가중치만 바꾼다. Three 런타임을 새로 로드하지 않는다.
    const waist = moduleEdges("./studio-vrm-pleated-waist.ts");
    expect(waist.typeImports).toEqual(["three"]);
    expect(waist.allImports).toEqual([
      "../studio-sha256", "./studio-vrm-dress-trim", "./studio-vrm-portrait-source", "three",
    ]);
  });

  it("keeps a one-way asset runtime import without pulling the editor back into the leaf", () => {
    const poser = moduleEdges("./useStudioVrmPoserInstall.ts");
    const runtime = moduleEdges("./studio-vrm-asset-runtime.ts");
    const binding = moduleEdges("./studio-vrm-texture-paint-binding.ts");
    const channel = moduleEdges("./studio-vrm-texture-paint-channel.ts");

    expect(
      poser.valueImports.filter((specifier) => specifier === "./studio-vrm-asset-runtime"),
    ).toEqual(["./studio-vrm-asset-runtime"]);
    expect(runtime.allImports).not.toContain("./StudioVrmPoser");
    expect(runtime.valueImports).toEqual([
      "three",
      "../bg3d/studio-bg3d-runtime-asset-quality",
      // 라이선스 게이트는 메타데이터·정책 모듈만 잇는 리프다(에디터를 되끌지 않는다).
      // 이 경계가 지키려는 것은 위의 `not.toContain("./StudioVrmPoser")` 쪽이다.
      "./studio-vrm-license-product-gate",
      "./studio-vrm-pleat-fold",
      "./studio-vrm-portrait-surface",
      "./studio-vrm-portrait-source",
      "./studio-vrm-expression-contours",
      "./studio-vrm-texture-paint-binding",
      "./vrm-library",
      "@/shared/catalog/catalog-static",
    ]);
    expect(runtime.typeImports).toEqual(["./studio-vrm-gltf-codec-runtime", "@pixiv/three-vrm"]);
    expect(binding.allImports).toEqual(["./studio-vrm-texture-paint-channel"]);
    expect(channel.allImports).toEqual([]);
    expect(channel.source).not.toContain("./StudioVrmPoser");
    // MToon 의 WebGPU 노드 재질은 이 리프가 아니라 BG3D 쪽에서 주입한다. 여기서 승인된 WebGPU
    // 지연 entry 를 직접 import 하면 포저의 청크까지 Three 의 WebGPU 그래프에 묶인다.
    // 코덱 헬퍼(./studio-vrm-gltf-codec-runtime)도 Meshopt·KTX2만 동적 로딩하고 WebGPU는 끌지 않는다.
    expect(runtime.dynamicImports).toEqual([
      "three/examples/jsm/loaders/GLTFLoader.js",
      "@pixiv/three-vrm",
      "./studio-vrm-gltf-codec-runtime",
      "../mesh-materials/studio-mtoon-webgl-runtime",
      "@pixiv/three-vrm",
    ]);
    const codecRuntime = moduleEdges("./studio-vrm-gltf-codec-runtime.ts");
    expect(codecRuntime.valueImports).toEqual([]);
    expect(codecRuntime.allImports).not.toContain("./StudioVrmPoser");
    expect(codecRuntime.dynamicImports).toEqual([
      "../bg3d/studio-bg3d-meshopt",
      "../bg3d/studio-bg3d-ktx2-renderer-runtime",
    ]);
  });

  it("keeps React, persistence, request arbitration, object URLs, and install orchestration in the parent", () => {
    const poser = moduleEdges("./useStudioVrmPoserInstall.ts");
    const runtime = moduleEdges("./studio-vrm-asset-runtime.ts");
    // 2026-08-21 의도적 변경: 요청 중재·objectURL·라이브러리 영속은 포저가 소유하는 훅
    // use-studio-vrm-model-loading.ts 로 분리됐다. 이 경계가 지키는 것은 "리프(asset-runtime)가
    // React/영속/설치를 소유하지 않는다"이므로, 소유자 쪽 검사는 포저 + 그 훅을 합친
    // 에디터 계층 소스로 대조한다(리프 쪽 not.toContain 은 그대로).
    const modelLoading = moduleEdges("./use-studio-vrm-model-loading.ts");
    const state = moduleEdges("./useStudioVrmPoserState.ts");
    const history = moduleEdges("./useStudioVrmPoserRuntimeB.ts");
    const editorLayerSource = `${poser.source}\n${modelLoading.source}\n${state.source}\n${history.source}`;

    for (const ownerToken of [
      "loadRequestRef",
      "getStoredVrmModel",
      "URL.createObjectURL",
      "URL.revokeObjectURL",
      "function installVrm",
      "resetFullStateHistory",
      "setVrm(",
    ]) {
      expect(editorLayerSource).toContain(ownerToken);
      expect(runtime.source).not.toContain(ownerToken);
    }
    expect(runtime.allImports.some((specifier) => specifier.startsWith("react"))).toBe(false);
    expect(runtime.source).not.toMatch(
      /\b(?:useEffect|useLayoutEffect|useRef|useState|useSyncExternalStore)\b/u,
    );
    expect(runtime.source).not.toMatch(/\b(?:installVrm|applyPose|historyRef|setVrm)\b/u);
  });

  it("leaves stale-request disposal and object-URL revocation ordering in the parent", () => {
    const source = moduleEdges("./use-studio-vrm-model-loading.ts").source;
    const libraryStart = source.indexOf("function loadModelFromLibraryEntry");
    const libraryEnd = source.indexOf("async function handleFileChange", libraryStart);
    expect(libraryStart).toBeGreaterThanOrEqual(0);
    expect(libraryEnd).toBeGreaterThan(libraryStart);
    const libraryLoad = source.slice(libraryStart, libraryEnd);

    expectInOrder(libraryLoad, [
      // 프리셋 전환·언마운트 때 preflight HEAD 요청을 끊으려고 요청 번호와 함께 중단 신호를 받는다.
      "const { requestId, signal } = beginModelLoad(entry.id);",
      'const storedModel = entry.source === "memory"',
      ": await getStoredVrmModel(entry.id);",
      "if (requestId !== loadRequestRef.current) return;",
      "const objectUrl = URL.createObjectURL(storedModel.blob);",
      "const loadedVrm = await loadVrmAsset(objectUrl, { signal });",
      "if (requestId !== loadRequestRef.current) {",
      "disposeVrm(loadedVrm);",
      "installVrm(loadedVrm, storedModel.name, storedModel.id, storedModel.contentHash);",
      "finally {",
      "URL.revokeObjectURL(objectUrl);",
    ]);

    expect(source).toContain("const requestId = loadRequestRef.current + 1;");
    expect(source).not.toMatch(/function (?:prepareVrmScene|disposeVrm|loadVrmAsset)\b/u);
    expect(source).not.toContain("function shouldPreflightVrmUrl");
  });
});
