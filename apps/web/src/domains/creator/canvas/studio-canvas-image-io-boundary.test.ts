import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

interface ModuleShape {
  readonly imports: readonly string[];
  readonly source: string;
  readonly sourceFile: ts.SourceFile;
  readonly topLevelDeclarations: ReadonlySet<string>;
  readonly exportedDeclarations: ReadonlySet<string>;
}

function declarationIsExported(node: ts.Node): boolean {
  return Boolean(
    ts.canHaveModifiers(node)
    && ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
  );
}

function moduleShape(relativePath: string): ModuleShape {
  const fileUrl = new URL(relativePath, import.meta.url);
  const source = fileUrl.pathname.endsWith("/StudioCuttoonEditorHost.tsx")
    ? readStudioCuttoonEditorHostSource("host-relative")
    : readFileSync(fileUrl, "utf8");
  const sourceFile = ts.createSourceFile(
    fileUrl.pathname,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const imports: string[] = [];
  const topLevelDeclarations = new Set<string>();
  const exportedDeclarations = new Set<string>();

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      imports.push(statement.moduleSpecifier.text);
    }
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      topLevelDeclarations.add(statement.name.text);
      if (declarationIsExported(statement)) exportedDeclarations.add(statement.name.text);
    }
  }

  return { imports, source, sourceFile, topLevelDeclarations, exportedDeclarations };
}

function callCount(sourceFile: ts.SourceFile, name: string): number {
  let count = 0;
  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node)
      && ts.isIdentifier(node.expression)
      && node.expression.text === name
    ) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return count;
}

const MOVED_FUNCTIONS = [
  "studioCanvasDecodedPixelLimit",
  "assertStudioCanvasDecodedImageSize",
  "downscaleImageFile",
  "readGifFileAsDataUrl",
  "loadImageFileForCanvas",
  "downscaleDataUrl",
  "createPixelEditCanvas",
  "loadPixelEditImage",
] as const;

