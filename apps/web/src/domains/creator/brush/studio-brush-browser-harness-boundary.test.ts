/// <reference types="node" />

import { readFileSync } from "node:fs";
import { matchesGlob, resolve } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { BRUSH_PRESETS } from "./brush";

import { STUDIO_ALL_BRUSH_CATALOG_ITEMS } from "./studio-brush-catalog";

const root = resolve(import.meta.dirname, "../../../../../../");
const moduleFiles = {
  entry: "verify-studio-brushes.mts",
  catalog: "verify-studio-brushes-catalog.mts",
  desktopMatrix: "verify-studio-brushes-desktop-matrix.mts",
  desktopPreset: "verify-studio-brushes-desktop-preset.mts",
  durability: "verify-studio-brushes-durability.mts",
  longMatrix: "verify-studio-brushes-long-matrix.mts",
  longPreset: "verify-studio-brushes-long-preset.mts",
  persistence: "verify-studio-brushes-persistence.mts",
  pixels: "verify-studio-brushes-pixels.mts",
  session: "verify-studio-brushes-session.mts",
  shape: "verify-studio-brushes-shape.mts",
} as const;

function readHarnessModule(file: string): string {
  return readFileSync(resolve(root, "scripts", file), "utf8");
}

const harness = {
  entry: readHarnessModule(moduleFiles.entry),
  catalog: readHarnessModule(moduleFiles.catalog),
  desktopMatrix: readHarnessModule(moduleFiles.desktopMatrix),
  desktopPreset: readHarnessModule(moduleFiles.desktopPreset),
  durability: readHarnessModule(moduleFiles.durability),
  longMatrix: readHarnessModule(moduleFiles.longMatrix),
  longPreset: readHarnessModule(moduleFiles.longPreset),
  persistence: readHarnessModule(moduleFiles.persistence),
  pixels: readHarnessModule(moduleFiles.pixels),
  session: readHarnessModule(moduleFiles.session),
  shape: readHarnessModule(moduleFiles.shape),
};
const everyHarnessSource = Object.values(harness).join("\n");
const mobileBrushSettings = readFileSync(resolve(root, "scripts/lib/studio-mobile-brush-settings.ts"), "utf8");

