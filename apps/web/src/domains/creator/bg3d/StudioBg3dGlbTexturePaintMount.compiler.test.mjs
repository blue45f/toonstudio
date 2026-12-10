// @vitest-environment jsdom
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import React from "react";
import ts from "typescript";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createWebReactCompilerPlugin } from "../../../../vite-react-compiler-filter.ts";
import { useI18n, useT } from "@/shared/lib/i18n";
import { StudioBg3dMaterialPanel } from "./StudioBg3dMaterialPanel";
import { StudioBg3dModelFacingPanel } from "./StudioBg3dModelFacingPanel";
import * as editorUi from "./studio-bg3d-editor-ui";
import * as headPaintModels from "./studio-bg3d-head-paint-models";
import { materialFixture } from "./studio-bg3d-material-editing.test-fixture";
import { ensureStudioBg3dSurfacePaintI18n } from "./studio-bg3d-surface-paint-i18n";

const require = createRequire(import.meta.url);
const disposers = [];
let CompiledMount;

async function compileComponent(name, dependencies) {
  const path = resolve(`apps/web/src/domains/creator/bg3d/${name}.tsx`);
  const plugin = await createWebReactCompilerPlugin();
  await plugin.configResolved.call({}, { cacheDir: resolve("node_modules/.vite") });
  plugin.applyToEnvironment({ name: "client", config: { consumer: "client" } });
  const compiled = await plugin.transform.handler.call(
    { environment: { name: "client" }, error(error) { throw error; } },
    await readFile(path, "utf8"), path, { moduleType: "tsx" },
  );
  expect(typeof compiled?.code).toBe("string");
  const commonjs = ts.transpileModule(compiled.code, {
    fileName: path,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} };
  runInNewContext(commonjs, { module, exports: module.exports, require: (id) => dependencies.get(id) ?? require(id) });
  expect(typeof module.exports[name]).toBe("function");
  return module.exports[name];
}

async function compileMount() {
  const StudioBg3dSurfacePaintMount = await compileComponent("StudioBg3dSurfacePaintMount", new Map([
    ["@/shared/lib/i18n", { useT }],
    ["./studio-bg3d-surface-paint-i18n", { ensureStudioBg3dSurfacePaintI18n }],
    ["./StudioBg3dTexturePaintPanel", { StudioBg3dTexturePaintPanel: () => null }],
  ]));
  const unexpectedLoad = () => { throw new Error("재질 마운트 회귀에서 자산을 불러오면 안 됩니다."); };
  // 두 실제 Mount·재질·방향 패널을 사용하고, 조작하지 않는 페인트 캔버스와 자산 로더만 분리한다.
  return compileComponent("StudioBg3dGlbTexturePaintMount", new Map([
    ["./StudioBg3dMaterialPanel", { StudioBg3dMaterialPanel }],
    ["./StudioBg3dModelFacingPanel", { StudioBg3dModelFacingPanel }],
    ["./StudioBg3dGlbTexturePaintPanel", { StudioBg3dGlbTexturePaintPanel: () => null }],
    ["./StudioBg3dSurfacePaintMount", { StudioBg3dSurfacePaintMount }],
    ["./studio-bg3d-editor-ui", editorUi],
    ["./studio-bg3d-head-paint-models", headPaintModels],
    ["./studio-bg3d-model-library-loader", { loadStudioBg3dModelLibraryModule: unexpectedLoad }],
    ["./studio-bg3d-head-paint-model-loader", { loadStudioBg3dHeadPaintModel: unexpectedLoad }],
  ]));
}

function fixture() {
  const source = materialFixture();
  disposers.push(source.dispose);
  const editor = {
    revision: 1, rows: source.rows, selected: source.target, sharedSurfaceCount: 4, sharedObjectCount: 2,
    mode: "none", canPaint: true, disabled: false, busy: false, error: null, receipt: null,
    rendering: { status: "ready", editing: undefined, sources: source.sources, attachmentHashes: new Map(), images: new Map() },
    select: vi.fn(), setMode: vi.fn(), extractSelected: vi.fn(), makeUnique: vi.fn(), paintSelection: vi.fn(),
    apply: vi.fn(async () => true), pickSurface: () => false,
  };
  return { source, editor };
}
const surfaces = () => screen.getByRole("combobox", { name: "선택 물체의 재질 표면" });
const facing = () => screen.getByRole("combobox", { name: "객체 표시 방향" });

beforeAll(async () => { CompiledMount = await compileMount(); });
beforeEach(() => { useI18n.getState().setLang("ko"); });
afterEach(() => {
  cleanup();
  for (const dispose of disposers.splice(0)) dispose();
  useI18n.getState().setLang("ko");
});