describe("Studio canvas image I/O module boundary", () => {
  it("owns the browser image and pixel helpers outside StudioPage", () => {
    const page = moduleShape("../StudioCuttoonEditorHost.tsx");
    const runtimeHelpers = moduleShape("../studio-legacy-editor-runtime-helpers.ts");
    const imageIo = moduleShape("./studio-canvas-image-io.ts");

    for (const name of MOVED_FUNCTIONS) {
      expect(imageIo.topLevelDeclarations.has(name)).toBe(true);
      expect(imageIo.exportedDeclarations.has(name)).toBe(true);
      expect(page.topLevelDeclarations.has(name)).toBe(false);
    }
    expect(page.imports).not.toContain("./studio-canvas-image-io");
    expect(runtimeHelpers.source.match(/import\(\s*"\.\/canvas\/studio-canvas-image-io"\s*\)/gu)).toHaveLength(1);
  });

  it("keeps the extracted module independent from React, Konva, and StudioPage", () => {
    const imageIo = moduleShape("./studio-canvas-image-io.ts");

    expect(imageIo.imports).toEqual([
      "../workspace/gif-element",
      "../timeline/frame-animation",
      "../studio-upload-image-safety",
      "../render/studio-raster-interchange",
    ]);
    expect(imageIo.source.match(/import\(\s*"\.\.\/render\/studio-raster-interchange-worker-client"\s*\)/gu)).toHaveLength(1);
    expect(imageIo.source).not.toContain("const { decodeStudioRasterInterchange }");
    expect(imageIo.source).toMatch(
      /decodeStudioRasterInterchangeAsync\([\s\S]*?\{\s*executionMode:\s*"worker"\s*\}\s*,?\s*\)/u,
    );
    expect(imageIo.imports).not.toContain("../StudioPage");
    expect(imageIo.imports.some((specifier) => specifier === "react" || specifier.includes("konva"))).toBe(false);
  });

  it("preserves every StudioPage consumer call after extraction", () => {
    const page = moduleShape("../StudioCuttoonEditorHost.tsx");

    // 의도적 변경(2026-08-21, B-15): 에셋 업로드 핸들러(onUploadAsset)가
    // studio-cuttoon-editor/studio-asset-library-mutations.ts 로 추출되며 그 안의 load 1회가
    // 함께 이동 — StudioPage 4 → 3, 추출 모듈 1.
    // 의도적 변경(2026-09-01): 클립보드 이미지 페이스트 핸들러가
    // studio-page-clipboard-controller.ts 로 추출되며 그 안의 load 1회가
    // 함께 이동 — StudioPage 3 → 2, 클립보드 모듈 1.
    expect(callCount(page.sourceFile, "loadStudioCanvasImageFile")).toBe(2);
    const clipboardController = moduleShape("../project/page-clipboard-controller.ts");
    expect(callCount(clipboardController.sourceFile, "loadStudioCanvasImageFile")).toBe(1);
    const assetLibraryMutations = moduleShape(
      "../studio-cuttoon-editor/studio-asset-library-mutations.ts"
    );
    expect(callCount(assetLibraryMutations.sourceFile, "loadStudioCanvasImageFile")).toBe(1);
    // 의도적 변경(2026-08, B-09): 저장 커버 축소(downscaleStudioCanvasDataUrl)는 handleSave
    // 오케스트레이션과 함께 studio-page-save-pipeline.ts 로 이동했다 — 호출 수는 1로 보존.
    const savePipeline = moduleShape("../studio-page-save-pipeline.ts");
    expect(callCount(page.sourceFile, "downscaleStudioCanvasDataUrl")).toBe(0);
    expect(callCount(savePipeline.sourceFile, "downscaleStudioCanvasDataUrl")).toBe(1);
    // 의도적 변경(2026-07-24): 필터 마스크 페인팅 툴 배선 — bake/add/invert 3개 액션이 레이어
    // 마스크와 대칭으로 이미지 로드·픽셀 캔버스를 재사용(loadStudioPixelEditImage 17 → 22,
    // createStudioPixelEditCanvas 20 → 23).
    // 의도적 변경(2026-07-24): 선택 픽셀 → 새 레이어 복사/오려내기 추가 —
    // loadStudioPixelEditImage 22 → 23, createStudioPixelEditCanvas 23 → 26(마스크·추출·삭제).
    // 의도적 변경(2026-07-24): 선택 → 레이어 마스크 만들기 추가 — 24 / 28.
    // 의도적 변경(2026-07-31): 3D Magic Layer의 공동 편집 필터 마스크 표면 게시가
    // 캡처된 PNG를 검증 가능한 픽셀 표면으로 변환한다 — 25 / 29.
    // 의도적 변경(2026-08-03): 선택 영역 안/밖 필터 적용이 원본 이미지 크기를 읽고
    // 선택 마스크 캔버스를 만들어 비파괴 transaction을 만든다 — load 25 → 26 / canvas 29 → 30.
    // 의도적 변경(2026-08-09): liquify/dodge/wet-mix/heal-clone은 취소 가능한 retouch loader로
    // 이동했다. 네 호출은 유지하되 일반 pixel-edit loader 소유권에서는 제외한다(26 → 22).
    // 의도적 변경(2026-08-12): liquify live warp preview caches the source via the same
    // retouch loader (4 → 5) and reuses createStudioPixelEditCanvas for live bakes
    // (30 → 32: frame downscale path + ROI full-res path) so drop-frame previews stay on
    // the shared pixel-edit factory.
    // 의도적 변경(2026-08-20): 확장 블렌드 병합이 layer/studio-layer-operations 로 추출되며
    // 그 안의 load 1회 / canvas 2회가 함께 이동 — load 20 → 19, canvas 30 → 28.
    // 의도적 변경(2026-11-22): 크롭·퍼펫 워프·마스크·히스토리 브러시·리퀴파이 헬퍼가
    // cuttoon-edit/studio-host-raster-edit-and-shape-helpers.ts 및
    // studio-host-liquify-and-selection-pointer-helpers.ts 로 추출되며 호출 소유권이 분산되었다
    // (총 호출 수 보존: loadStudioPixelEditImage 14+5=19, loadStudioRetouchSourceImage 4+1=5).
    // 의도적 변경(2026-11-30): 리퀴파이 획과 복원·매끄럽게가 각자 원본을 읽는 세션 헬퍼로 옮겨
    // loadStudioRetouchSourceImage 는 호스트 3 + 포인터 헬퍼 1 + 세션 헬퍼 2 = 6 이다.
    const rasterEditHelpers = moduleShape(
      "../cuttoon-edit/studio-host-raster-edit-and-shape-helpers.ts",
    );
    // 의도적 변경(2026-12-23): 긋는 동안의 리퀴파이는 겹쳐 그리던 미리보기 대신 다른 픽셀 붓처럼 그림 노드에 보인다. 포인터 헬퍼의
    // 원본 1회·캔버스 2회(획 네모, 줄인 전체 그림)가 그 모듈로 옮겨졌다.
    const liquifyLive = moduleShape("../cuttoon-edit/studio-host-liquify-live.ts");
    // 의도적 변경(2026-12): applySelectionFrameScale에서 대상 이미지 1회 로드 및 마스크/변형 캔버스 2회,
    // historyBrushStroke에서 원본+현재 2회 로드로 호스트 15 + 래스터 편집 헬퍼 6.
    expect(callCount(page.sourceFile, "loadStudioPixelEditImage")).toBe(15);
    expect(callCount(rasterEditHelpers.sourceFile, "loadStudioPixelEditImage")).toBe(6);
    // 리퀴파이 획·복원·매끄럽게 커밋은 세션 헬퍼로 옮겼다. 원본 로드마다 그 커밋의 취소 신호를 넘긴다.
    const liquifySession = moduleShape("../cuttoon-edit/studio-host-liquify-session-helpers.ts");
    // 의도적 변경(2026-12-23): 닷지/번·혼색 획은 긋는 동안 보이고 뗀 뒤 차례대로 저장하는 모듈로 옮겼다. 긋는 동안 보여 주지
    // 못한 획만 저장하면서 원본을 한 번 읽는다. 호스트에는 복구·도장의 1회가 남는다(3 → 1).
    expect(callCount(page.sourceFile, "loadStudioRetouchSourceImage")).toBe(1);
    const retouchTools = moduleShape("../workspace/retouch-stroke-tools.ts");
    expect(callCount(retouchTools.sourceFile, "loadStudioRetouchSourceImage")).toBe(1);
    expect(retouchTools.source).toContain("loadStudioRetouchSourceImage(target.src, signal)");
    expect(callCount(page.sourceFile, "runStudioLiquifyStrokeCommit")).toBe(1);
    expect(callCount(page.sourceFile, "runStudioLiquifyRefinementCommit")).toBe(1);
    expect(callCount(liquifySession.sourceFile, "loadStudioRetouchSourceImage")).toBe(2);
    expect(liquifySession.source.match(
      /\bloadStudioRetouchSourceImage\(\s*[\w.]+,\s*deps\.signal\s*\)/gu,
    )).toHaveLength(2);
    expect(liquifySession.source.match(/\bcreateStudioPixelEditCanvas\b/gu)).toHaveLength(3);
    expect(liquifyLive.source).toContain("loadImage = loadStudioRetouchSourceImage");
    // 사용처 19개에 슬라이스별 import 3개가 더해진다(닷지/번·혼색이 쓰던 둘은 위 모듈로 옮겼다).
    expect(page.source.match(/\bcreateStudioPixelEditCanvas\b/gu)).toHaveLength(22);
    expect(page.source.match(/import [^;]*?\bcreateStudioPixelEditCanvas\b[^;]*from /gu)).toHaveLength(3);
    expect(rasterEditHelpers.source.match(/\bcreateStudioPixelEditCanvas\b/gu)).toHaveLength(7);
    expect(liquifyLive.source).toContain("createWork: createStudioPixelEditCanvas,");
    const layerOperations = moduleShape("../layer/studio-layer-operations.ts");
    // 의도적 변경(2026-12-24): 확장 블렌드 병합도 아래로 병합과 같은 굽기(layer/studio-layer-merge-bake)를 쓴다. 캔버스는 굽는 쪽이
    // 만들고, 여기서는 그림을 읽고 쓰는 함수만 넘긴다.
    expect(layerOperations.source).toContain("loadImage: loadStudioPixelEditImage, encodePng: encodeStudioPixelEditResultPng,");
    expect(layerOperations.source).not.toContain("createStudioPixelEditCanvas");
    expect(page.source).not.toContain('from "../workspace/gif-element"');
    expect(page.source).not.toContain('from "../studio-upload-image-safety"');
  });
});