describe("Studio brush browser harness catalogue boundary", () => {
  it("loads every guarded harness module through the actual verifier entry point", () => {
    const modules = new Set<string>(Object.values(moduleFiles));
    const visited = new Set<string>();
    const discover = (file: string): void => {
      if (visited.has(file)) return;
      visited.add(file);
      for (const [, target] of readHarnessModule(file).matchAll(
        /^import [^;]+? from "\.\/(verify-studio-brushes(?:-[a-z-]+)?\.mts)";/gmu,
      )) {
        if (target !== undefined) discover(target);
      }
    };
    discover(moduleFiles.entry);
    expect(visited).toEqual(modules);
  });

  it("restarts browser and material gates when any verifier module changes", () => {
    type TriggerConfig = Record<string, { paths: string[] }>;
    const readRepoFile = (file: string): string => readFileSync(resolve(root, file), "utf8");
    const configs = [
      ["studio-rendering", "studio-brush-filter-stability", ["pull_request"]],
      ["studio-production-integrity", "studio-material-morphology", ["pull_request", "push"]],
    ] as const;
    for (const [workflowName, suiteName, events] of configs) {
      const workflow = parse(readRepoFile(
        `.github/workflows/${workflowName}.yml`,
      )) as { on: TriggerConfig };
      const suites = JSON.parse(readRepoFile(
        `.github/ci/${workflowName}.suites.json`,
      )) as Record<string, TriggerConfig>;
      for (const event of events) {
        for (const file of Object.values(moduleFiles)) {
          const changed = `scripts/${file}`;
          expect(workflow.on[event]?.paths.some((path) => matchesGlob(changed, path)),
            `${workflowName}/${event}: ${changed}`).toBe(true);
          expect(suites[suiteName]?.[event]?.paths.some((path) => matchesGlob(changed, path)),
            `${suiteName}/${event}: ${changed}`).toBe(true);
        }
      }
    }
  });

  it("keeps the full product catalogue unique and its core partition identical to BRUSH_PRESETS", () => {
    const presetIds = BRUSH_PRESETS.map((preset) => preset.id);
    const catalogIds = STUDIO_ALL_BRUSH_CATALOG_ITEMS.map((item) => item.id);
    const catalogNames = STUDIO_ALL_BRUSH_CATALOG_ITEMS.map((item) => item.name);
    const coreIds = STUDIO_ALL_BRUSH_CATALOG_ITEMS
      .filter((item) => item.source === "core")
      .map((item) => item.id);
    const proIds = STUDIO_ALL_BRUSH_CATALOG_ITEMS
      .filter((item) => item.source === "pro")
      .map((item) => item.id);

    expect(BRUSH_PRESETS.length).toBeGreaterThan(0);
    expect(STUDIO_ALL_BRUSH_CATALOG_ITEMS.length).toBeGreaterThan(0);
    expect(new Set(presetIds).size).toBe(presetIds.length);
    expect(new Set(catalogIds).size).toBe(catalogIds.length);
    expect(new Set(catalogNames).size).toBe(catalogNames.length);
    expect(coreIds).toHaveLength(presetIds.length);
    expect(new Set(coreIds)).toEqual(new Set(presetIds));
    for (const item of STUDIO_ALL_BRUSH_CATALOG_ITEMS.filter(
      (candidate) => candidate.source === "core",
    )) {
      const preset = BRUSH_PRESETS.find((candidate) => candidate.id === item.id);
      expect(preset, `${item.id}: core catalogue item has no renderer preset`).toMatchObject({
        id: item.id,
        name: item.name,
        defaultWidth: item.defaultWidth,
        defaultOpacity: item.defaultOpacity,
      });
    }
    expect(catalogIds).toEqual([...coreIds, ...proIds]);
  });

  it("derives browser expectations from catalogue sources and audits the exact UI selection list", () => {
    expect(harness.catalog).toContain("const BUILT_IN_BRUSH_PRESET_COUNT = BRUSH_PRESETS.length;");
    expect(harness.catalog).toContain(
      "const PRODUCT_BRUSH_CATALOG_COUNT = STUDIO_ALL_BRUSH_CATALOG_ITEMS.length;",
    );
    expect(harness.entry).toContain("assertProductBrushCatalogContract()");
    // 기본 선택 목록은 비검역 기본 브러시와 V6 레시피에서 중복 별칭을 접은 정본 인벤토리다.
    // 별칭을 포함하는 검색·재생 인벤토리와 화면에 노출하는 선택 목록의 경계를 구분한다.
    expect(harness.desktopMatrix).toContain(
      "assertUiBrushCatalogMatchesProductCatalog(\n        firstCatalog,\n        STUDIO_CANONICAL_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS,\n        \"paint\",\n      )",
    );
    expect(harness.desktopMatrix).toContain(
      "assertUiEraserQuickPickerMatchesProductCatalog(eraserCatalog)",
    );
    expect(harness.desktopMatrix).toContain(
      "closeDesktopCatalog(page, firstCatalog)",
    );
    expect(harness.durability).toContain(
      'drawSheet.locator(\'[data-studio-open-brush-library="true"]\')',
    );
    expect(everyHarnessSource).not.toContain('name: "앱 브러시 닫기"');
    expect(everyHarnessSource).not.toContain('name: "기본 프리셋 전체 보기"');
    expect(harness.session).toContain(
      'JSON.stringify(actualSelections) === JSON.stringify(expectedSelections)',
    );
    expect(harness.catalog).toContain(
      "coreCatalogIds.every((id) => presetById.has(id))",
    );
    expect(harness.desktopMatrix).toContain(
      "for (const [index, preset] of DESKTOP_STABILITY_CASES.entries())",
    );
    expect(harness.desktopMatrix).toContain(
      "evidence.length === DESKTOP_STABILITY_CASES.length",
    );
    expect(harness.desktopPreset).toContain(
      "post-redo cleanup left perceptible stroke pixels behind",
    );
    expect(harness.desktopPreset).toContain(
      "waitForPersistedSingleCatalogStroke(page, expectedSelection)",
    );
    expect(harness.desktopPreset).toContain(
      "persisted dynamics do not match the selected catalogue profile",
    );
    expect(harness.desktopPreset).toContain(
      'preset.source === "core" || expectedSelection.brushDynamics',
    );
    expect(harness.persistence).toContain(
      "draw?.brushCatalogId === expected.catalogId",
    );
    expect(harness.persistence).toContain(
      "draw.brush === expected.runtimeBrushId",
    );
    expect(harness.desktopPreset).toContain(
      "serializeStudioBrushDynamicsSettingsCanonical(persistedProStroke.brushDynamics)",
    );
    expect(harness.desktopPreset).toContain(
      "expectedPersistedDynamicsForDefaultSelection(expectedSelection)",
    );
    expect(harness.catalog).toContain(
      "captureStudioDrawPointerPressureContract({",
    );
    expect(harness.catalog).toContain(
      "pressureMinSize: DEFAULT_STUDIO_BRUSH_SNAPSHOT.pressureMinSize",
    );
    expect(harness.catalog).toContain(
      "strokeWidth: selection.defaultWidth",
    );
    expect(harness.desktopPreset).toContain(
      "serializeStudioBrushDynamicsSettingsCanonical(expectedPersistedDynamics)",
    );
    expect(everyHarnessSource).not.toContain(
      "serializeStudioBrushDynamicsSettingsCanonical(expectedSelection.brushDynamics)",
    );
    // The grid no longer HAS a row count to get wrong. A preset's cell and its gesture are a pure
    // function of a hash of its own id, so no catalogue count — and no delisting — can move another
    // brush's stroke. That coupling was not hypothetical: the earlier `index % 3` direction and
    // `floor(index / 7)` row meant quarantining three ids reshuffled the matrix, and it also meant
    // a focused TOONSPECTRUM_BRUSH_VERIFY_IDS run put every preset at index 0, which is why
    // presets could "pass in isolation" and fail in the full run.
    expect(harness.pixels).toContain('strokeIdentityUnit(preset.id, "row")');
    expect(everyHarnessSource).not.toContain("BRUSH_MATRIX_CATALOG_COUNT / 7");
    expect(everyHarnessSource).not.toContain(
      "Math.ceil(BRUSH_PRESETS.length / 7)",
    );
    expect(everyHarnessSource).not.toContain("BRUSH_PRESETS.length === 37");
    expect(everyHarnessSource).not.toContain("evidence.length === 37");
    expect(everyHarnessSource).not.toContain("/37 long strokes");
  });

  it("uses the shipped floating library and closes it only after the selected profile is active", () => {
    expect(harness.session).toContain('[role="dialog"][data-studio-brush-floating]');
    expect(harness.session).toContain('await catalog.getAttribute("role") === "region"');
    expect(harness.session).toContain("await closeDesktopCatalog(page, catalog)");
    expect(harness.catalog).toContain("TOONSPECTRUM_BRUSH_STABILITY_ROUNDS");
    expect(harness.durability).toContain("captureBrushStageFailure(page, \"durability\", error, errors)");
    expect(everyHarnessSource).not.toContain('catalog.waitFor({ state: "detached" }).catch(() => {})');
  });

  it("모바일 브러시 설정은 추출된 helper의 정상 재준비·클릭·숨김 확인을 거친다", () => {
    expect(harness.durability).toContain('import { openMobileBrushSettings } from "./lib/studio-mobile-brush-settings";');
    expect(harness.durability.match(/await openMobileBrushSettings\(page, dock\)/gu)).toHaveLength(2);
    const start = harness.durability.indexOf("export async function runMobileTouchAudit(");
    const end = harness.durability.indexOf("async function readEmergencyAutosave(", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const mobileAudit = harness.durability.slice(start, end);
    expect(mobileAudit.match(/await openMobileBrushSettings\(page, dock\)/gu)).toHaveLength(2);
    expect(mobileBrushSettings).toContain('import { clickStudioControlAfterReadiness } from "./studio-drawing-readiness";');
    expect(mobileBrushSettings).toContain(':scope[data-studio-mobile-primary-layout="simple"] [data-studio-mobile-primary-actions="true"] button[aria-controls="studio-mobile-draw-settings"][aria-pressed="true"]');
    expect(mobileBrushSettings).toContain('[data-studio-mobile-workspace-menu="true"] button[aria-controls="studio-mobile-draw-settings"]:not([data-studio-primary-action]):not([data-studio-mobile-tool])');
    expect(mobileBrushSettings).toContain('].join(", ")).filter({ visible: true });');
    expect(mobileBrushSettings).toMatch(/await clickStudioControlAfterReadiness\(\s*page,\s*control,\s*remaining\(\),/u);
    expect(mobileBrushSettings).toContain('if (await clarity.isVisible()) {');
    expect(mobileBrushSettings).toContain('dock.getAttribute("data-studio-mobile-primary-layout", { timeout: timeoutMs }) !== "simple"');
    expect(mobileBrushSettings).toContain('await toggle.getAttribute("aria-expanded", { timeout: timeoutMs })');
    expect(mobileBrushSettings).toContain("dock: Locator, timeoutMs = 60_000): Promise<void>");
    expect(mobileBrushSettings).toContain("const deadline = Date.now() + timeoutMs;");
    expect(mobileBrushSettings).toContain("const remaining = () => {");
    expect(mobileBrushSettings).toContain("const value = deadline - Date.now();");
    expect(mobileBrushSettings).toContain("if (value <= 0) throw new Error(");
    expect(mobileBrushSettings).toContain("const preparationDeadline = Date.now() + timeoutMs;");
    expect(mobileBrushSettings).toContain("const clickBudget = Math.min(preparationDeadline - Date.now(), remaining());");
    expect(mobileBrushSettings).toContain('if (expanded !== "true" && clickBudget > 0) await toggle.click({ timeout: clickBudget });');
    expect(mobileBrushSettings).toMatch(/await sheet\.waitFor\(\{ state: "visible", timeout: remaining\(\) \}\);\s*await tools\.waitFor\(\{ state: "hidden", timeout: remaining\(\) \}\);/u);
    expect(mobileBrushSettings).not.toMatch(/force:\s*true|\.evaluate\(|\.dispatchEvent\(/u);
  });

  it("treats named erasers as destructive operations with a real paint baseline", () => {
    expect(harness.catalog).toContain("resolveStudioBrushRuntimeContract(selection.catalogId)");
    expect(harness.catalog).toContain('selection.drawMode === "eraser" ? "erase" : "paint"');
    expect(harness.catalog).toContain("contractOperation === selectionOperation");
    expect(harness.desktopPreset).toContain("data-studio-active-draw-mode");
    expect(harness.desktopPreset).toContain("prepareVisibleEraserBaseline");
    expect(
      harness.desktopPreset.match(/selecting the eraser removed its prepared paint baseline/gu),
    ).toHaveLength(1);
    expect(
      harness.longPreset.match(/selecting the eraser removed its prepared paint baseline/gu),
    ).toHaveLength(1);
    expect(harness.desktopPreset).toContain("pointer-down gesture lost eraser operation authority");
    expect(harness.desktopPreset).toContain("eraser gesture had no live retained-layer preview");
    expect(harness.desktopPreset).toContain("eraserLiftMatchesPreset(expectedSelection, liveEraseLift)");
    expect(harness.desktopPreset).toContain("eraserLiftMatchesPreset(expectedSelection, eraseLift)");
    expect(harness.longPreset).toContain("live retained-layer eraser");
    expect(everyHarnessSource).not.toContain("release-visible destination-out over retained paint");
    expect(harness.desktopPreset).toContain("waitForPersistedSelectedOperation(");
    expect(harness.desktopPreset).toContain(
      "persistedErase.stroke.brush === expectedSelection.runtimeBrushId",
    );
    expect(harness.session).toContain('data-studio-active-tool-summary="eraser"');
    expect(harness.desktopPreset).toContain("measureEraserLiftRatio(");
    expect(harness.desktopMatrix).toContain("eraserLiftMatchesPreset(preset, entry.eraseLift)");
    expect(harness.desktopPreset).toContain("paint+erase cleanup left");
    expect(harness.longPreset).toContain("long paint+erase cleanup left");
    expect(harness.catalog).toContain("TOONSPECTRUM_BRUSH_VERIFY_IDS");
    expect(everyHarnessSource).not.toContain('preset.id === "kneaded-eraser"');
  });

  it("isolates every sparse long route and offers an exhaustive long-only catalogue audit", () => {
    expect(harness.entry).toContain(
      "const desktop = runDesktop ? await runDesktopBrushMatrix(browser, studioUrl) : null;",
    );
    expect(harness.entry).toContain(
      "const longBrushes = runLong ? await runLongBrushMatrix(browser, studioUrl) : null;",
    );
    expect(harness.entry).toContain(
      "const smartShapes = runShapes ? await runSmartShapeMatrix(browser, studioUrl) : null;",
    );
    expect(harness.longPreset).toContain("const { startX, endX, y } = studioLongBrushRoute(view);");
    expect(harness.longMatrix).toContain("persistedPathDistance >= 300");
    expect(harness.catalog).toContain("const ALL_BRUSH_LONG_MATRIX =");
    expect(harness.catalog).toContain(
      'process.env.TOONSPECTRUM_ALL_BRUSH_LONG_MATRIX === "1"',
    );
    expect(harness.catalog).toContain(
      "? STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS",
    );
    expect(harness.catalog).toContain(
      ': STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS.filter((item) => item.source === "core")',
    );
    expect(harness.entry).toContain(
      'const longOnly = process.env.TOONSPECTRUM_BRUSH_LONG_ONLY === "1";',
    );
    expect(harness.longMatrix).toContain(
      "for (const [index, preset] of LONG_BRUSH_CATALOG_ITEMS.entries())",
    );
    expect(harness.longPreset).toContain(
      "materializeStudioBrushCatalogSelection(preset.id)",
    );
    expect(harness.longPreset).toContain(
      "saved.brush === expectedSelection.runtimeBrushId",
    );
    expect(harness.longMatrix).toContain(
      "entry.persistedBrushId === entry.expectedRuntimeBrushId",
    );
    expect(harness.longMatrix).toContain(
      "entry.persistedCatalogId === entry.id",
    );
    expect(harness.longMatrix).toContain(
      "entry.persistedDynamicsMatched === true",
    );
    expect(harness.longPreset).toContain("persistedPathDistance >= 300");
    expect(harness.longPreset).toContain('await page.keyboard.press("Meta+z")');
    expect(everyHarnessSource).not.toContain(
      "((safeBottom - safeTop) * (index + 0.5)) / BRUSH_PRESETS.length",
    );
  });

  it("allows only the exact current local-preview Socket.IO shutdown and no obsolete visit ping", () => {
    expect(harness.session).toContain('previewUrl.hostname !== "127.0.0.1"');
    expect(harness.session).toContain("previewUrl.port.length === 0");
    expect(harness.session).toContain(
      "`ws://127.0.0.1:${previewUrl.port}/socket.io/?EIO=4&transport=websocket`",
    );
    expect(harness.session).toContain(
      "Connection closed before receiving a handshake response",
    );
    expect(harness.session).toContain(
      "Error during WebSocket handshake: Unexpected response code: 400",
    );
    expect(harness.session).toContain("expectedMessages.includes(message)");
    expect(harness.session).toContain("sourceUrl.origin === previewUrl.origin");
    expect(harness.session).toContain(
      "/^\\/assets\\/[A-Za-z0-9._-]+\\.js$/u.test(sourceUrl.pathname)",
    );
    expect(everyHarnessSource).not.toContain(
      `message.includes("WebSocket connection to 'ws://127.0.0.1:")`,
    );
    expect(everyHarnessSource).not.toContain("/api/v1/apps/toonstudio/visits/ping");
  });
});