describe("실제 React Compiler를 거친 가변 BG3D 호스트의 재질 패널", () => {
  it("같은 호스트의 도형 패널은 shapes→models→shapes 전환 때 현재 탭만 표시한다", () => {
    let tab = "shapes";
    const h = { hideOnTab: (target) => target !== tab, primitiveTexturePaint: {
      primitive: { id: "box", kind: "box", position: [0, 0.5, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: "#c9a876" },
      paintActive: false, brush: { color: "#e11d48", size: 0.04, opacity: 1 }, blockedBy: null,
      onPaintActiveChange: vi.fn(), onBrushChange: vi.fn(), onPaintChange: vi.fn(),
    } };
    const view = render(React.createElement(CompiledMount, { h }));
    const section = screen.getByRole("region", { name: "도형 표면 그리기" });
    expect(section.hidden).toBe(false);

    tab = "models";
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(section.hidden).toBe(true);
    expect(screen.queryByRole("region", { name: "도형 표면 그리기" })).toBeNull();

    tab = "shapes";
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(section.hidden).toBe(false);
    expect(screen.getByRole("region", { name: "도형 표면 그리기" })).toBe(section);
  });

  it("같은 호스트에서 빈 선택→가져온 모델→선택 해제를 실제 표면 목록에 반영한다", () => {
    const { source, editor } = fixture();
    const h = { materialEditor: { ...editor, rows: [], selected: null }, hideOnTab: () => false };
    const view = render(React.createElement(CompiledMount, { h }));
    expect(screen.queryByRole("combobox", { name: "선택 물체의 재질 표면" })).toBeNull();

    h.materialEditor = editor;
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(surfaces().querySelectorAll("option")).toHaveLength(source.rows.length);
    expect(surfaces().value).toBe(source.target.key);

    h.materialEditor = { ...editor, revision: 2, rows: [], selected: null };
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(screen.queryByRole("combobox", { name: "선택 물체의 재질 표면" })).toBeNull();
  });

  it("같은 호스트의 새 선택·명령·잠금 상태를 이전 재질 패널에 고정하지 않는다", () => {
    const { source, editor } = fixture();
    const h = { materialEditor: editor, hideOnTab: () => false };
    const view = render(React.createElement(CompiledMount, { h }));
    const target = source.rows.find((row) => row.nodeId === "different-asset");
    if (!target) throw new Error("교체할 실제 재질 표면이 없습니다.");
    const extractSelected = vi.fn();
    h.materialEditor = { ...editor, revision: 2, selected: target, extractSelected, receipt: "새 재질을 선택했어요." };
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(surfaces().value).toBe(target.key);
    fireEvent.click(screen.getByRole("button", { name: "목록에서 추출" }));
    expect(extractSelected).toHaveBeenCalledOnce();
    expect(editor.extractSelected).not.toHaveBeenCalled();
    expect(screen.getByText("새 재질을 선택했어요.")).toBeTruthy();

    h.materialEditor = { ...h.materialEditor, disabled: true };
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(surfaces().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "목록에서 추출" }));
    expect(extractSelected).toHaveBeenCalledOnce();
  });

  it("같은 호스트·탭 함수에서도 객체 표시 방향과 현재 탭의 노출을 갱신한다", () => {
    const { editor } = fixture();
    let tab = "models";
    const h = { materialEditor: editor, hideOnTab: (target) => target !== tab,
      modelFacingEditor: { count: 0, value: "fixed", disabled: true, error: null, receipt: null, set: vi.fn() } };
    const view = render(React.createElement(CompiledMount, { h }));
    expect(facing().disabled).toBe(true);
    const set = vi.fn();
    h.modelFacingEditor = { ...h.modelFacingEditor, count: 1, value: "upright", disabled: false, set };
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(facing().disabled).toBe(false);
    expect(facing().value).toBe("upright");
    fireEvent.change(facing(), { target: { value: "camera" } });
    expect(set).toHaveBeenCalledWith("camera");

    tab = "view";
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(screen.queryByRole("region", { name: "모델 재질" })).toBeNull();
    expect(screen.queryByRole("region", { name: "객체 표시 방향" })).toBeNull();
    tab = "shapes";
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(facing().value).toBe("upright");
    expect(screen.queryByRole("region", { name: "모델 재질" })).toBeNull();
    tab = "models";
    view.rerender(React.createElement(CompiledMount, { h }));
    expect(surfaces().value).toBe(editor.selected.key);
    expect(facing().value).toBe("upright");
  });
});
