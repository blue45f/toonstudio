import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { STUDIO_3D_ACTION_LABELS } from "./viewport-ui/studio-3d-terminology";
import { readStudioBg3dEditorSource } from "../bg3d/read-studio-bg3d-editor-source";
import { readStudioVrmPoserImplementationSource } from "../vrm/studio-vrm-poser-implementation-source";


const backgroundSource = readStudioBg3dEditorSource();
const cameraSelectionSource = readFileSync(
  new URL("../bg3d/studio-bg3d-camera-selection.ts", import.meta.url),
  "utf8",
);
const vrmSource = [
  readFileSync(new URL("../vrm/StudioVrmPoserTypes.ts", import.meta.url), "utf8"),
  readStudioVrmPoserImplementationSource(
    new URL("../vrm/studio-vrm-poser-implementation-source.ts", import.meta.url),
  ),
].join("\n");

function sliceBetween(source: string, startToken: string, endToken: string): string {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

function expectPreviewVariant(source: string, preview: string, variant: string): void {
  expect(source).toMatch(new RegExp(`preview: "${preview}",\\s+previewVariant: "${variant}"`, "u"));
}

function readBackgroundToolbars(): string {
  const url = new URL("../bg3d/StudioBg3dEditorViewport.tsx", import.meta.url);
  const file = ts.createSourceFile(
    url.pathname, readFileSync(url, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX,
  );
  const toolbars: ts.JsxElement[] = [];
  function visit(node: ts.Node): void {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(file) === "div") {
      const attributes = node.openingElement.attributes.properties;
      const isViewportControl = attributes.some((attribute) =>
        ts.isJsxAttribute(attribute) && attribute.name.getText(file) === "data-bg3d-viewport-control"
      );
      const isToolbar = attributes.some((attribute) =>
        ts.isJsxAttribute(attribute) && attribute.name.getText(file) === "className"
        && /absolute (?:left|right)-2 top-2 z-10 grid/u.test(attribute.initializer?.getText(file) ?? "")
      );
      if (isViewportControl && isToolbar) toolbars.push(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  expect(toolbars).toHaveLength(2);
  return toolbars.map((toolbar) => toolbar.getText(file)).join("\n");
}

describe("Studio 3D viewport Motion Coach integration", () => {
  it("gives every background viewport action an explicit stable semantic ID", () => {
    for (const id of [
      "bg3d:transform:translate",
      "bg3d:transform:rotate",
      "bg3d:transform:scale",
      "bg3d:view:quad",
      "bg3d:history:undo",
      "bg3d:history:redo",
      "bg3d:transform:snap",
      "bg3d:object:ground",
      "bg3d:object:origin-ground",
      "bg3d:object:surface-snap",
      "bg3d:camera:focus-selection",
      "bg3d:camera:zoom-in",
      "bg3d:camera:zoom-out",
      "bg3d:camera:reset",
      "bg3d:view:line-preview",
    ]) {
      expect(backgroundSource).toContain(`id: "${id}"`);
    }

    expect(backgroundSource).toContain('preview: "object-translate"');
    expect(backgroundSource).toContain('preview: "object-rotate"');
    expect(backgroundSource).toContain('preview: "object-scale"');
    expect(backgroundSource).toContain('preview: "object-ground"');
    expect(backgroundSource).toContain('preview: "camera-zoom"');
    expect(backgroundSource).toContain('preview: "camera-reset"');
    expect(backgroundSource).toContain('preview: "quad-view"');
    expect(backgroundSource).toContain('preview: "line-art"');
    expect(backgroundSource).toContain('preview: "undo"');
    expect(backgroundSource).toContain('preview: "redo"');
  });

  it("replaces native background toolbar titles and explains unavailable actions", () => {
    const toolbar = readBackgroundToolbars();

    expect(toolbar).toContain("<StudioToolHintTarget");
    expect(toolbar).not.toContain("title=");
    // 불가 사유 문구는 frozenStatus5 사전 키로 감싸 방출한다(A4 cat4). 한국어 원문은 그대로 대체 문구로 남는다.
    expect(toolbar).toContain(
      'unavailableReason={!canUndo ? frozenStatus5Text("studio.frozenStatus5.bg3dViewport.undoUnavailable", "되돌릴 3D 장면 변경이 없어요.")',
    );
    expect(toolbar).toContain(
      'unavailableReason={!canRedo ? frozenStatus5Text("studio.frozenStatus5.bg3dViewport.redoUnavailable", "다시 적용할 3D 장면 변경이 없어요.")',
    );
    expect(toolbar).toContain("disabled={Boolean(groundSelectionDisabledReason)}");
    expect(toolbar).toContain("disabled={Boolean(focusSelectionDisabledReason)}");
    expect(cameraSelectionSource).toContain('"화면에 맞출 객체를 선택해 주세요."');
    expect(cameraSelectionSource).toContain("Locked objects can be framed");
    expect(backgroundSource).toContain('"선택한 객체의 잠금을 해제하세요."');
  });

  it("keeps both viewport tool groups inside short mobile canvases", () => {
    expect(backgroundSource).toContain(
      '"absolute left-2 top-2 z-10 grid grid-cols-3 gap-1.5 sm:left-2.5 sm:top-2.5 sm:flex sm:flex-col"'
    );
    expect(backgroundSource).toContain(
      'className="col-span-3 grid grid-cols-3 gap-1 rounded-lg border border-line bg-panel/95 p-1 shadow-sm sm:flex sm:flex-col"'
    );
    expect(backgroundSource).toContain(
      '"absolute right-2 top-2 z-10 grid grid-cols-2 gap-1.5 sm:right-2.5 sm:top-2.5 sm:flex sm:flex-col"'
    );
    expect(backgroundSource.match(/immersiveSceneActive && "hidden"/gu)?.length ?? 0)
      .toBeGreaterThanOrEqual(2);
  });

  it("grounds every unlocked member of a mixed multi-selection without moving held artwork", () => {
    expect(backgroundSource).toContain(
      "const canGroundSelection = !hasHeldArtwork && selectedEntities.some((entity) => !isBgObjectTransformBlocked(entity));"
    );
    expect(backgroundSource).toContain("const hasHeldArtwork = isStageHeldArtwork(h, selectedIds);");
    expect(backgroundSource).toContain("const groundSelectionDisabledReason = hasHeldArtwork ? stageHeldArtworkNotice() :");
    const command = sliceBetween(backgroundSource, "function groundSelectedEntity()", "h.groundSelectedEntity = groundSelectedEntity");
    expect(command).toContain('if (blockStageHeldArtwork(h, targets)) return { status: "unavailable" };');
    expect(command.indexOf("blockStageHeldArtwork(h, targets)")).toBeLessThan(command.indexOf("planStudioBg3dGroundSelection("));
    const ground = sliceBetween(
      readBackgroundToolbars(),
      "<StudioToolHintTarget hint={BG3D_VIEWPORT_HINTS.ground}",
      "</StudioToolHintTarget>"
    );
    // 안내 영역과 실제 버튼이 동일한 잠금 상태를 사용해야 한다.
    expect(ground.split("disabled={Boolean(groundSelectionDisabledReason)}")).toHaveLength(3);
    expect(ground).toContain("unavailableReason={groundSelectionDisabledReason ?? undefined}");
    expect(ground).toContain("onClick={groundSelectedEntity}");
  });

  it("preserves the live snap interval, angle, and axis summary in the coach", () => {
    expect(backgroundSource).toContain(
      "const snapSettingsSummary = studioBg3dSnapSettingsSummary(snapSettings);"
    );
    expect(backgroundSource).toContain("현재 설정: ${snapSettingsSummary}.");
    expect(backgroundSource).toContain("· ${snapSettingsSummary}");
  });

  it("previews the next background toggle action instead of the current state", () => {
    const idleHints = sliceBetween(
      backgroundSource,
      "const BG3D_VIEWPORT_HINTS =",
      "const ADD_BUTTONS:"
    );
    const statefulHints = sliceBetween(
      backgroundSource,
      "const quadViewHint: StudioToolHintSpec = isQuadView",
      "const layerListItems: StudioBg3dLayerListItem[]"
    );
    expect(backgroundSource).toContain("const quadViewHint: StudioToolHintSpec = isQuadView");
    expect(backgroundSource).toContain('title: "단일 뷰로 복귀"');
    expectPreviewVariant(idleHints, "quad-view", "open");
    expectPreviewVariant(statefulHints, "quad-view", "close");
    expect(backgroundSource).toContain("const snapToggleHint: StudioToolHintSpec = snapSettings.enabled");
    expect(backgroundSource).toContain('title: "변형 스냅 끄기"');
    expectPreviewVariant(idleHints, "object-snap", "enable");
    expectPreviewVariant(statefulHints, "object-snap", "disable");
    expect(backgroundSource).toContain("const lineArtPreviewHint: StudioToolHintSpec = lineArtPreview");
    expect(backgroundSource).toContain('title: "선화·톤 추출 끄기"');
    expectPreviewVariant(idleHints, "line-art", "enable");
    expectPreviewVariant(statefulHints, "line-art", "disable");
    expect(statefulHints).not.toContain('preview: "dismiss"');
    expect(backgroundSource).toContain('aria-label={isQuadView ? "단일 뷰로 복귀" : "4분할 뷰 열기"}');
    expect(STUDIO_3D_ACTION_LABELS.extractLineToneOn).toBe("선화·톤 추출 켜기");
    expect(backgroundSource).toContain(
      "aria-label={lineArtPreview ? STUDIO_3D_ACTION_LABELS.extractLineToneOff : STUDIO_3D_ACTION_LABELS.extractLineToneOn}"
    );
  });

  it("gives the VRM viewport history and camera controls their own coach actions", () => {
    for (const id of [
      "vrm:history:undo",
      "vrm:history:redo",
      "vrm:camera:zoom-in",
      "vrm:camera:zoom-out",
      "vrm:camera:reset",
      "vrm:camera:turntable",
    ]) {
      expect(vrmSource).toContain(`id: "${id}"`);
    }

    expect(vrmSource).toContain('preview: "camera-zoom"');
    expect(vrmSource).toContain('preview: "camera-reset"');
    expect(vrmSource).toContain('preview: "camera-orbit"');

    const toolbar = sliceBetween(
      vrmSource,
      '<div className="studio-vrm-history-tools">',
      "{!poseBalanceWarning && (texturePaintModeSelected || !viewportHinted) ?"
    );
    for (const id of ["undo", "redo", "zoomIn", "zoomOut", "resetView", "turntable"]) {
      expect(toolbar).toContain(`hint={hints.${id}}`);
    }
    expect(toolbar).not.toContain("title=");
    expect(toolbar).toContain('!viewportCanUndo');
    expect(toolbar).toContain('"표면 페인트 획을 마친 뒤 실행 취소할 수 있어요."');
    expect(toolbar).toContain('"되돌릴 캐릭터 변경이 없어요."');
    expect(toolbar).toContain('!viewportCanRedo');
    expect(toolbar).toContain('"표면 페인트 획을 마친 뒤 다시 실행할 수 있어요."');
    expect(toolbar).toContain('"다시 적용할 캐릭터 변경이 없어요."');
  });

  it("switches the active turntable coach to the stop action", () => {
    // 누르면 무엇이 되는지는 `studio-vrm-viewport-hint-i18n.test.tsx`가 실제 값으로 확인한다.
    expect(vrmSource).toContain("const hints = useStudioVrmViewportHints(turntable);");
    expect(vrmSource).toContain(
      'aria-label={frame.text(turntable ? "turntableStop" : "turntableStart")}'
    );
  });
});
